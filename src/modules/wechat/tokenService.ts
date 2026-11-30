/**
 * 账号凭据分发：中转模式下客户端不再换取 access_token，本层只解析出云端账号别名。
 * 复用约定：`getToken` 的返回形状保持不变，`token.appId` 字段承载云端账号标识（别名即 AppID），
 * 这样 openapi 与各 Service 的调用点无需改动；AppID 未填时无法发起业务调用，
 * 本层直接给出可执行提示而不是拼出空标识。
 * 关键约束：凭证换取已整体移交云端（5.3.3 抢刷新权），本文件不得再出现任何换取 Token 的网络调用；
 * 字段名已统一为 appId，不再使用名不副实的 accessToken。
 */
import type { WechatAuthOutcome } from './client'

/** 别名的「有效期」：无实际过期，保留字段以维持既有返回形状 */
const ALIAS_TTL_SECONDS = 7200

/** 鉴权失败事件：中转模式下仅账号被停用等场景会用到 */
export interface WechatAuthFailure {
    accountId: string
    errorCode: number
    message: string
}

/** 构造选项：鉴权失败的上报出口 */
export interface WechatTokenServiceOptions {
    /** 鉴权失败回调：中转模式下由云端统一持有密钥，本层不再主动上报 */
    onAuthFailure?: (failure: WechatAuthFailure) => void
}

/** 凭据请求：别名由 appId 提供，accountId 仅用于错误定位 */
export interface WechatTokenRequest {
    /** 本地账号 id：只用于错误上报与日志定位，不参与别名计算 */
    accountId: string
    /** 云端账号别名：按约定等于公众号 AppID，必填 */
    appId: string
    /** 中转模式下不再需要；AppSecret 只存在云端 */
    appSecret?: string
}

export class WechatTokenService {
    public constructor(private readonly options: WechatTokenServiceOptions = {}) {}

    /**
     * 取该账号的调用凭据：中转模式下就是账号别名本身。
     * 保留 Promise 形态与错误分支，使所有既有调用点（含 `if (!auth.ok)` 判断）无需改动。
     */
    public getToken(request: WechatTokenRequest): Promise<WechatAuthOutcome> {
        // 别名即 AppID：未填写时任何业务动作都无法定位云端账号，这里先拦下
        const alias = request.appId.trim()
        if (alias.length === 0) {
            const failure: WechatAuthFailure = {
                accountId: request.accountId,
                errorCode: 0,
                message: '尚未登记云端公众号账号：请先在「密钥设置」填写 AppID（AppID 即云端账号别名）',
            }
            this.options.onAuthFailure?.(failure)
            return Promise.resolve({ ok: false, errorCode: failure.errorCode, message: failure.message })
        }
        return Promise.resolve({
            ok: true,
            token: { appId: alias, expiresIn: ALIAS_TTL_SECONDS },
        })
    }

    /** 中转模式无本地缓存，保留空实现供既有调用点使用 */
    public invalidate(accountId: string): void {
        // 无需清理：凭据由云端持有，入参仅为保持既有调用签名
        void accountId
    }

    /** 中转模式无本地缓存，保留空实现供既有调用点使用 */
    public clear(): void {
        // 无需清理：凭据由云端持有
    }
}
