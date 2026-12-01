/**
 * 公众号账号仓储：wechat_accounts 的全部读写，供账号服务的列表、创建、更新、删除与鉴权回写共用。
 * 复用约定：SQL 全部走 better-sqlite3 预编译语句，不做字符串拼接；行列命名由本文件统一映射，
 * 调用方不接触 snake_case，也不直接持有 Database 实例之外的连接状态。
 * 关键约束：库内永不写入 AppSecret（凭证在 SecretStorage），本文件因此没有任何密钥列；
 * app_id 唯一，重复添加由 SQLite 的 UNIQUE 约束兜底，调用方负责把约束错误翻译成可读提示；
 * 图文计数与最近推送时间取自 wechat_news，账号表内的冗余列只在写入图文后由推送侧回填。
 */
import type Database from 'better-sqlite3'

/** 账号行：字段名与 DDL 一致，仅在仓储内部使用 */
export interface WechatAccountRow {
    id: string
    name: string
    avatar: string | null
    app_id: string
    account_type: string
    verified: number
    status: string
    last_error_code: number | null
    status_hint: string | null
    fan_count: number
    news_count: number
    last_publish_at: string | null
    /** 默认作者：文章作者字段的初始值，未设置为 null */
    default_author: string | null
    /** 账号备注：随账号信息同步至平台 */
    remark: string | null
    /** 平台同步状态：未同步 / 同步中 / 已同步 / 失败 */
    sync_status: string
    /** 同步失败提示，成功时为 null */
    sync_hint: string | null
    /** 最近一次同步成功时间，未同步过为 null */
    synced_at: string | null
    /** 平台回写的可用动作范围（JSON 数组文本），未回写为 null */
    action_scope: string | null
    created_at: string
    updated_at: string
}

/** 新建账号的落库字段：密钥不在此列，AppID 未配置时传空串 */
export interface WechatAccountRecord {
    id: string
    name: string
    avatar: string | null
    appId: string
    accountType: string
    status: string
    defaultAuthor: string | null
    /** 备注：可空，随账号信息同步至平台 */
    remark: string | null
    createdAt: string
}

/** 账号设置更新：不含 AppID、密钥与鉴权状态 */
export interface WechatAccountProfilePatch {
    id: string
    name: string
    accountType: string
    defaultAuthor: string | null
    remark: string | null
    updatedAt: string
}

/** 平台同步结果回写：状态、提示、成功时间与动作范围一并落库 */
export interface WechatAccountSyncPatch {
    id: string
    syncStatus: string
    syncHint: string | null
    syncedAt: string | null
    /** JSON 数组文本；本轮未回写时传 null 表示保持原值 */
    actionScope: string | null
    updatedAt: string
}

/** 鉴权结果回写：状态、错误码与提示一并落库，重启后列表仍能给出可执行指引 */
export interface WechatAccountAuthPatch {
    id: string
    status: string
    errorCode: number | null
    statusHint: string | null
    updatedAt: string
}

/** 图文聚合：按账号统计图文数与最近推送时间 */
export interface WechatNewsMetric {
    newsCount: number
    lastPublishAt: string | null
}

/** 列出全部账号，按最近更新倒序 */
export function listWechatAccounts(db: Database.Database): WechatAccountRow[] {
    return db.prepare('SELECT * FROM wechat_accounts ORDER BY updated_at DESC, id ASC').all() as WechatAccountRow[]
}

/** 按本地 id 查账号，不存在返回 null */
export function findWechatAccount(db: Database.Database, id: string): WechatAccountRow | null {
    const row = db.prepare('SELECT * FROM wechat_accounts WHERE id = ?').get(id)
    return row === undefined ? null : (row as WechatAccountRow)
}

/** 按 AppID 查账号：用于创建前的重复校验与提示 */
export function findWechatAccountByAppId(db: Database.Database, appId: string): WechatAccountRow | null {
    const row = db.prepare('SELECT * FROM wechat_accounts WHERE app_id = ?').get(appId)
    return row === undefined ? null : (row as WechatAccountRow)
}

/** 插入账号：唯一约束冲突时抛出 better-sqlite3 原始错误，由服务层翻译 */
export function insertWechatAccount(db: Database.Database, record: WechatAccountRecord): void {
    db.prepare(
        `INSERT INTO wechat_accounts
            (id, name, avatar, app_id, account_type, verified, status, fan_count, news_count,
             default_author, remark, created_at, updated_at)
         VALUES
            (@id, @name, @avatar, @appId, @accountType, 0, @status, 0, 0,
             @defaultAuthor, @remark, @createdAt, @createdAt)`,
    ).run(record)
}

/** 更新账号设置：名称、类型、默认作者与备注；AppID 走 updateWechatAccountAppId，鉴权状态单独维护 */
export function updateWechatAccountProfile(db: Database.Database, patch: WechatAccountProfilePatch): void {
    db.prepare(
        `UPDATE wechat_accounts
            SET name = @name, account_type = @accountType, default_author = @defaultAuthor,
                remark = @remark, updated_at = @updatedAt
          WHERE id = @id`,
    ).run(patch)
}

/**
 * 回写平台同步结果：动作范围传 null 表示本轮未回写，保留上一次的平台授权快照。
 * 关键约束：同步状态与鉴权状态是两条独立链路，此处不得改动 status / last_error_code。
 */
export function updateWechatAccountSync(db: Database.Database, patch: WechatAccountSyncPatch): void {
    db.prepare(
        `UPDATE wechat_accounts
            SET sync_status = @syncStatus, sync_hint = @syncHint, synced_at = @syncedAt,
                action_scope = COALESCE(@actionScope, action_scope), updated_at = @updatedAt
          WHERE id = @id`,
    ).run(patch)
}

/** 回写 AppID：保存凭据时一并写入，冲突由部分唯一索引兜底 */
export function updateWechatAccountAppId(db: Database.Database, id: string, appId: string): void {
    db.prepare('UPDATE wechat_accounts SET app_id = @appId WHERE id = @id').run({ id, appId })
}

/** 回写鉴权结果：成功后清空错误码与提示，失败时保留可执行指引 */
export function updateWechatAccountAuth(db: Database.Database, patch: WechatAccountAuthPatch): void {
    db.prepare(
        `UPDATE wechat_accounts
            SET status = @status, last_error_code = @errorCode, status_hint = @statusHint, updated_at = @updatedAt
          WHERE id = @id`,
    ).run(patch)
}

/** 删除账号行：只删本表记录，密钥由服务层同步清理 */
export function deleteWechatAccount(db: Database.Database, id: string): void {
    db.prepare('DELETE FROM wechat_accounts WHERE id = ?').run(id)
}

/** 聚合各账号的图文数与最近推送时间：一次查询取全量，避免列表 N+1 */
export function readWechatNewsMetrics(db: Database.Database): Map<string, WechatNewsMetric> {
    const rows = db
        .prepare(
            `SELECT account_id, COUNT(*) AS news_count, MAX(published_at) AS last_publish_at
               FROM wechat_news
              GROUP BY account_id`,
        )
        .all() as { account_id: string; news_count: number; last_publish_at: string | null }[]
    const metrics = new Map<string, WechatNewsMetric>()
    for (const row of rows) {
        metrics.set(row.account_id, { newsCount: row.news_count, lastPublishAt: row.last_publish_at })
    }
    return metrics
}
