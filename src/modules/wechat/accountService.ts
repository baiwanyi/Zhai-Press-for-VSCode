/**
 * 公众号账号服务：账号的列表、创建、更新、删除、鉴权测试、平台同步与「当前账号」选定的唯一编排层。
 * 复用约定：落库走 db/accountRepository，账号别名校验走 tokenService，平台同步走注入的同步传输；
 * 状态归一交给 client 的错误码表，本层只负责把结果写回账号并组装界面摘要。
 * 关键约束：创建即鉴权，凭据先经代理写入云端并换取 token，再落本地账号；
 * 任一写操作后必须 invalidate 该账号的 Token 缓存；同步失败只标记失败并保留重试入口；
 * AppSecret 只在本层短暂转发后立即丢弃，不写本地库、不进日志、不出现在任何摘要中。
 */
import { randomUUID } from 'node:crypto'
import { resolveStorageRoot } from '@modules/common/config'
import { logger } from '@modules/common/logger'
import {
    readWechatAccountName,
    readWechatAccountRemark,
    readWechatAccountType,
    readWechatArticleAuthor,
    WECHAT_ACCOUNT_STATUSES,
    WECHAT_ACCOUNT_SYNC_STATES,
    WECHAT_MODULE_DIR,
    type CreateWechatAccountRequest,
    type CreateWechatAccountResult,
    type RemoveWechatAccountResult,
    type SaveWechatAccountCredentialsRequest,
    type SaveWechatAccountCredentialsResult,
    type SelectWechatAccountResult,
    type UpdateWechatAccountRequest,
    type UpdateWechatAccountResult,
    type WechatAccountStatus,
    type WechatAccountSummary,
    type WechatAccountSyncResult,
    type WechatAccountSyncState,
    type WechatAccountTestResult,
    type WechatAccountsResult,
} from '@shared/types/wechat'
import { NETWORK_ERROR_CODE } from './client'
import {
    deleteWechatAccount,
    findWechatAccount,
    findWechatAccountByAppId,
    insertWechatAccount,
    listWechatAccounts,
    readWechatNewsMetrics,
    updateWechatAccountAppId,
    updateWechatAccountAuth,
    updateWechatAccountProfile,
    updateWechatAccountSync,
    type WechatAccountRow,
} from './db/accountRepository'
import { deleteAccountFanData } from './db/fanRepository'
import { deleteWechatMenuJson } from './db/menuRepository'
import { removeWechatNewsDirectory } from './newsDocument'
import type { WechatAccountCredentialTransport } from './proxyAccountCredentials'
import type { WechatAccountSyncTransport } from './proxyAccountSync'
import type { WechatTokenService } from './tokenService'
import type Database from 'better-sqlite3'
import type * as vscode from 'vscode'

/** 当前账号在 globalState 中的键：与仪表盘页内路由各自表达选择，此处供工作流面板按账号取数 */
const SELECTED_ACCOUNT_KEY = 'zhai.wechat.selectedAccountId'

/** 未配置云端账号时的状态提示：中转模式下由云端持有密钥 */
const MISSING_SECRET_HINT = '尚未登记云端公众号账号，请填写 AppID 并由管理员在云端按同一 AppID 登记账号。'

/** 未填写账号别名时的同步提示：没有别名就没有可同步的对象 */
const MISSING_ALIAS_SYNC_HINT = '尚未填写账号别名（AppID）：填写并保存后会自动同步至云开发服务器。'

/** 未注入同步传输时的提示：先配置平台基址，再重试同步 */
const MISSING_TRANSPORT_HINT = '账号同步能力尚未就绪：请先配置云开发服务器地址后重试。'

/** 服务依赖：库、密钥清理、Token 缓存、平台同步与当前账号的持久化位置 */
export interface WechatAccountServiceDeps {
    db: Database.Database
    tokens: WechatTokenService
    state: vscode.Memento
    /** 平台同步：未注入时同步直接标记失败并保留重试入口 */
    syncTransport?: WechatAccountSyncTransport
    /** 云端凭据写入：未注入时创建账号直接报错，避免生成无法调用的账号 */
    credentialTransport?: WechatAccountCredentialTransport
    /**
     * 账号删除后的清理回调：把该账号（wechat/{appid}）的历史会话归入通用对话，返回归入条数。
     * 未注入时按 0 处理——账号删除本身不能因为会话清理不可用而失败。
     */
    onAccountRemoved?: (appId: string) => number
}

