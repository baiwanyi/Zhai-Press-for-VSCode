/**
 * 媒体引用服务：登记与重建「图片被谁使用」的关系，覆盖作品封面、角色/条目封面与正文引用。
 * 复用约定：路径一律相对存储根，文档遍历走整个作品目录（章节与自定义文档一视同仁）、notes 目录与公众号批次目录，扩展名固定 md；
 * 正文引用同时识别四种写法——@zhai/ 存储根引用、images/ 相对路径、文档同级 assets/ 副本名、存储根内绝对路径；
 * 写入复用 mediaRepository 的 insertUsage / replaceUsagesOfDocument，不另写一份 SQL。
 * 关键约束：引用按文档整篇替换（先删后插），同一文档内多次引用同一张图只留一行，避免引用数虚高；
 * 找不到对应媒体的引用记为 stale 且不落库，防止把已删除的图重新挂回来；
 * 编辑器里未保存的文档跳过重建，避免用磁盘旧文本抹掉插入时登记的引用；
 * 作品封面指针指向的图已不在索引时清掉旧引用，防止详情对已丢失的图继续展示封面；
 * 存储根外的文档无法枚举，按既有引用记录逐条校验存在性，文档被删或移走时清掉其引用；
 * 公众号批次文章的引用类型为 article，与笔记一样只按正文图片解析，不涉及封面行；
 * 角色封面的 ref_id 用角色名承担区分键（角色改名后仍按块标题定位），条目封面用条目自带的 id 字段；
 * 封面与 id 优先按「三/四级标题 + 下一行值」读取，旧文档的 `- 封面：` / `- id：` 列表行一并兼容。
 */
import * as path from 'node:path'
import * as vscode from 'vscode'
import { resolveStorageRoot } from '@modules/common/config'
import { buildStorageUri } from '@modules/common/storagePath'
import type { MediaRefType } from '@shared/types/media'
import { STOCK_DIR } from '@shared/types/stock'
import { WECHAT_MODULE_DIR } from '@shared/types/wechat'
import { isZhaiPath, readZhaiRelativePath } from '@shared/utils/zhaiPath'
import { insertUsage, listExternalRefs, listMediaPaths, replaceUsagesOfDocument } from './mediaRepository'
import type { UsageRecord } from './mediaRepository'
import type Database from 'better-sqlite3'

