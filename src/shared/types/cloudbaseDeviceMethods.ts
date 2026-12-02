/**
 * 云开发设备绑定协议方法名：Webview 与宿主共用的字面量表。
 * 复用约定：与 WECHAT_METHODS 分开声明，HostMethodName 并联纳入；Webview 与宿主都引用本表，
 * 字面量只在文件里出现一次。
 * 关键约束：方法名变更会破坏 Webview ↔ 宿主契约，须两侧同时确认。
 */

/** 云开发设备绑定协议方法名表：键为语义名，值为协议字面量 */
export const CLOUDBASE_DEVICE_METHODS = {
    /** 设备列表 */
    devices: 'cloudbase/device/devices',
    /** 登出当前会话（不影响其它设备） */
    logout: 'cloudbase/device/logout',
    /** 用配对码绑定设备 */
    pair: 'cloudbase/device/pair',
    /** 签发一次性配对码（只返回码与有效期，不替用户绑定） */
    issuePairingCode: 'cloudbase/device/issuePairingCode',
    /** 吊销指定设备 */
    revoke: 'cloudbase/device/revoke',
    /** 配对与会话状态 */
    status: 'cloudbase/device/status',
} as const

/** 云开发设备绑定协议方法名联合：由字面量表推导 */
export type CloudbaseDeviceMethodName = (typeof CLOUDBASE_DEVICE_METHODS)[keyof typeof CLOUDBASE_DEVICE_METHODS]