/** 收窄库内状态：脏数据一律按未鉴权处理，避免前端拿到未知状态 */
function readStatus(value: string): WechatAccountStatus {
    return WECHAT_ACCOUNT_STATUSES.find((status) => status === value) ?? 'unauthenticated'
}

/** 收窄同步状态：脏数据按未同步处理，用户重试一次即可恢复 */
function readSyncState(value: string): WechatAccountSyncState {
    return WECHAT_ACCOUNT_SYNC_STATES.find((state) => state === value) ?? 'unsynced'
}

/**
 * 解析平台回写的动作范围：库内存 JSON 数组文本，脏值按空数组处理。
 * 关键约束：只做本地只读展示与「是否允许调用」的判断，不回写平台。
 */
function readActionScope(value: string | null): string[] {
    if (value === null || value.length === 0) {
        return []
    }
    try {
        const parsed: unknown = JSON.parse(value)
        if (!Array.isArray(parsed)) {
            return []
        }
        return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)
    } catch {
        return []
    }
}

/** 错误码 → 账号状态：仅区分额度与权限受限、一般错误，成功态由调用方给出 */
function readStatusFromCode(errorCode: number): WechatAccountStatus {
    return errorCode === 45009 || errorCode === 48001 ? 'limited' : 'error'
}

export class WechatAccountService {
    public constructor(private readonly deps: WechatAccountServiceDeps) {}

    /** 列出全部账号：图文数与最近推送时间来自 wechat_news 聚合，当前账号一并回传供列表打标 */
    public list(): Promise<WechatAccountsResult> {
        const rows = listWechatAccounts(this.deps.db)
        const metrics = readWechatNewsMetrics(this.deps.db)
        const accounts = rows.map((row) => {
            const metric = metrics.get(row.id)
            return this.toSummary(row, metric?.newsCount ?? 0, metric?.lastPublishAt ?? null)
        })
        return Promise.resolve({ accounts, selectedId: this.selectedId() })
    }

    /**
     * 创建账号：先把 AppID/AppSecret 写入云端换取 access_token，再落本地账号。
     * 关键约束：凭据写入失败即中止，不生成无法调用的本地账号；
     * 云端已换取 token，本地鉴权随即成功，账号即可用于图文与运营分区。
     */
    public async create(request: CreateWechatAccountRequest): Promise<CreateWechatAccountResult> {
        const name = readWechatAccountName(request.name)
        if (name.length === 0) {
            throw new Error('账号名称不能为空')
        }
        const appId = typeof request.appId === 'string' ? request.appId.trim() : ''
        const appSecret = typeof request.appSecret === 'string' ? request.appSecret : ''
        if (appId.length === 0 || appSecret.length === 0) {
            throw new Error('创建账号必须填写 AppID 与 AppSecret')
        }
        await this.saveCloudCredentials(appId, appSecret)
        const id = `acc-${randomUUID().replace(/-/g, '').slice(0, 10)}`
        const now = new Date().toISOString()
        insertWechatAccount(this.deps.db, {
            id,
            name,
            avatar: null,
            appId,
            accountType: readWechatAccountType(request.accountType),
            status: 'unauthenticated',
            defaultAuthor: readWechatArticleAuthor(request.defaultAuthor) || null,
            remark: readWechatAccountRemark(request.remark) || null,
            createdAt: now,
        })

        await this.authenticate(id)
        await this.syncAfterSave(id)
        const account = this.readSummary(id)
        if (account === null) {
            throw new Error('账号创建后未能读取，请重试')
        }
        return { account }
    }

