/**
 * 账号凭据代理传输：把 AppID/AppSecret 经设备会话送入云端网关，由云端加密落库并换取 access_token。
 * 复用约定：复用 ProxySession 的请求管线与包络校验，字段显式构造，不接受前端透传的任意键。
 * 关键约束：AppSecret 只存在于单次请求体，不写本地库、不进日志；响应只取掩码与鉴权状态，不回显密钥。
 */
import { ProxyClientError } from '@modules/cloudbase/deviceAuth/proxySession'
import type { ProxySession } from '@modules/cloudbase/deviceAuth/proxySession'

/** 云端凭据写入载荷：别名即 AppID，appSecret 为一次性明文 */
export interface WechatAccountCredentialPayload {
    readonly alias: string
    readonly appid: string
    readonly appSecret: string
}

/** 凭据写入结果：成功只带掩码与鉴权状态，失败带可展示的中文提示 */
export type WechatAccountCredentialOutcome =
    | { readonly ok: true; readonly appSecretMask: string; readonly verified: boolean }
    | { readonly ok: false; readonly message: string }

/** 凭据写入能力：由装配层注入，未配置会话时返回提示而不是抛异常 */
export interface WechatAccountCredentialTransport {
    readonly save: (payload: WechatAccountCredentialPayload) => Promise<WechatAccountCredentialOutcome>
}

/** 未配置平台基址时的统一提示 */
const UNCONFIGURED_MESSAGE = '尚未配置云开发服务器地址：请在设置中填写云开发环境 ID 后重试'

/**
 * 构造凭据代理传输。
 * @param getSession 取当前会话；未配置平台基址时返回 null
 */
export function createWechatAccountCredentialTransport(
    getSession: () => ProxySession | null,
): WechatAccountCredentialTransport {
    return {
        save: async (payload: WechatAccountCredentialPayload): Promise<WechatAccountCredentialOutcome> => {
            const session = getSession()
            if (session === null) {
                return { ok: false, message: UNCONFIGURED_MESSAGE }
            }
            try {
                const token = await session.ensureSession()
                const envelope = await session.platformRequest('/wechat/proxy/accounts/credentials', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${token}` },
                    body: JSON.stringify(payload),
                })
                const data = envelope.data
                return {
                    ok: true,
                    appSecretMask: typeof data?.['appSecretMask'] === 'string' ? data['appSecretMask'] : '',
                    verified: data?.['verified'] === true,
                }
            } catch (error) {
                if (error instanceof ProxyClientError) {
                    return { ok: false, message: error.message }
                }
                if (error instanceof Error) {
                    return { ok: false, message: `云端凭据保存失败：${error.message}` }
                }
                throw error
            }
        },
    }
}