/** markdown 图片语法：支持尖括号包裹的含空格路径与可选 title */
const IMAGE_REF_PATTERN = /!\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/gu
/** 旧格式封面行：`- 封面：<mediaId>`，仍兼容读取 */
const COVER_LINE_PATTERN = /^\s*[-*]\s*封面[：:]\s*(\S+)\s*$/u
/** 标题行：一级 / 二级（块标题），三/四级是块内字段标题 */
const HEADING_PATTERN = /^(#{1,2})\s+(.+?)\s*$/u
/** 旧格式条目 id 行：`- id：xxx`，仍兼容读取 */
const LORE_ID_LINE_PATTERN = /^\s*[-*]\s*id[：:]\s*(\S+)\s*$/u
/** 字段标题行：`### 封面` / `#### 封面`，值取标题下首个非空行 */
const FIELD_HEADING_PATTERN = /^(#{3,4})\s+(.+?)\s*$/u
/** markdown 扩展名 */
const MARKDOWN_PATTERN = /\.md$/iu
/** 作品目录扫描深度：作品/Chapters/卷/分卷 已覆盖到分卷层，再深属异常结构，不为此拖慢整次扫描 */
const PROJECT_MARKDOWN_DEPTH = 3

/** 一次扫描的统计：stale 表示解析到但找不到对应媒体的引用数 */
interface ReferenceScanOutcome {
    documents: number
    usages: number
    stale: number
}

/** 封面登记目标：作品级或文档级 */
interface CoverTarget {
    refType: 'press_cover' | 'character_cover' | 'lore_cover'
    /** 作品封面传 press/{作品名}；角色与条目封面传对应文档路径 */
    refPath: string
    refId: string | null
    refTitle: string | null
}

/** 媒体索引：同时按 id 与相对路径建表，正文两种写法各走一路 */
interface MediaLookup {
    byId: Map<string, string>
    byPath: Map<string, string>
}

/** 由仓储行构建查找表 */
function buildLookup(rows: readonly { id: string; path: string }[]): MediaLookup {
    const byId = new Map<string, string>()
    const byPath = new Map<string, string>()
    for (const row of rows) {
        byId.set(row.id, row.id)
        byPath.set(row.path, row.id)
    }
    return { byId, byPath }
}

/** 去掉尖括号与 URL 编码：Markdown 里含空格路径常写成 `<...>` 或 `%20` */
function normalizeReference(raw: string): string {
    const trimmed = raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw
    try {
        return decodeURI(trimmed)
    } catch {
        return trimmed
    }
}

/**
 * 是否在线图库引用：unsplash/ 下的图按设计不进 media 表，因此「查不到」不等于失效。
 * 关键约束：必须与 stale 分开统计，否则媒体详情会对引用过在线图库的文档误报「引用已失效」。
 */
function isStockLibraryReference(raw: string): boolean {
    const normalized = normalizeReference(raw)
    if (isZhaiPath(normalized)) {
        const relative = readZhaiRelativePath(normalized)
        return relative !== null && relative.startsWith(`${STOCK_DIR}/`)
    }
    return normalized.startsWith(`${STOCK_DIR}/`)
}

/** 把绝对路径归一为存储根相对路径：不在存储根内返回 null */
function toStorageRelative(absolutePath: string): string | null {
    const rootPath = resolveStorageRoot().fsPath
    const relative = path.relative(path.resolve(rootPath), path.resolve(absolutePath))
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
        return null
    }
    return relative.split(path.sep).join('/')
}

/**
 * 把正文里的一个图片引用解析为媒体 id。
 * @param documentDir 文档所在目录的存储根相对路径，如 press/长夜行/Chapters
 */
function resolveReference(documentDir: string, raw: string, lookup: MediaLookup): string | null {
    const normalized = normalizeReference(raw)
    // 存储根引用（@zhai/…）：路径本身已是存储根相对形态，不需要再按文档目录拼接
    if (isZhaiPath(normalized)) {
        const relative = readZhaiRelativePath(normalized)
        if (relative === null) {
            return null
        }
        const byPath = lookup.byPath.get(relative)
        if (byPath !== undefined) {
            return byPath
        }
        return (
            lookup.byId.get(
                relative
                    .split('/')
                    .pop()
                    ?.replace(/\.[^.]+$/u, '') ?? '',
            ) ?? null
        )
    }
    if (path.isAbsolute(normalized)) {
        const relative = toStorageRelative(normalized)
        if (relative === null) {
            return null
        }
        const byPath = lookup.byPath.get(relative)
        if (byPath !== undefined) {
            return byPath
        }
        return (
            lookup.byId.get(
                relative
                    .split('/')
                    .pop()
                    ?.replace(/\.[^.]+$/u, '') ?? '',
            ) ?? null
        )
    }
    const absolute = path.posix.resolve('/', documentDir, normalized).replace(/^\/+/u, '')
    const direct = lookup.byPath.get(absolute)
    if (direct !== undefined) {
        return direct
    }
    // 兼容迁移期的 assets 副本：同一张图被复制到文档同级目录，文件名主干与媒体 id 相同
    const fileName = absolute.split('/').pop() ?? ''
    return lookup.byId.get(fileName.replace(/\.[^.]+$/u, '')) ?? null
}

/** 解析结果：引用列表 + 未命中的数量 */
interface ParsedDocument {
    references: { mediaId: string; refAnchor: string | null }[]
    stale: number
}

/**
 * 解析一篇文档里的图片引用。
 * 同一文档多次引用同一张图只记一条，ref_anchor 记首次出现的行号，引用数不随插入次数虚增。
 */
function parseImageReferences(text: string, documentPath: string, lookup: MediaLookup): ParsedDocument {
    const documentDir = path.posix.dirname(documentPath)
    const references: { mediaId: string; refAnchor: string | null }[] = []
    let stale = 0
    const seen = new Set<string>()
    for (const matched of text.matchAll(IMAGE_REF_PATTERN)) {
        const raw = matched[1]
        if (raw === undefined) {
            continue
        }
        // 在线图库的引用不在媒体索引里：跳过计数，既不落 usage 也不计 stale
        if (isStockLibraryReference(raw)) {
            continue
        }
        const mediaId = resolveReference(documentDir, raw, lookup)
        if (mediaId === null) {
            stale += 1
            continue
        }
        if (seen.has(mediaId)) {
            continue
        }
        seen.add(mediaId)
        const lineIndex = matched.index === undefined ? 0 : text.slice(0, matched.index).split('\n').length
        references.push({ mediaId, refAnchor: String(lineIndex) })
    }
    return { references, stale }
}

/** 解析出的一块（角色块或条目块）：标题、可选的实体 id 与封面 */
interface CoverBlock {
    title: string
    entityId: string | null
    coverId: string | null
}

/** 取行内首个字段值：媒体标识本身不含空白，行尾注释与标点不参与比较 */
function readFirstToken(line: string): string | null {
    const [token] = line.trim().split(/\s+/u)
    return token === undefined || token.length === 0 ? null : token
}

/**
 * 按标题切块抽取封面与实体 id。
 * 同时兼容两代写法：标题承载（`### 封面` / `#### 封面` + 下方一行值）与旧的 `- 封面：xxx` 列表行。
 * @param levels 块标题的层级：角色卡新格式为二级、旧文件为一级，条目文档恒为二级
 */
function parseCoverBlocks(text: string, levels: readonly (1 | 2)[]): CoverBlock[] {
    const blocks: CoverBlock[] = []
    let current: CoverBlock | null = null
    /** 当前已读到的块内字段标题：三/四级标题之后的首个非空行即该字段的值 */
    let pendingField: string | null = null
    for (const line of text.split(/\r?\n/u)) {
        const heading = HEADING_PATTERN.exec(line)
        if (heading !== null && heading[1] !== undefined) {
            const level: 1 | 2 = heading[1].length === 1 ? 1 : 2
            if (levels.includes(level)) {
                current = { title: (heading[2] ?? '').trim(), entityId: null, coverId: null }
                blocks.push(current)
            }
            pendingField = null
            continue
        }
        if (current === null) {
            continue
        }
        const fieldHeading = FIELD_HEADING_PATTERN.exec(line)
        if (fieldHeading !== null) {
            pendingField = (fieldHeading[2] ?? '').trim()
            continue
        }
        const trimmed = line.trim()
        if (trimmed.length === 0) {
            continue
        }
        if (pendingField !== null) {
            if (pendingField === '封面') {
                current.coverId = readFirstToken(trimmed)
            } else if (pendingField === 'id') {
                current.entityId = readFirstToken(trimmed)
            }
            pendingField = null
            continue
        }
        const cover = COVER_LINE_PATTERN.exec(line)
        if (cover !== null) {
            current.coverId = cover[1] ?? null
            continue
        }
        const idLine = LORE_ID_LINE_PATTERN.exec(line)
        if (idLine !== null) {
            current.entityId = idLine[1] ?? null
        }
    }
    return blocks.filter((block) => block.coverId !== null)
}

/**
 * 编辑器里尚未保存的文档绝对路径集合。
 * 重扫读的是磁盘文本：脏文档的磁盘内容还是旧的，按它整篇替换会把刚插入到编辑器里的引用抹掉。
 */
function collectDirtyDocuments(): ReadonlySet<string> {
    const dirty = new Set<string>()
    for (const document of vscode.workspace.textDocuments) {
        if (document.isDirty && document.uri.scheme === 'file') {
            dirty.add(document.uri.fsPath)
        }
    }
    return dirty
}

/** 该文档是否正在编辑器里被修改：是则跳过本次重建，保留插入时登记的引用行 */
function isDirtyDocument(root: vscode.Uri, relativePath: string, dirty: ReadonlySet<string>): boolean {
    return dirty.has(buildStorageUri(root, relativePath.split('/')).fsPath)
}

/** 读取文本：文件不存在或读取失败返回 null，由调用方按空文档处理 */
async function readDocument(root: vscode.Uri, relativePath: string): Promise<string | null> {
    try {
        const bytes = await vscode.workspace.fs.readFile(buildStorageUri(root, relativePath.split('/')))
        return Buffer.from(bytes).toString('utf8')
    } catch {
        return null
    }
}

/** 列举目录下的条目：目录缺失视为空 */
async function readDirectory(root: vscode.Uri, relativePath: string): Promise<[string, vscode.FileType][]> {
    try {
        return await vscode.workspace.fs.readDirectory(buildStorageUri(root, relativePath.split('/')))
    } catch {
        return []
    }
}

/** 判断存储根内某个文件是否存在 */
async function fileExists(root: vscode.Uri, relativePath: string): Promise<boolean> {
    try {
        await vscode.workspace.fs.stat(buildStorageUri(root, relativePath.split('/')))
        return true
    } catch {
        return false
    }
}

/**
 * 判断存储根外的文档是否还存在：这类引用记的是绝对路径，不能再按存储根拼装。
 * 只做存在性校验，不解析内容——绝对路径的目录基准与 posix 口径不同，重解析容易算错引用。
 */
async function isAbsoluteFileExisting(absolutePath: string): Promise<boolean> {
    try {
        await vscode.workspace.fs.stat(vscode.Uri.file(absolutePath))
        return true
    } catch {
        return false
    }
}

/** 递归收集 markdown 文件：章节按卷分子目录，下探两层足够 */
async function collectMarkdown(root: vscode.Uri, relativeDir: string, depth = 2): Promise<string[]> {
    const files: string[] = []
    for (const [name, type] of await readDirectory(root, relativeDir)) {
        const child = `${relativeDir}/${name}`
        if (type === vscode.FileType.Directory && depth > 0) {
            files.push(...(await collectMarkdown(root, child, depth - 1)))
            continue
        }
        if (type === vscode.FileType.File && MARKDOWN_PATTERN.test(name)) {
            files.push(child)
        }
    }
    return files
}

/** 设置封面：先清同一目标的旧封面引用，再登记新的一条 */
export function setCoverUsage(db: Database.Database, target: CoverTarget, mediaId: string): void {
    db.transaction(() => {
        db.prepare('DELETE FROM media_usage WHERE ref_type = ? AND ref_path = ?').run(target.refType, target.refPath)
        insertUsage(db, mediaId, {
            refType: target.refType,
            refPath: target.refPath,
            refScope: 'storage',
            refId: target.refId,
            refTitle: target.refTitle,
            refAnchor: null,
        })
    })()
}

/** 清除封面引用：封面被删除或回退时调用 */
export function clearCoverUsage(db: Database.Database, refType: CoverTarget['refType'], refPath: string): void {
    db.prepare('DELETE FROM media_usage WHERE ref_type = ? AND ref_path = ?').run(refType, refPath)
}

/** 读取作品封面指针的注入接口：避免媒体模块直接依赖 press.db */
type PressCoverReader = (dirPath: string) => string | null

/** 文档标题：去掉扩展名与序号前缀（01- 卷名 / 01-章节名） */
function toDocumentTitle(fileName: string): string {
    return fileName
        .replace(MARKDOWN_PATTERN, '')
        .replace(/^\d{2,3}-/u, '')
        .trim()
}

/** 单篇文档的引用装配：正文图片 + 角色/条目封面 */
function collectDocumentUsages(
    documentPath: string,
    text: string,
    lookup: MediaLookup,
): { entries: { mediaId: string; usage: UsageRecord }[]; stale: number } {
    const fileName = documentPath.split('/').pop() ?? ''
    const isCharacterDoc = fileName === '角色设定.md'
    const isLoreDoc = fileName === '势力.md' || fileName === '地点.md' || fileName === '物品.md'
    const entries: { mediaId: string; usage: UsageRecord }[] = []
    const parsed = parseImageReferences(text, documentPath, lookup)
    const title = toDocumentTitle(fileName)
    for (const reference of parsed.references) {
        entries.push({
            mediaId: reference.mediaId,
            usage: {
                refType: 'chapter',
                refPath: documentPath,
                refScope: 'storage',
                refId: null,
                refTitle: title,
                refAnchor: reference.refAnchor,
            },
        })
    }
    let stale = parsed.stale
    if (isCharacterDoc || isLoreDoc) {
        for (const block of parseCoverBlocks(text, isCharacterDoc ? [1, 2] : [2])) {
            if (block.coverId === null) {
                continue
            }
            if (!lookup.byId.has(block.coverId)) {
                stale += 1
                continue
            }
            const refType: MediaRefType = isCharacterDoc ? 'character_cover' : 'lore_cover'
            entries.push({
                mediaId: block.coverId,
                usage: {
                    refType,
                    refPath: documentPath,
                    refScope: 'storage',
                    // 角色卡文档没有 id 行：用角色名作为区分键，保证同一文档多个角色的封面各占一行
                    refId: isCharacterDoc ? block.title : (block.entityId ?? block.title),
                    refTitle: block.title,
                    refAnchor: null,
                },
            })
        }
    }
    return { entries, stale }
}

/**
 * 重建引用：扫描作品文档与笔记，按文档整篇替换引用记录。
 * @param readPressCover 作品封面指针读取：值为媒体相对路径，用于补登 press_cover
 * @param onlyDirPath 只扫某个作品，缺省扫全部
 */
export async function rescanReferences(
    db: Database.Database,
    readPressCover: PressCoverReader,
    onlyDirPath?: string,
): Promise<ReferenceScanOutcome> {
    const root = resolveStorageRoot()
    const lookup = buildLookup(listMediaPaths(db))
    /** 脏文档按编辑器内容为准：它们的引用由插入时登记，重扫不得用磁盘旧文本覆盖 */
    const dirty = collectDirtyDocuments()
    const outcome: ReferenceScanOutcome = { documents: 0, usages: 0, stale: 0 }
    const projectDirs =
        onlyDirPath === undefined
            ? (await readDirectory(root, 'press'))
                  .filter(([, type]) => type === vscode.FileType.Directory)
                  .map(([name]) => `press/${name}`)
            : [onlyDirPath]

    for (const dirPath of projectDirs) {
        const projectName = dirPath.split('/')[1] ?? dirPath
        // 作品封面来自 press.db 指针，不在任何文档里：单独登记，不与文档整篇替换混在一起。
        // 指针指向的图已不在索引（文件被移走或手工删掉）时清掉旧引用，
        // 否则详情会一直对一张已丢失的图显示「作品封面」，引用计数也跟着虚高
        const coverPath = readPressCover(dirPath)
        const coverId = coverPath === null ? undefined : lookup.byPath.get(coverPath)
        if (coverId === undefined) {
            clearCoverUsage(db, 'press_cover', dirPath)
        } else {
            setCoverUsage(db, { refType: 'press_cover', refPath: dirPath, refId: null, refTitle: projectName }, coverId)
            outcome.usages += 1
        }
        // 整个作品目录的 Markdown 都可能是引用方：章节、README、设定与作者自建文档一视同仁。
        // 白名单 + 只扫 Chapters 会让别处插入的图片看起来「未被引用」，删除时也就失去了保护
        const documents = await collectMarkdown(root, dirPath, PROJECT_MARKDOWN_DEPTH)
        for (const documentPath of documents) {
            if (isDirtyDocument(root, documentPath, dirty)) {
                continue
            }
            const text = await readDocument(root, documentPath)
            if (text === null) {
                continue
            }
            const { entries, stale } = collectDocumentUsages(documentPath, text, lookup)
            outcome.stale += stale
            replaceUsagesOfDocument(db, documentPath, entries)
            outcome.documents += 1
            outcome.usages += entries.length
        }
    }

    // 笔记：notes/{YYYYMM}/*.md
    for (const [monthDir, monthType] of await readDirectory(root, 'notes')) {
        if (monthType !== vscode.FileType.Directory) {
            continue
        }
        for (const [name, fileType] of await readDirectory(root, `notes/${monthDir}`)) {
            if (fileType !== vscode.FileType.File || !MARKDOWN_PATTERN.test(name)) {
                continue
            }
            const documentPath = `notes/${monthDir}/${name}`
            if (isDirtyDocument(root, documentPath, dirty)) {
                continue
            }
            const text = await readDocument(root, documentPath)
            if (text === null) {
                continue
            }
            const { references, stale } = parseImageReferences(text, documentPath, lookup)
            outcome.stale += stale
            replaceUsagesOfDocument(
                db,
                documentPath,
                references.map((reference) => ({
                    mediaId: reference.mediaId,
                    usage: {
                        refType: 'note',
                        refPath: documentPath,
                        refScope: 'storage' as const,
                        refId: null,
                        refTitle: toDocumentTitle(name),
                        refAnchor: reference.refAnchor,
                    },
                })),
            )
            outcome.documents += 1
            outcome.usages += references.length
        }
    }

    // 公众号批次文章：wechat/YYYYMMDD-HHmm-NN/*.md，与笔记一样只按正文图片解析
    for (const [issueDir, issueType] of await readDirectory(root, WECHAT_MODULE_DIR)) {
        if (issueType !== vscode.FileType.Directory) {
            continue
        }
        const dirPath = `${WECHAT_MODULE_DIR}/${issueDir}`
        for (const [name, fileType] of await readDirectory(root, dirPath)) {
            if (fileType !== vscode.FileType.File || !MARKDOWN_PATTERN.test(name)) {
                continue
            }
            const documentPath = `${dirPath}/${name}`
            if (isDirtyDocument(root, documentPath, dirty)) {
                continue
            }
            const text = await readDocument(root, documentPath)
            if (text === null) {
                continue
            }
            const { references, stale } = parseImageReferences(text, documentPath, lookup)
            outcome.stale += stale
            replaceUsagesOfDocument(
                db,
                documentPath,
                references.map((reference) => ({
                    mediaId: reference.mediaId,
                    usage: {
                        refType: 'article' as const,
                        refPath: documentPath,
                        refScope: 'storage' as const,
                        refId: null,
                        refTitle: toDocumentTitle(name),
                        refAnchor: reference.refAnchor,
                    },
                })),
            )
            outcome.documents += 1
            outcome.usages += references.length
        }
    }
    // 存储根外的文档（ref_type = external）既不在作品目录也不在 notes/公众号目录，来源无法枚举，
    // 只能按既有引用记录逐条校验：文档被删或移走时清掉它的引用，避免引用数长期虚高、删除提示误报。
    // 文档仍在时不做重解析——绝对路径的目录基准与 posix 口径不同，按磁盘文本重算容易把引用算错
    for (const ref of listExternalRefs(db)) {
        const isExisting =
            ref.refScope === 'absolute' ? await isAbsoluteFileExisting(ref.refPath) : await fileExists(root, ref.refPath)
        if (!isExisting) {
            replaceUsagesOfDocument(db, ref.refPath, [])
        }
    }
    return outcome
}