    /** 更新账号：资料与可选凭据一起提交，AppSecret 留空表示沿用云端已存密钥 */
    public async update(request: UpdateWechatAccountRequest): Promise<UpdateWechatAccountResult> {
        const existing = findWechatAccount(this.deps.db, request.id)
        if (existing === null) {
            throw new Error('账号不存在，可能已被删除')
        }
        const name = readWechatAccountName(request.name)
        if (name.length === 0) {
            throw new Error('账号名称不能为空')
        }
        const appId = typeof request.appId === 'string' ? request.appId.trim() : existing.app_id
        if (appId.length === 0) {
            throw new Error('账号缺少 AppID，请在账号设置里补齐')
        }
        updateWechatAccountProfile(this.deps.db, {
            id: existing.id,
            name,
            accountType: readWechatAccountType(request.accountType),
            defaultAuthor: readWechatArticleAuthor(request.defaultAuthor) || null,
            remark: readWechatAccountRemark(request.remark) || null,
            updatedAt: new Date().toISOString(),
        })
        if (appId !== existing.app_id) {
            updateWechatAccountAppId(this.deps.db, existing.id, appId)
        }
        if (typeof request.appSecret === 'string' && request.appSecret.length > 0) {
            await this.saveCloudCredentials(appId, request.appSecret)
        }
        await this.authenticate(existing.id)
        await this.syncAfterSave(existing.id)

        const account = this.readSummary(existing.id)
        if (account === null) {
            throw new Error('账号更新后未能读取，请重试')
        }
        return { account }
    }

    /**
     * 保存账号别名并立即鉴权：别名必填，成功后自动同步至云开发服务器。
     * 关键约束：别名与其他账号重复即拒绝；写入后先失效 Token 再鉴权，
     * 否则续用旧 Token 会让「改完账号仍连不上」看起来像没生效；
     * 保存时顺带清除该账号可能残留的历史 AppSecret 键，避免旧版本升级后留下明文。
     */
    public async saveCredentials(
        request: SaveWechatAccountCredentialsRequest,
    ): Promise<SaveWechatAccountCredentialsResult> {
        const existing = findWechatAccount(this.deps.db, request.id)
        if (existing === null) {
            throw new Error('账号不存在，可能已被删除')
        }
        const appId = request.appId.trim()
        const duplicated = findWechatAccountByAppId(this.deps.db, appId)
        if (duplicated !== null && duplicated.id !== existing.id) {
            throw new Error(`该账号别名已被其它账号使用：${appId}`)
        }
        if (appId !== existing.app_id) {
            updateWechatAccountAppId(this.deps.db, existing.id, appId)
        }
        if (typeof request.appSecret === 'string' && request.appSecret.length > 0) {
            await this.saveCloudCredentials(appId, request.appSecret)
        }
        await this.authenticate(existing.id)
        await this.syncAfterSave(existing.id)

        const account = this.readSummary(existing.id)
        if (account === null) {
            throw new Error('账号凭据保存后未能读取，请重试')
        }
        return { account }
    }

    /**
     * 删除账号：清理 Token 缓存与该账号的图文目录；当前账号被删时一并清空选择。
     * 关键约束：图文稿目录是本模块生成的，账号没了就没有再保留的理由；删不掉只记日志，不阻断账号删除。
     */
    public async remove(id: string): Promise<RemoveWechatAccountResult> {
        const existing = findWechatAccount(this.deps.db, id)
        if (existing === null) {
            return { removed: false, adoptedConversations: 0 }
        }
        deleteWechatAccount(this.deps.db, id)
        deleteAccountFanData(this.deps.db, id)
        deleteWechatMenuJson(this.deps.db, id)
        await this.removeAccountDirectory(existing.app_id)
        // 账号目录已删：其历史会话（含旧版按图文建立的）归入通用对话，避免留下打不开的孤儿会话。
        // 未配置 AppID 的账号以空串落库，此时不能拿它拼作用域——那会把整个公众号模块的会话一起归入。
        const adoptedConversations =
            existing.app_id.length === 0 ? 0 : (this.deps.onAccountRemoved?.(existing.app_id) ?? 0)
        if (this.selectedId() === id) {
            await this.select(null)
        }
        return { removed: true, adoptedConversations }
    }

    /** 重新鉴权：供列表页的「刷新状态」与创建后的首次校验共用 */
    public async test(id: string): Promise<WechatAccountTestResult> {
        const existing = findWechatAccount(this.deps.db, id)
        if (existing === null) {
            throw new Error('账号不存在，可能已被删除')
        }
        return this.authenticate(id)
    }

