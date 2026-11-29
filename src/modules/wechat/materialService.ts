/**
 * 素材服务：把正文里的本地图片上传为公众号永久素材，并按内容 hash 复用已上传结果。
 * 复用约定：上传走 client 的 uploadWechatImageMaterial，映射读写走 db/materialRepository，
 * Token 由 tokenService 统一取用（含并发合并），本地路径以存储根为基准解析；
 * 图片预览走 openapi 的 fetchWechatMaterialImage 内联为 data URI。
 * 关键约束：只处理 jpg/png 且 ≤10MB 的本地文件，其余一律降级为提示而不是中断整篇；
 * 外链图片不上传（平台会屏蔽或存在防盗链），保留原地址并由调用方提示用户；
 * 解析后的路径必须落在存储根内，越界直接判为不可用，避免把任意本地文件传上公网；
 * 图片预览只按本地 id 查库取平台地址并校验账号归属，前端传来的远程地址一律不接受。
 */
import { createHash, randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import * as path from 'node:path'
import type {
    WechatMaterialOpenResult,
    WechatMaterialPreviewResult,
    WechatMaterialSummary,
    WechatMaterialUploadResult,
} from '@shared/types/wechat'
import { isZhaiPath, readZhaiRelativePath } from '@shared/utils/zhaiPath'
import { uploadWechatImageMaterial } from './client'
import { findWechatAccount } from './db/accountRepository'
import {
    deleteWechatMaterial,
    findWechatMaterial,
    findWechatMaterialById,
    insertWechatMaterial,
    listWechatMaterials,
} from './db/materialRepository'
import { deleteWechatMaterialByMediaId, fetchWechatMaterialImage, isWechatMaterialImageUrl } from './openapi'
import type { WechatSecretStore } from './credentials'
import type { WechatMaterialRow } from './db/materialRepository'
import type { WechatTokenService } from './tokenService'
import type Database from 'better-sqlite3'

/** 微信永久图片素材上限 */
const MAX_IMAGE_BYTES = 10 * 1024 * 1024

/** 支持的扩展名 → MIME：平台只接受 jpg/png，gif 与 webp 会被拒绝 */
const SUPPORTED_IMAGE_MIME: Readonly<Record<string, string>> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
}

/** 外链判定：带协议的绝对地址与协议相对地址都不上传 */
const EXTERNAL_PATTERN = /^(?:https?:)?\/\//i

/** data URI：内联图无法作为素材上传 */
const DATA_URI_PATTERN = /^data:/i

/** 图片定位结果：外链保留、本地可上传、无法使用（调用方据此给提示） */
export type WechatImageLocation =
    { kind: 'external' } | { kind: 'local'; filePath: string } | { kind: 'invalid'; reason: string }

/** 单张图片的处理结果 */
export type WechatImageEnsureResult =
    | { kind: 'uploaded'; url: string; mediaId: string; reused: boolean }
    | { kind: 'external' }
    | { kind: 'missing'; reason: string }

/** 服务依赖：库、密钥、Token 缓存与存储根解析（存储根可随配置变更，故用函数而非快照） */
export interface WechatMaterialServiceDeps {
    db: Database.Database
    secrets: WechatSecretStore
    tokens: WechatTokenService
    resolveRoot: () => string
    /** 在 VS Code 内置浏览器打开：素材图片地址由本层查库校验后交给宿主 */
    openLink: (url: string) => Promise<void>
}

/** 解码百分号转义：非法编码时保留原样，由后续的存在性检查兜底 */
function decodePath(value: string): string {
    try {
        return decodeURIComponent(value)
    } catch {
        return value
    }
}

/**
 * 定位 Markdown 中的图片地址：区分外链、本地文件与非法路径。
 * 规则：`/` 开头按存储根相对路径解析（Markdown 作者的常见写法），盘符或正斜杠绝对路径按原样使用，
 * 其余相对路径相对于源文档所在目录（手写稿没有源文档，落在存储根）。
 * 安全约束：解析结果必须仍在存储根内，越界直接判为非法。
 */
