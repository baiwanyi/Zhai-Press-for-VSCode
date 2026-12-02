/**
 * 回收站契约：应用内统一回收站的条目结构与恢复/清除请求的出入参。
 * 使用方：Webview 回收站页与宿主侧统一回收站仓储，笔记 / 公众号文章 / 作品三类内容共用同一套。
 * 约束：id 为 .trash 下的子目录名单段白名单，不含任何路径分隔符；
 * kind 决定条目归属与恢复策略，payload 是各模块私有的恢复快照，前端不解析。
 */

/** 回收站目录名：与 notes/、press/ 并列放在存储根下，索引与全量扫描都须排除 */
export const TRASH_DIR_NAME = '.trash'

/** 回收站支持的内容类型：笔记、公众号文章、整部作品、作品卷、作品章节 */
export const TRASH_KINDS = ['note', 'wechatArticle', 'pressProject', 'pressVolume', 'pressChapter'] as const

/** 内容类型：决定条目归属、筛选口径与恢复策略 */
export type TrashContentKind = (typeof TRASH_KINDS)[number]

/** 类型展示名：筛选标签与列表徽标同源，新增类型时一并补齐 */
export const TRASH_KIND_LABELS: Record<TrashContentKind, string> = {
    note: '笔记',
    wechatArticle: '公众号文章',
    pressProject: '作品',
    pressVolume: '作品卷',
    pressChapter: '作品章节',
}

/** 判断是否为受支持的内容类型（类型收窄辅助） */
export function isTrashContentKind(value: unknown): value is TrashContentKind {
    return typeof value === 'string' && (TRASH_KINDS as readonly string[]).includes(value)
}

/** 回收站条目：一条对应 .trash 下的一个子目录 */
export interface TrashItem {
    /** .trash 下的子目录名，仅含小写字母、数字与连字符 */
    id: string
    /** 内容类型 */
    kind: TrashContentKind
    /** 删除前的内容标题，空标题由前端回落占位文案 */
    title: string
    /** 删除前的存储根相对位置，用于展示与恢复落点提示 */
    location: string
    /** 删除时间，ISO 8601 */
    deletedAt: string
    /** 删除操作人：本机系统用户名，旧记录可能为空串 */
    deletedBy: string
}

/** 单条回收站操作失败的原因 */
export interface TrashFailure {
    /** 出错的回收站条目 id */
    id: string
    /** 失败原因，可直接展示给用户 */
    message: string
}

/** trash/list 响应：retentionDays 为 0 表示不自动清理 */
export interface TrashListResult {
    items: TrashItem[]
    retentionDays: number
}

/** 恢复成功的一条记录：携带条目 id、类型与恢复后的位置 */
export interface TrashRestoredEntry {
    id: string
    kind: TrashContentKind
    location: string
}

/** trash/restore 请求 */
export interface TrashRestoreRequest {
    ids: string[]
}

/** trash/restore 响应 */
export interface TrashRestoreResult {
    restored: TrashRestoredEntry[]
    failures: TrashFailure[]
}

/** trash/purge 请求：彻底删除指定条目 */
export interface TrashPurgeRequest {
    ids: string[]
}

/** trash/purge 响应 */
export interface TrashPurgeResult {
    purgedIds: string[]
    failures: TrashFailure[]
}

/** trash/clear 请求：指定类型时只清空该类型，缺省清空全部 */
export interface TrashClearRequest {
    kind?: TrashContentKind
}

/** trash/clear 响应：清空回收站 */
export interface TrashClearResult {
    purgedCount: number
    failures: TrashFailure[]
}

/** 回收站条目 id 的形态：时间戳加随机串，只允许小写字母、数字与连字符 */
export const TRASH_ITEM_ID_PATTERN = /^[0-9a-z-]+$/

/** 判断是否为合法的回收站条目 id（类型收窄辅助） */
export function isTrashItemId(value: unknown): value is string {
    return typeof value === 'string' && TRASH_ITEM_ID_PATTERN.test(value)
}

/** 判断是否为合法的非空 id 列表（恢复与清除共用） */
function isNonEmptyIdList(value: unknown): value is string[] {
    return Array.isArray(value) && value.length > 0 && value.every((item: unknown) => isTrashItemId(item))
}

/** 判断是否为合法的恢复请求 */
export function isTrashRestoreRequest(payload: unknown): payload is TrashRestoreRequest {
    if (typeof payload !== 'object' || payload === null) {
        return false
    }
    return isNonEmptyIdList((payload as { ids?: unknown }).ids)
}

/** 判断是否为合法的彻底清除请求 */
export function isTrashPurgeRequest(payload: unknown): payload is TrashPurgeRequest {
    if (typeof payload !== 'object' || payload === null) {
        return false
    }
    return isNonEmptyIdList((payload as { ids?: unknown }).ids)
}

/** 判断是否为合法的清空请求：空对象与仅带 kind 两种形态 */
export function isTrashClearRequest(payload: unknown): payload is TrashClearRequest {
    if (typeof payload !== 'object' || payload === null) {
        return false
    }
    const kind = (payload as { kind?: unknown }).kind
    return kind === undefined || isTrashContentKind(kind)
}