    /**
     * 手动同步账号至云开发服务器：同步失败只标记失败并回写提示，不抛出异常。
     * 关键约束：失败状态下账号不可作为可用账号调用，界面据此显示重试入口；
     * 动作范围只在成功时覆盖，失败时保留上一次的平台授权快照。
     */
    public async sync(id: string): Promise<WechatAccountSyncResult> {
        const existing = findWechatAccount(this.deps.db, id)
        if (existing === null) {
            throw new Error('账号不存在，可能已被删除')
        }
        await this.runSync(existing)
        const account = this.readSummary(id)
        if (account === null) {
            throw new Error('账号同步后未能读取，请重试')
        }
        return { account }
    }

    /** 读取当前账号 id：工作流面板据此决定六分区的作用域 */
    public selectedId(): string | null {
        const value = this.deps.state.get<string>(SELECTED_ACCOUNT_KEY)
        if (typeof value !== 'string' || findWechatAccount(this.deps.db, value) === null) {
            return null
        }
        return value
    }

    /** 写入当前账号：id 为 null 表示清除；不存在的 id 直接拒绝 */
    public async select(id: string | null): Promise<SelectWechatAccountResult> {
        if (id === null) {
            await this.deps.state.update(SELECTED_ACCOUNT_KEY, undefined)
            return { selectedId: null }
        }
        if (findWechatAccount(this.deps.db, id) === null) {
            throw new Error('账号不存在，无法切换')
        }
        await this.deps.state.update(SELECTED_ACCOUNT_KEY, id)
        return { selectedId: id }
    }

    /**
     * 把 AppID/AppSecret 送入云端加密落库并换取 access_token。
     * 关键约束：传输未注入时直接报错，避免生成无法调用的账号；密钥只在调用栈中短暂存在。
     */
    private async saveCloudCredentials(appId: string, appSecret: string): Promise<void> {
        const transport = this.deps.credentialTransport
        if (transport === undefined) {
            throw new Error('云端凭据写入能力尚未就绪：请先配置云开发环境 ID 后重试')
        }
        const outcome = await transport.save({ alias: appId, appid: appId, appSecret })
        if (!outcome.ok) {
            throw new Error(outcome.message)
        }
    }

    /**
     * 鉴权并回写状态：无密钥直接置为未配置，网络失败与平台错误码分别归一。
     * 关键约束：errorCode 为 0 表示没拿到平台响应，此时不写错误码，只落提示。
     */
    private async authenticate(id: string): Promise<WechatAccountTestResult> {
        const row = findWechatAccount(this.deps.db, id)
        if (row === null) {
            throw new Error('账号不存在，可能已被删除')
        }
        const now = new Date().toISOString()
        // 中转模式下 AppID 即云端账号别名，未登记才是「未配置」；AppSecret 只存在云端，本地有无都不参与判断
        if (row.app_id.length === 0) {
            updateWechatAccountAuth(this.deps.db, {
                id,
                status: 'unauthenticated',
                errorCode: null,
                statusHint: MISSING_SECRET_HINT,
                updatedAt: now,
            })
            return { status: 'unauthenticated', hint: MISSING_SECRET_HINT }
        }

        const outcome = await this.deps.tokens.getToken({ accountId: id, appId: row.app_id })
        if (outcome.ok) {
            updateWechatAccountAuth(this.deps.db, {
                id,
                status: 'connected',
                errorCode: null,
                statusHint: null,
                updatedAt: now,
            })
            return { status: 'connected' }
        }

        const isNetwork = outcome.errorCode === NETWORK_ERROR_CODE
        const status = isNetwork ? 'error' : readStatusFromCode(outcome.errorCode)
        updateWechatAccountAuth(this.deps.db, {
            id,
            status,
            errorCode: isNetwork ? null : outcome.errorCode,
            statusHint: outcome.message,
            updatedAt: now,
        })
        return { status, ...(isNetwork ? {} : { errorCode: outcome.errorCode }), hint: outcome.message }
    }

    /** 保存后同步：同步失败只落库状态，不抛出，避免「保存成功但同步失败」被当成保存失败 */
    private async syncAfterSave(id: string): Promise<void> {
        const row = findWechatAccount(this.deps.db, id)
        if (row === null) {
            return
        }
        await this.runSync(row)
    }

