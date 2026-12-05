/**
 * 账号同步传输：把本地账号信息推送到云开发服务器，并用平台回写的动作范围落库。
 * 复用约定：复用 ProxySession 的请求管线（超时、包络校验、错误归一），
 * 本层只组织同步字段并把失败翻成可重试的中文提示，不持有任何凭据。
 * 关键约束：同步内容**不含** AppSecret、access_token、refreshToken、sessionToken、
 * 文章正文与本地目录；字段由本层显式构造，不接受前端透传的任意键。
 */
import { ProxyClientError } from '@modules/cloudbase/deviceAuth/proxySession'
import type { ProxySession } from '@modules/cloudbase/deviceAuth/proxySession'
import type { WechatAccountStatus, WechatAccountType } from '@shared/types/wechat'

/** 同步字段：与账号同步契约的七项内容一一对应 */
export interface WechatAccountSyncPayload {
    /** 平台账号别名，与 AppID 同值 */
    readonly alias: string
    /** 显示名称 */
    readonly displayName: string
    /** 账号类型 */
    readonly accountType: WechatAccountType
    /** 认证状态 */
    readonly verified: boolean
    /** 默认作者，未设置为 null */
    readonly defaultAuthor: string | null
    /** 备注，未填写为 null */
    readonly remark: string | null
    /** 账号状态 */
    readonly status: WechatAccountStatus
}

/** 同步结果：成功带平台回写的动作范围，失败带可展示的中文提示 */
export type WechatAccountSyncOutcome =
    | { readonly ok: true; readonly actionScope: string[] }
    | { readonly ok: false; readonly message: string }

/** 同步能力：由装配层注入，未配置平台基址时返回提示而不是抛异常 */
export interface WechatAccountSyncTransport {
    readonly sync: (payload: WechatAccountSyncPayload) => Promise<WechatAccountSyncOutcome>
}

/** 未配置平台基址时的统一提示，与设备类方法共用一句 */
const UNCONFIGURED_MESSAGE = '尚未配置云开发服务器地址：请在设置中填写云开发环境 ID 后重试'

/** 收窄平台回写的动作范围：只保留非空字符串，脏值丢弃而不是整条失败 */
function readActionScope(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return []
    }
    return value.filter((item): item is string => typeof item === 'string' && item.length > 0)
}

/**
 * 构造账号同步传输。
 * @param getSession 取当前会话；未配置平台基址时返回 null
 */
export function createWechatAccountSyncTransport(
    getSession: () => ProxySession | null,
): WechatAccountSyncTransport {
    return {
        sync: async (payload: WechatAccountSyncPayload): Promise<WechatAccountSyncOutcome> => {
            const session = getSession()
            if (session === null) {
                return { ok: false, message: UNCONFIGURED_MESSAGE }
            }
            try {
                const token = await session.ensureSession()
                const envelope = await session.platformRequest('/wechat/proxy/accounts/sync', {
                    method: 'POST',
                    headers: { Authorization: `Bearer ${token}` },
                    body: JSON.stringify(payload),
                })
                return { ok: true, actionScope: readActionScope(envelope.data?.['actionScope']) }
            } catch (error) {
                if (error instanceof ProxyClientError) {
                    return { ok: false, message: error.message }
                }
                if (error instanceof Error) {
                    return { ok: false, message: `账号同步失败：${error.message}` }
                }
                throw error
            }
        },
    }
}
