/**
 * 云开发设备绑定协议路由：把 cloudbase/device/* 方法分发到设备绑定能力。
 * 复用约定：入参收窄统一在 shared/types/cloudbaseDevice 完成，本层只做方法名到能力的映射，
 * 不解析业务字段、不拼装提示文案；与微信公众号业务路由完全分离。
 * 关键约束：方法名与 shared/types/cloudbaseDeviceMethods 一一对应，新增方法须两侧同时维护；
 * 未登记的方法一律抛错，避免拼错方法名时静默返回空结果。
 */
import { isDevicePairRequest, isDeviceRevokeRequest, readPairingCode } from '@shared/types/cloudbaseDevice'
import { CLOUDBASE_DEVICE_METHODS } from '@shared/types/cloudbaseDeviceMethods'
import type { DeviceBindingAccess } from './deviceAccess'

/** 云开发路由依赖：只注入设备绑定能力 */
export interface CloudbaseRouteDeps {
    /** 配对、设备列表、吊销与登出，未配置环境时由实现给出中文提示 */
    deviceBinding: DeviceBindingAccess
}

/** 云开发设备绑定路由：供仪表盘等面板调用 */
export class CloudbaseRoutes {
    public constructor(private readonly deps: CloudbaseRouteDeps) {}

    /** 分发一个云开发设备绑定请求：方法名未登记时抛错 */
    public async handle(method: string, payload: unknown): Promise<unknown> {
        switch (method) {
            case CLOUDBASE_DEVICE_METHODS.status:
                // 只读且无参数：页面进入时查询一次，用于展示配对状态与设备引导
                return this.deps.deviceBinding.status()
            case CLOUDBASE_DEVICE_METHODS.devices:
                return this.deps.deviceBinding.devices()
            case CLOUDBASE_DEVICE_METHODS.pair: {
                if (!isDevicePairRequest(payload)) {
                    throw new Error(
                        `${CLOUDBASE_DEVICE_METHODS.pair} 参数非法：配对码须为 8 位字母数字，设备名须为 1~40 字符`,
                    )
                }
                return this.deps.deviceBinding.pair({
                    pairingCode: readPairingCode(payload.pairingCode),
                    deviceName: payload.deviceName.trim(),
                })
            }
            case CLOUDBASE_DEVICE_METHODS.issuePairingCode:
                return this.deps.deviceBinding.issuePairingCode()
            case CLOUDBASE_DEVICE_METHODS.revoke: {
                if (!isDeviceRevokeRequest(payload)) {
                    throw new Error(`${CLOUDBASE_DEVICE_METHODS.revoke} 参数非法：clientId 须为云端签发的设备标识`)
                }
                return this.deps.deviceBinding.revoke(payload.clientId)
            }
            case CLOUDBASE_DEVICE_METHODS.logout:
                return this.deps.deviceBinding.logout()
            default:
                throw new Error(`未知的云开发设备绑定协议方法：${method}`)
        }
    }
}
