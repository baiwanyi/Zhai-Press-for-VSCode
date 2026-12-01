/**
 * 微信中转设备契约：设备状态、摘要、配对码与配对/吊销/状态请求的载荷收窄。
 * 复用约定：字段由云端回写，客户端只做形态收窄、不新增本地推断；与 wechat.ts 的账号/图文契约分离，
 * wechat.ts 以转发方式保持既有 import 路径不变。
 * 关键约束：云端只回写 active / revoked 两种状态；配对码提交前统一转大写；设备标识禁止路径分隔符。
 */

/** 中转设备状态：active 表示可正常调用，revoked 表示已吊销且必须重新配对。 */
export const WECHAT_DEVICE_STATUSES = ['active', 'revoked'] as const

/** 中转设备状态取值 */
export type WechatDeviceStatus = (typeof WECHAT_DEVICE_STATUSES)[number]

/** 配对码形态：运维签发的一次性 8 位字母数字 */
const PAIRING_CODE_PATTERN = /^[A-Za-z0-9]{8}$/

/** 设备标识形态：云端签发的 clientId，禁止出现路径分隔符 */
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** 设备名长度上限：仅用于设备列表展示与输入约束 */
export const WECHAT_DEVICE_NAME_MAX = 40

/** 设备摘要：字段由云端回写，客户端只做收窄，不新增本地推断字段 */
export interface WechatDeviceSummary {
    /** 设备在平台侧的唯一标识 */
    clientId: string
    /** 绑定设备时填写的设备名 */
    deviceName: string
    /** 设备状态 */
    status: WechatDeviceStatus
    /** 活跃会话数 */
    activeSessions: number
    /** 绑定时间（ISO 8601），云端未回写时为 null */
    createdAt: string | null
    /** 最近活跃时间（ISO 8601），云端未回写时为 null */
    lastSeenAt: string | null
    /** 是否为当前设备：吊销自己会立即失效，界面须二次确认 */
    isCurrent: boolean
}

/** wechat/proxy/devices 响应 */
export interface WechatDevicesResult {
    devices: WechatDeviceSummary[]
    /** 当前设备标识：未绑定时为 null */
    currentClientId: string | null
}

/** wechat/proxy/status 响应：只暴露可观测状态，不含任何凭据 */
export interface WechatProxyStatus {
    /** 平台基址，未配置时为空串 */
    baseUrl: string
    /** 是否已配对（本地存在 clientId 与设备凭据） */
    paired: boolean
    /** 运行时是否已建立会话（仅内存，不落盘） */
    hasSession: boolean
    /** 当前设备标识，未绑定时为 null */
    clientId: string | null
}

/** wechat/proxy/pair 请求：一次性配对码 + 设备名 */
export interface WechatProxyPairRequest {
    /** 8 位配对码，提交前统一转大写 */
    pairingCode: string
    /** 设备名，写入设备列表用于日后辨识 */
    deviceName: string
}

/** wechat/proxy/revoke 请求：吊销指定设备 */
export interface WechatProxyRevokeRequest {
    /** 目标设备标识 */
    clientId: string
}

/** 收窄配对码：形态不符返回空串，由调用方判定为非法 */
export function readPairingCode(value: unknown): string {
    if (typeof value !== 'string') {
        return ''
    }
    const code = value.trim().toUpperCase()
    return PAIRING_CODE_PATTERN.test(code) ? code : ''
}

/** 判断是否为设备配对请求：配对码与设备名都必须合法 */
export function isWechatProxyPairRequest(payload: unknown): payload is WechatProxyPairRequest {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
        return false
    }
    const candidate = payload as { pairingCode?: unknown; deviceName?: unknown }
    if (readPairingCode(candidate.pairingCode).length === 0) {
        return false
    }
    if (typeof candidate.deviceName !== 'string') {
        return false
    }
    const deviceName = candidate.deviceName.trim()
    return deviceName.length > 0 && deviceName.length <= WECHAT_DEVICE_NAME_MAX
}

/** 判断是否为设备吊销请求：设备标识须符合云端签发形态 */
export function isWechatProxyRevokeRequest(payload: unknown): payload is WechatProxyRevokeRequest {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
        return false
    }
    const { clientId } = payload as { clientId?: unknown }
    return typeof clientId === 'string' && DEVICE_ID_PATTERN.test(clientId)
}
