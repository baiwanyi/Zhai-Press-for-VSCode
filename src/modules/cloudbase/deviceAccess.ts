/**
 * 云开发设备绑定协议桥：把 ProxySession 的配对、会话与设备能力包装成宿主协议可调用的形态。
 * 复用约定：会话与凭据一律由 ProxySession 负责，本层只做未配置判定、设备结果归一与中文错误转换；
 * 前端拿到的状态只有基址、配对标记、是否有会话与设备标识，任何凭据都不出扩展宿主。
 * 关键约束：未配置平台基址时设备类方法必须抛可执行中文提示，不返回空列表——
 * 否则界面会把「没配置」显示成「没有设备」，用户找不到补救入口。
 */
import { ProxyClientError } from '@modules/cloudbase/deviceAuth/proxySession'
import type { ProxySession } from '@modules/cloudbase/deviceAuth/proxySession'
import type { DevicesResult, DevicePairRequest, DeviceBindingStatus, PairingCodeIssued } from '@shared/types/cloudbaseDevice'

/** 云开发设备绑定能力：装配层注入，路由只按协议调用，不感知会话与签名细节 */
export interface DeviceBindingAccess {
    readonly status: () => Promise<DeviceBindingStatus>
    readonly devices: () => Promise<DevicesResult>
    readonly pair: (request: DevicePairRequest) => Promise<void>
    /** 签发一次性配对码：只返回码与有效期，不替用户绑定 */
    readonly issuePairingCode: () => Promise<PairingCodeIssued>
    readonly revoke: (clientId: string) => Promise<void>
    readonly logout: () => Promise<void>
}

/** 未配置平台基址时的统一提示：与命令、账号页共用同一句，避免多处文案漂移 */
const UNCONFIGURED_MESSAGE = '尚未配置云开发环境 ID：请在设置中填写后重试'

/** 取会话：未配置平台时给出可执行提示，不静默失败 */
function requireSession(session: ProxySession | null): ProxySession {
    if (session === null) {
        throw new ProxyClientError('PROXY_UNCONFIGURED', UNCONFIGURED_MESSAGE, 0, false)
    }
    return session
}

/**
 * 构造云开发设备绑定能力。
 * @param getSession 取当前会话；未配置平台基址时返回 null
 * @param issuePairingCode 签发一次性配对码；由装配层注入，依赖扩展上下文与 CLI 登录态
 */
export function createDeviceBindingAccess(
    getSession: () => ProxySession | null,
    issuePairingCode: () => Promise<PairingCodeIssued>,
): DeviceBindingAccess {
    return {
        status: async (): Promise<DeviceBindingStatus> => {
            const session = getSession()
            if (session === null) {
                return { baseUrl: '', paired: false, hasSession: false, clientId: null }
            }
            return {
                baseUrl: session.baseUrl(),
                paired: await session.isPaired(),
                hasSession: session.hasSession(),
                clientId: session.currentClientId(),
            }
        },
        devices: async (): Promise<DevicesResult> => {
            const session = requireSession(getSession())
            const devices = await session.listDevices()
            return { devices: [...devices], currentClientId: session.currentClientId() }
        },
        pair: async (request: DevicePairRequest): Promise<void> => {
            const session = requireSession(getSession())
            await session.pair(request.pairingCode, request.deviceName)
        },
        issuePairingCode: async (): Promise<PairingCodeIssued> => issuePairingCode(),
        revoke: async (clientId: string): Promise<void> => {
            const session = requireSession(getSession())
            await session.revokeDevice(clientId)
        },
        logout: async (): Promise<void> => {
            const session = requireSession(getSession())
            await session.logout()
        },
    }
}