export function locateWechatImage(imageUrl: string, sourcePath: string | null, rootPath: string): WechatImageLocation {
    const trimmed = imageUrl.trim()
    if (trimmed.length === 0) {
        return { kind: 'invalid', reason: '图片地址为空' }
    }
    if (EXTERNAL_PATTERN.test(trimmed)) {
        return { kind: 'external' }
    }
    if (DATA_URI_PATTERN.test(trimmed)) {
        return { kind: 'invalid', reason: '内联 base64 图片无法上传，请改为本地文件' }
    }

    const root = path.resolve(rootPath)
    // 存储根引用（@zhai/…）：前缀后即相对存储根路径，越界校验已由 readZhaiRelativePath 完成。
    // 媒体库与在线图库插入正文的就是这一形态，缺了这段分支，推送时会被当成相对批次目录的路径而判「未上传」。
    if (isZhaiPath(trimmed)) {
        const zhaiRelative = readZhaiRelativePath(trimmed)
        if (zhaiRelative === null) {
            return { kind: 'invalid', reason: '@zhai 引用路径非法，未上传' }
        }
        return { kind: 'local', filePath: path.join(root, ...zhaiRelative.split('/')) }
    }
    // 去掉查询串与锚点（?raw=1、#preview），再解码 %20 之类的转义
    const withoutQuery = trimmed.split(/[?#]/)[0] ?? ''
    const decoded = decodePath(withoutQuery)
    if (decoded.length === 0) {
        return { kind: 'invalid', reason: '图片地址无法解析' }
    }

    const baseDir = sourcePath === null ? root : path.dirname(path.join(root, ...sourcePath.split('/')))
    const candidate = decoded.startsWith('/')
        ? path.join(root, decoded)
        : path.isAbsolute(decoded)
          ? path.normalize(decoded)
          : path.resolve(baseDir, decoded)

    const relative = path.relative(root, candidate)
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
        return { kind: 'invalid', reason: '图片不在文档保存目录内，未上传' }
    }
    return { kind: 'local', filePath: candidate }
}

/** 图片字节的内容 hash：同一张图在同账号下只上传一次 */
function hashBytes(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex').slice(0, 16)
}

export class WechatMaterialService {
    public constructor(private readonly deps: WechatMaterialServiceDeps) {}

    /**
     * 确保一张图片可用：本地上传或复用，外链原样保留，不可用时给出原因。
     * 关键约束：不抛错——单张图失败不应让整篇推送失败，由调用方汇总为提示。
     */
    public async ensureImage(input: {
        accountId: string
        appId: string
        sourcePath: string | null
        imageUrl: string
    }): Promise<WechatImageEnsureResult> {
        const location = locateWechatImage(input.imageUrl, input.sourcePath, this.deps.resolveRoot())
        if (location.kind === 'external') {
            return { kind: 'external' }
        }
        if (location.kind === 'invalid') {
            return { kind: 'missing', reason: location.reason }
        }
        return this.uploadLocalImage(input, location.filePath)
    }

    /** 列出账号已上传的素材：素材页只读，按上传时间倒序 */
    public list(accountId: string): WechatMaterialSummary[] {
        return listWechatMaterials(this.deps.db, accountId).map((row) => ({
            id: row.id,
            mediaId: row.media_id,
            url: row.url,
            name: row.name ?? '未命名图片',
            sizeBytes: row.size_bytes,
            createdAt: row.created_at,
        }))
    }

    /**
     * 按本地 id 批量取素材图并内联：Webview 的 CSP 不放行微信图床，远程地址只能内联后显示。
     * 关键约束：先校验账号存在与每条素材归属，杜绝跨账号读取；下载失败的单张只跳过，不影响整批展示。
     */
    public async previewImages(accountId: string, ids: string[]): Promise<WechatMaterialPreviewResult> {
        if (findWechatAccount(this.deps.db, accountId) === null) {
            throw new Error('公众号账号不存在，可能已被删除')
        }
        const images: Record<string, string> = {}
        await Promise.all(
            ids.map(async (id) => {
                const row = findWechatMaterialById(this.deps.db, id)
                if (row === null || row.account_id !== accountId || row.type !== 'image') {
                    return
                }
                try {
                    const outcome = await fetchWechatMaterialImage(row.url)
                    if (outcome.ok) {
                        images[id] = outcome.data
                    }
                } catch {
                    return
                }
            }),
        )
        return { images }
    }

    /**
     * 在内置浏览器打开素材图片：地址由本层查库取得，前端只传本地 id。
     * 关键约束：先校验账号存在与素材归属，再校验域名白名单，避免把库中异常地址送进浏览器。
     */
    public async open(accountId: string, id: string): Promise<WechatMaterialOpenResult> {
        if (findWechatAccount(this.deps.db, accountId) === null) {
            throw new Error('公众号账号不存在，可能已被删除')
        }
        const row = findWechatMaterialById(this.deps.db, id)
        if (row === null || row.account_id !== accountId || row.type !== 'image') {
            throw new Error('素材不存在，或不属于当前公众号账号')
        }
        if (!isWechatMaterialImageUrl(row.url)) {
            throw new Error('素材图片地址不属于微信图床')
        }
        await this.deps.openLink(row.url)
        return { opened: true }
    }

    /**
     * 按路径上传素材：图库组件选中的图片直接传成永久素材，不再弹系统选择器。
     * 关键约束：路径由前端给出，必须落在存储根内——越界路径一律拒绝，避免把任意本地文件传上公网；
     * 已按内容 hash 上传过的同一张图复用既有记录，不重复占用平台配额。
     */
    public async uploadByPath(accountId: string, target: string): Promise<WechatMaterialUploadResult> {
        const account = findWechatAccount(this.deps.db, accountId)
        if (account === null) {
            throw new Error('公众号账号不存在，可能已被删除')
        }
        const root = path.resolve(this.deps.resolveRoot())
        const absolute = path.isAbsolute(target) ? path.normalize(target) : path.join(root, ...target.split('/'))
        const relative = path.relative(root, absolute)
        if (relative.startsWith('..') || path.isAbsolute(relative)) {
            throw new Error('图片必须在文档保存目录内')
        }
        const uploaded = await this.uploadFile({ accountId, appId: account.app_id }, absolute)
        if (!uploaded.ok) {
            throw new Error(uploaded.reason)
        }
        return {
            material: {
                id: uploaded.record.id,
                mediaId: uploaded.record.media_id,
                url: uploaded.record.url,
                name: uploaded.record.name ?? path.basename(absolute),
                sizeBytes: uploaded.record.size_bytes,
                createdAt: uploaded.record.created_at,
            },
        }
    }

    /**
     * 删除素材：先删平台侧，成功后再清本地映射。
     * 关键约束：先校验归属——不能拿 A 账号的 Token 删 B 账号的素材；
     * 平台删除失败（除「素材不存在」）时保留本地记录，否则会留下「本地没了、平台还在」的孤儿素材，
     * 那种素材只能去公众号后台手动清理。
     */
    public async remove(accountId: string, id: string): Promise<{ removed: boolean }> {
        const row = findWechatMaterialById(this.deps.db, id)
        if (row === null) {
            throw new Error('素材不存在，可能已被删除')
        }
        if (row.account_id !== accountId) {
            throw new Error('该素材不属于当前公众号账号')
        }
        const account = findWechatAccount(this.deps.db, accountId)
        if (account === null) {
            throw new Error('公众号账号不存在，可能已被删除')
        }
        const appSecret = await this.deps.secrets.read(accountId)
        if (appSecret === undefined || appSecret.length === 0) {
            throw new Error('公众号密钥缺失，无法删除素材')
        }
        const tokenOutcome = await this.deps.tokens.getToken({
            accountId,
            appId: account.app_id,
            appSecret,
        })
        if (!tokenOutcome.ok) {
            throw new Error(tokenOutcome.message)
        }
        const outcome = await deleteWechatMaterialByMediaId(tokenOutcome.token.accessToken, row.media_id)
        if (!outcome.ok) {
            throw new Error(outcome.message)
        }
        deleteWechatMaterial(this.deps.db, id)
        return { removed: true }
    }

    /** 上传或复用本地图片：先按 hash 查表，未命中才走一次网络 */
    private async uploadLocalImage(
        input: { accountId: string; appId: string },
        filePath: string,
    ): Promise<WechatImageEnsureResult> {
        const result = await this.uploadFile(input, filePath)
        if (!result.ok) {
            return { kind: 'missing', reason: result.reason }
        }
        return {
            kind: 'uploaded',
            url: result.record.url,
            mediaId: result.record.media_id,
            reused: result.reused,
        }
    }

    /**
     * 上传单个本地文件并返回库内记录：新建或命中缓存都返回同一种结构。
     * 关键约束：校验（格式、体积、存在性）在读取前完成，避免把大文件读进内存再丢弃。
     */
    private async uploadFile(
        input: { accountId: string; appId: string },
        filePath: string,
    ): Promise<{ ok: true; record: WechatMaterialRow; reused: boolean } | { ok: false; reason: string }> {
        const fileName = path.basename(filePath)
        const mimeType = SUPPORTED_IMAGE_MIME[path.extname(filePath).toLowerCase()]
        if (mimeType === undefined) {
            return { ok: false, reason: `仅支持 jpg/png，${fileName} 未上传` }
        }

        let bytes: Buffer
        try {
            const info = await stat(filePath)
            if (!info.isFile()) {
                return { ok: false, reason: `${fileName} 不是文件，未上传` }
            }
            if (info.size > MAX_IMAGE_BYTES) {
                return { ok: false, reason: `${fileName} 超过 10MB，未上传` }
            }
            bytes = await readFile(filePath)
        } catch {
            return { ok: false, reason: `${fileName} 已不存在，未上传` }
        }

        const localHash = hashBytes(bytes)
        const cached = findWechatMaterial(this.deps.db, input.accountId, localHash, 'image')
        if (cached !== null) {
            return { ok: true, record: cached, reused: true }
        }

        const appSecret = await this.deps.secrets.read(input.accountId)
        if (appSecret === undefined || appSecret.length === 0) {
            throw new Error('公众号密钥缺失，无法上传素材')
        }
        const tokenOutcome = await this.deps.tokens.getToken({
            accountId: input.accountId,
            appId: input.appId,
            appSecret,
        })
        if (!tokenOutcome.ok) {
            throw new Error(tokenOutcome.message)
        }

        const outcome = await uploadWechatImageMaterial(tokenOutcome.token.accessToken, {
            bytes,
            fileName,
            mimeType,
        })
        if (!outcome.ok) {
            return { ok: false, reason: `${fileName} 上传失败：${outcome.message}` }
        }

        insertWechatMaterial(this.deps.db, {
            id: `mat-${randomUUID().replace(/-/g, '').slice(0, 10)}`,
            accountId: input.accountId,
            localHash,
            mediaId: outcome.mediaId,
            url: outcome.url,
            type: 'image',
            name: fileName,
            sizeBytes: bytes.byteLength,
            createdAt: new Date().toISOString(),
        })
        const inserted = findWechatMaterial(this.deps.db, input.accountId, localHash, 'image')
        if (inserted === null) {
            throw new Error('素材写入后未能读取，请重试')
        }
        return { ok: true, record: inserted, reused: false }
    }
}
