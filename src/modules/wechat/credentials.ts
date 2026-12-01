/**
 * 公众号历史密钥清理：中转版本不再在本地保存 AppSecret，本模块只保留删除能力。
 * 复用约定：账号删除时按 `zhai.wechat.appSecret.{accountId}` 清掉历史残留键，
 * 全局一次性清理由 upgrade 负责；接口形态与 SecretStorage 同形，便于单测替换。
 * 关键约束：不提供读取与写入——本地已无任何业务路径需要 AppSecret，
 * 保留写入口子等于把已关闭的泄密钥通道重新打开。
 */
import type * as vscode from 'vscode'

/** SecretStorage 中历史密钥键的统一前缀，与 upgrade 的清理前缀保持一致 */
const SECRET_KEY_PREFIX = 'zhai.wechat.appSecret.'

/**
 * 历史密钥清理：只删不存，删除不存在的键不算失败。
 * 返回 PromiseLike 而非 Promise：VSCode 的 SecretStorage 返回 Thenable，await 即可。
 */
export interface WechatSecretStore {
    remove(accountId: string): PromiseLike<void>
}

/** 由扩展上下文的 SecretStorage 构造历史密钥清理器 */
export function createWechatSecretStore(storage: vscode.SecretStorage): WechatSecretStore {
    return {
        remove: (accountId: string): PromiseLike<void> => storage.delete(`${SECRET_KEY_PREFIX}${accountId}`),
    }
}
