/**
 * 统一回收站仓储：笔记、公众号文章、作品及其卷章共用存储根下的 .trash 目录。
 * 复用 common/storagePath 的路径构造与片段校验、common/config 的存储根与保留天数；
 * 每条记录 = .trash/{id}/meta.json（类型、展示信息、操作人与模块私有快照）+ 内容本体（data/）。
 * 关键约束：条目 id 走白名单校验，不接受任何含路径分隔符的输入；恢复由各模块注册的策略执行，
 * 本层只负责搬运目录、按类型分派与批量容错；彻底清除与自动清理一律 useTrash:false，不再进系统回收站。
 */
import * as os from 'node:os'
import * as vscode from 'vscode'
import { getZhaiConfig, resolveStorageRoot } from '@modules/common/config'
import { logger } from '@modules/common/logger'
import { buildStorageUri } from '@modules/common/storagePath'
import {
    TRASH_DIR_NAME,
    TRASH_ITEM_ID_PATTERN,
    TRASH_KIND_LABELS,
    isTrashContentKind,
} from '@shared/types/trash'
import type {
    TrashClearResult,
    TrashContentKind,
    TrashFailure,
    TrashItem,
    TrashListResult,
    TrashPurgeResult,
    TrashRestoreResult,
} from '@shared/types/trash'

/** 每条记录内的元数据文件名 */
const META_FILE_NAME = 'meta.json'

/** 内容本体目录名：新记录一律把文件或目录搬进 data/，旧记录仍可能直接放在条目根目录 */
export const TRASH_DATA_DIR_NAME = 'data'

/** 元数据版本：结构变化时递增，读取端按字段是否存在兼容旧记录 */
const META_VERSION = 1

/** 一天毫秒数：自动清理按天换算 */
const DAY_MS = 24 * 60 * 60 * 1000

/** 回收站元数据：payload 为各模块私有的恢复快照，本层不解析 */
export interface TrashMeta {
    version: number
    kind: TrashContentKind
    title: string
    location: string
    deletedAt: string
    deletedBy: string
    payload: Record<string, unknown>
}

/** 恢复策略入参：dataUri 为内容目录，itemUri 为条目根目录（旧记录正文直接落在根目录） */
export interface TrashRestoreInput {
    meta: TrashMeta
    dataUri: vscode.Uri
    itemUri: vscode.Uri
    root: vscode.Uri
}

/** 单种类型的恢复策略：返回恢复后的存储根相对位置 */
export type TrashRestorer = (input: TrashRestoreInput) => Promise<string>

/** 新增条目入参：由业务模块把内容搬进 dataUri，并给出恢复所需的私有快照 */
export interface TrashEntryInput {
    kind: TrashContentKind
    title: string
    /** 删除前的存储根相对位置，用于列表展示 */
    location: string
    payload: Record<string, unknown>
    /** 把正文/目录搬进 dataUri：目录未创建，由实现方按需建目录或直接 rename */
    moveIn: (dataUri: vscode.Uri) => Promise<void>
}

/** 是否为普通对象：payload 只接受对象形态，其余一律视为损坏 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 读取删除操作人：本机系统用户名，取不到时留空串由前端回落占位 */
function readOperator(): string {
    try {
        return os.userInfo().username
    } catch {
        return ''
    }
}

/** 生成回收站条目 id：年月日-时分秒-随机串，落在 isTrashItemId 的白名单内 */
function buildTrashId(now: Date): string {
    const pad = (value: number): string => String(value).padStart(2, '0')
    const stamp = [
        `${String(now.getFullYear())}${pad(now.getMonth() + 1)}${pad(now.getDate())}`,
        `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`,
    ].join('-')
    return `${stamp}-${Math.random().toString(36).slice(2, 6)}`
}

/** 把异常收敛成单行文案：失败明细要能直接展示给用户 */
function toCauseMessage(cause: unknown): string {
    return cause instanceof Error ? cause.message : String(cause)
}

/**
 * 解析旧版笔记记录：早期 meta 只有标题、笔记本与原始路径，没有 kind / payload。
 * 关键约束：旧记录一律按笔记恢复，location 取原相对路径，正文仍在条目根目录（由恢复策略兼容）。
 */
function readLegacyNoteMeta(record: Record<string, unknown>): TrashMeta | null {
    const { originalPath, notebookId, notebookName, title, deletedAt } = record
    if (
        typeof originalPath !== 'string' ||
        typeof notebookId !== 'string' ||
        typeof notebookName !== 'string' ||
        typeof title !== 'string' ||
        typeof deletedAt !== 'string'
    ) {
        return null
    }
    return {
        version: META_VERSION,
        kind: 'note',
        title,
        location: originalPath,
        deletedAt,
        deletedBy: '',
        payload: { originalPath, notebookId, notebookName },
    }
}

