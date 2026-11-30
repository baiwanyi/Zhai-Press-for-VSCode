/**
 * 账号调用桥接：把「本地账号 id → 云端账号标识（别名即 AppID）」这段重复流程收在一处。
 * 复用约定：素材、草稿、群发与三个运营服务都走本函数；中转模式下凭证由云端持有，
 * 本函数只做账号存在性检查与 AppID 解析，不再读取本机 AppSecret。
 * 关键约束：账号不存在时抛出可执行提示，由协议层统一转成 toast；
 * `appId` 是云端唯一能定位账号的标识，不得用于任何本机签名或直连调用。
 */
import { findWechatAccount } from './db/accountRepository'
import type { WechatSecretStore } from './credentials'
import type { WechatAccountRow } from './db/accountRepository'
import type { WechatTokenService } from './tokenService'
import type Database from 'better-sqlite3'

/** 取标识所需的依赖：账号表与凭据分发层 */
export interface WechatTokenAccessDeps {
    db: Database.Database
    /**
     * 本机 AppSecret 存储：中转模式下已不参与取凭据（凭证由云端持有），
     * 保留字段只为不打断既有装配，账号摘要展示仍会读它判断「是否配置过」。
     */
    secrets: WechatSecretStore
    tokens: WechatTokenService
}

/** 取到的账号与调用标识：账号行用于读取 AppID、类型等展示字段，appId 直接作为中转请求的 account */
export interface WechatTokenAccess {
    account: WechatAccountRow
    appId: string
}

/** 取当前账号的调用标识（AppID），账号不存在即抛错 */
export async function requireWechatToken(deps: WechatTokenAccessDeps, accountId: string): Promise<WechatTokenAccess> {
    const account = findWechatAccount(deps.db, accountId)
    if (account === null) {
        throw new Error('公众号账号不存在，可能已被删除')
    }
    const outcome = await deps.tokens.getToken({ accountId, appId: account.app_id })
    if (!outcome.ok) {
        throw new Error(outcome.message)
    }
    return { account, appId: outcome.token.appId }
}