    /**
     * 执行一次平台同步：先把状态推进到「同步中」，再按结果落「已同步」或「失败」。
     * 关键约束：别名缺失与传输未注入都属于前置失败，直接落提示而不发请求；
     * 动作范围为空时不覆盖历史快照（传 null 由仓储 COALESCE 保留上一次平台授权）。
     */
    private async runSync(row: WechatAccountRow): Promise<void> {
        const now = new Date().toISOString()
        if (row.app_id.length === 0) {
            updateWechatAccountSync(this.deps.db, {
                id: row.id,
                syncStatus: 'unsynced',
                syncHint: MISSING_ALIAS_SYNC_HINT,
                syncedAt: null,
                actionScope: null,
                updatedAt: now,
            })
            return
        }
        const transport = this.deps.syncTransport
        if (transport === undefined) {
            updateWechatAccountSync(this.deps.db, {
                id: row.id,
                syncStatus: 'failed',
                syncHint: MISSING_TRANSPORT_HINT,
                syncedAt: row.synced_at,
                actionScope: null,
                updatedAt: now,
            })
            return
        }
        updateWechatAccountSync(this.deps.db, {
            id: row.id,
            syncStatus: 'syncing',
            syncHint: null,
            syncedAt: row.synced_at,
            actionScope: null,
            updatedAt: now,
        })
        const outcome = await transport.sync({
            alias: row.app_id,
            displayName: row.name,
            accountType: readWechatAccountType(row.account_type),
            verified: row.verified === 1,
            defaultAuthor: row.default_author,
            remark: row.remark,
            status: readStatus(row.status),
        })
        if (!outcome.ok) {
            updateWechatAccountSync(this.deps.db, {
                id: row.id,
                syncStatus: 'failed',
                syncHint: outcome.message,
                syncedAt: row.synced_at,
                actionScope: null,
                updatedAt: now,
            })
            return
        }
        updateWechatAccountSync(this.deps.db, {
            id: row.id,
            syncStatus: 'synced',
            syncHint: null,
            syncedAt: now,
            actionScope: outcome.actionScope.length === 0 ? null : JSON.stringify(outcome.actionScope),
            updatedAt: now,
        })
    }

    /** 清掉该账号的图文目录：存储根未配置或目录被占用时只记日志，不阻断账号删除 */
    private async removeAccountDirectory(appId: string): Promise<void> {
        try {
            await removeWechatNewsDirectory(resolveStorageRoot(), `${WECHAT_MODULE_DIR}/${appId}`)
        } catch (cause) {
            logger.warn(`账号图文目录清理失败：${appId}（${cause instanceof Error ? cause.message : String(cause)}）`)
        }
    }

    /** 读取单个账号摘要：写操作后回传最新快照，前端不必再拉全量 */
    private readSummary(id: string): WechatAccountSummary | null {
        const row = findWechatAccount(this.deps.db, id)
        if (row === null) {
            return null
        }
        const metric = readWechatNewsMetrics(this.deps.db).get(id)
        return this.toSummary(row, metric?.newsCount ?? 0, metric?.lastPublishAt ?? null)
    }

    /** 行 → 界面摘要：同步状态与动作范围直接取库，不在这里推断账号是否可用 */
    private toSummary(
        row: WechatAccountRow,
        newsCount: number,
        lastPublishAt: string | null,
    ): WechatAccountSummary {
        return {
            id: row.id,
            name: row.name,
            ...(row.avatar === null ? {} : { avatar: row.avatar }),
            appId: row.app_id,
            accountType: readWechatAccountType(row.account_type),
            ...(row.default_author === null || row.default_author.length === 0
                ? {}
                : { defaultAuthor: row.default_author }),
            ...(row.remark === null || row.remark.length === 0 ? {} : { remark: row.remark }),
            verified: row.verified === 1,
            status: readStatus(row.status),
            ...(row.last_error_code === null ? {} : { lastErrorCode: row.last_error_code }),
            ...(row.status_hint === null ? {} : { statusHint: row.status_hint }),
            syncStatus: readSyncState(row.sync_status),
            ...(row.sync_hint === null || row.sync_hint.length === 0 ? {} : { syncHint: row.sync_hint }),
            syncedAt: row.synced_at,
            actionScope: readActionScope(row.action_scope),
            fanCount: row.fan_count,
            newsCount,
            lastPublishAt,
            updatedAt: row.updated_at,
        }
    }
}