/** 解析元数据：字段类型全部校验，任一不符即视为损坏记录 */
function readMetaRecord(value: unknown): TrashMeta | null {
    if (!isPlainRecord(value)) {
        return null
    }
    if (typeof value.title !== 'string' || typeof value.deletedAt !== 'string') {
        return null
    }
    if (!isTrashContentKind(value.kind)) {
        return readLegacyNoteMeta(value)
    }
    return {
        version: typeof value.version === 'number' ? value.version : META_VERSION,
        kind: value.kind,
        title: value.title,
        location: typeof value.location === 'string' ? value.location : '',
        deletedAt: value.deletedAt,
        deletedBy: typeof value.deletedBy === 'string' ? value.deletedBy : '',
        payload: isPlainRecord(value.payload) ? value.payload : {},
    }
}

export class TrashStore {
    /** 各类型的恢复策略：由装配层注册，未注册的类型只允许查看与彻底删除 */
    private readonly restorers = new Map<TrashContentKind, TrashRestorer>()

    /** 注册一种内容的恢复策略：同一类型后注册的覆盖先注册的，便于装配顺序调整 */
    public registerRestorer(kind: TrashContentKind, restorer: TrashRestorer): void {
        this.restorers.set(kind, restorer)
    }

    /** 回收站根目录 Uri */
    private trashRootUri(): vscode.Uri {
        return buildStorageUri(resolveStorageRoot(), [TRASH_DIR_NAME])
    }

    /** 单条记录目录 Uri：id 由本模块生成，调用方传入时须先经白名单校验 */
    private itemUri(id: string): vscode.Uri {
        return buildStorageUri(resolveStorageRoot(), [TRASH_DIR_NAME, id])
    }

    /** 单条记录的内容目录 Uri */
    private dataUri(id: string): vscode.Uri {
        return buildStorageUri(resolveStorageRoot(), [TRASH_DIR_NAME, id, TRASH_DATA_DIR_NAME])
    }

    /** 单条记录的元数据 Uri */
    private metaUri(id: string): vscode.Uri {
        return buildStorageUri(resolveStorageRoot(), [TRASH_DIR_NAME, id, META_FILE_NAME])
    }

    /**
     * 新增一条回收站记录：先建条目目录并写元数据，再交给调用方搬入内容。
     * 关键约束：搬移失败必须整条回滚，半成品记录会让列表出现无正文的条目；
     * 内容目录不预创建，由 moveIn 自行建目录或直接 rename，避免 rename 目录时目标已存在。
     */
    public async add(entry: TrashEntryInput): Promise<string> {
        const id = buildTrashId(new Date())
        const itemUri = this.itemUri(id)
        const meta: TrashMeta = {
            version: META_VERSION,
            kind: entry.kind,
            title: entry.title,
            location: entry.location,
            deletedAt: new Date().toISOString(),
            deletedBy: readOperator(),
            payload: entry.payload,
        }
        await vscode.workspace.fs.createDirectory(itemUri)
        try {
            await vscode.workspace.fs.writeFile(
                this.metaUri(id),
                new TextEncoder().encode(JSON.stringify(meta)),
            )
            await entry.moveIn(this.dataUri(id))
        } catch (cause) {
            await this.deleteItemDirectory(id)
            throw cause
        }
        logger.info(`已移入回收站：${entry.kind} / ${entry.title} → ${TRASH_DIR_NAME}/${id}`)
        return id
    }

