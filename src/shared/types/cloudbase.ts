/**
 * 云开发信息前端契约：与 cloudbase-info 云函数返回的 data DTO 一一对应。
 * 复用约定：本文件只声明白名单字段，不复用云端原始 API 响应结构；所有金额与资源点由服务端折算完成。
 * 关键约束：isLive=false 表示管理 API 暂不可用，界面必须展示降级提示而非把零值当作真实用量。
 */

/** 云开发接入状态：供卡片判断是否需要引导绑定设备 */
export interface CloudbaseStatusPayload {
    readonly envConfigured: boolean
    readonly paired: boolean
}

/** 云开发服务器连通性：由宿主请求 /health 判定，只暴露布尔结果 */
export interface CloudbaseHealthPayload {
    readonly isReachable: boolean
}

/** 模块资源点消耗 */
export interface CloudbaseModuleCredits {
    readonly module: string
    readonly label: string
    readonly credits: number
}

/** 云开发环境与套餐信息 */
export interface CloudbaseInfoPayload {
    readonly env: {
        readonly alias: string
        readonly maskedEnvId: string
        readonly status: string
        readonly region: string
        readonly packageId: string
        readonly packageName: string
    }
    readonly billing: {
        readonly packageFee: number
        readonly expireTime: string
        readonly isAutoRenew: boolean
    }
    readonly credits: {
        readonly periodStart: string
        readonly periodEnd: string
        readonly quota: number
        readonly packageUsed: number
        readonly packageResourceUsed: number
        readonly overage: number
        readonly historyUsed: number
        readonly remaining: number
        readonly isOverQuota: boolean
        readonly modules: readonly CloudbaseModuleCredits[]
    }
    readonly isLive: boolean
    readonly fetchedAt: number
}