    /** 列出回收站条目：先按保留天数清理超期记录，再按删除时间倒序返回 */
    public async list(): Promise<TrashListResult> {
        const retentionDays = getZhaiConfig().trashRetentionDays
        await this.purgeExpired(retentionDays)
        const entries = await this.readDirectorySafe(this.trashRootUri())
        const items: TrashItem[] = []
        for (const [name, fileType] of entries) {
            if (fileType !== vscode.FileType.Directory || !TRASH_ITEM_ID_PATTERN.test(name)) {
                continue
            }
            const meta = await this.readMetaSafe(name)
            if (meta === null) {
                logger.warn(`回收站记录损坏，已跳过：${TRASH_DIR_NAME}/${name}`)
                continue
            }
            items.push({
                id: name,
                kind: meta.kind,
                title: meta.title,
                location: meta.location,
                deletedAt: meta.deletedAt,
                deletedBy: meta.deletedBy,
            })
        }
        return {
            items: items.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : a.deletedAt > b.deletedAt ? -1 : 0)),
            retentionDays,
        }
    }

    /**
     * 恢复条目：逐条交给该类型的恢复策略，成功后才移除回收站记录。
     * 关键约束：单条失败不阻断其余条目，失败原因随结果回传；恢复策略负责把内容搬回原位并重建索引。
     */
    public async restore(ids: string[]): Promise<TrashRestoreResult> {
        const restored: TrashRestoreResult['restored'] = []
        const failures: TrashFailure[] = []
        for (const id of [...new Set(ids)]) {
            try {
                const meta = await this.requireMeta(id)
                const restorer = this.restorers.get(meta.kind)
                if (restorer === undefined) {
                    throw new Error(`回收站暂不支持恢复${TRASH_KIND_LABELS[meta.kind]}`)
                }
                const location = await restorer({
                    meta,
                    dataUri: this.dataUri(id),
                    itemUri: this.itemUri(id),
                    root: resolveStorageRoot(),
                })
                await this.deleteItemDirectory(id)
                restored.push({ id, kind: meta.kind, location })
            } catch (cause) {
                failures.push({ id, message: toCauseMessage(cause) })
            }
        }
        return { restored, failures }
    }

    /** 彻底删除指定条目：不再进系统回收站，条目不存在视为已清除 */
    public async purge(ids: string[]): Promise<TrashPurgeResult> {
        const purgedIds: string[] = []
        const failures: TrashFailure[] = []
        for (const id of [...new Set(ids)]) {
            // 用正则而非类型守卫判断：守卫会把已收窄为 string 的入参判成 never，反而写不进失败明细
            if (!TRASH_ITEM_ID_PATTERN.test(id)) {
                failures.push({ id, message: `回收站条目 id 非法：${id}` })
                continue
            }
            const itemUri = this.itemUri(id)
            try {
                await vscode.workspace.fs.delete(itemUri, { recursive: true, useTrash: false })
                purgedIds.push(id)
            } catch (cause) {
                if (await this.isExisting(itemUri)) {
                    failures.push({ id, message: toCauseMessage(cause) })
                } else {
                    purgedIds.push(id)
                }
            }
        }
        if (purgedIds.length > 0) {
            logger.info(`回收站已彻底清除 ${String(purgedIds.length)} 条`)
        }
        return { purgedIds, failures }
    }

    /** 清空回收站：指定类型时只清该类型，缺省清空全部 */
    public async clear(kind?: TrashContentKind): Promise<TrashClearResult> {
        const { items } = await this.list()
        const targets = kind === undefined ? items : items.filter((item) => item.kind === kind)
        if (targets.length === 0) {
            return { purgedCount: 0, failures: [] }
        }
        const result = await this.purge(targets.map((item) => item.id))
        return { purgedCount: result.purgedIds.length, failures: result.failures }
    }

    /**
     * 自动清理超期条目：删除时间早于保留天数的记录整条彻底删除。
     * 关键约束：保留天数为 0 表示不自动清理；时间无法解析的记录不清理，避免误删刚写入的条目。
     */
    public async purgeExpired(retentionDays: number = getZhaiConfig().trashRetentionDays): Promise<number> {
        if (retentionDays <= 0) {
            return 0
        }
        const deadline = Date.now() - retentionDays * DAY_MS
        const entries = await this.readDirectorySafe(this.trashRootUri())
        let purged = 0
        for (const [name, fileType] of entries) {
            if (fileType !== vscode.FileType.Directory || !TRASH_ITEM_ID_PATTERN.test(name)) {
                continue
            }
            const meta = await this.readMetaSafe(name)
            if (meta === null) {
                continue
            }
            const deletedAt = Date.parse(meta.deletedAt)
            if (Number.isNaN(deletedAt) || deletedAt > deadline) {
                continue
            }
            await this.deleteItemDirectory(name)
            purged += 1
        }
        if (purged > 0) {
            logger.info(`回收站已自动清理超期 ${String(purged)} 条（保留 ${String(retentionDays)} 天）`)
        }
        return purged
    }

    /** 读取并要求元数据合法：id 非法或记录损坏都抛错，由批量操作记入失败明细 */
    private async requireMeta(id: string): Promise<TrashMeta> {
        if (!TRASH_ITEM_ID_PATTERN.test(id)) {
            throw new Error(`回收站条目 id 非法：${id}`)
        }
        const meta = await this.readMetaSafe(id)
        if (meta === null) {
            throw new Error(`回收站记录缺失或损坏：${id}`)
        }
        return meta
    }

    /** 读取元数据：文件缺失或解析失败一律返回 null，由调用方跳过该条 */
    private async readMetaSafe(id: string): Promise<TrashMeta | null> {
        try {
            const content = new TextDecoder('utf-8').decode(await vscode.workspace.fs.readFile(this.metaUri(id)))
            return readMetaRecord(JSON.parse(content) as unknown)
        } catch {
            return null
        }
    }

    /** 删除整条记录目录：恢复成功后与回滚时共用，目标不存在不视为失败 */
    private async deleteItemDirectory(id: string): Promise<void> {
        await vscode.workspace.fs.delete(this.itemUri(id), { recursive: true, useTrash: false }).then(
            () => undefined,
            () => undefined,
        )
    }

    /** 判定目标是否已存在：stat 抛错即视为不存在 */
    private async isExisting(uri: vscode.Uri): Promise<boolean> {
        try {
            await vscode.workspace.fs.stat(uri)
            return true
        } catch {
            return false
        }
    }

    /** 读目录：目录不存在时返回空数组，避免首次使用回收站就报错 */
    private async readDirectorySafe(uri: vscode.Uri): Promise<[string, vscode.FileType][]> {
        try {
            return await vscode.workspace.fs.readDirectory(uri)
        } catch {
            return []
        }
    }
}
