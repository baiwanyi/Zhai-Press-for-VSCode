/**
 * 云开发层装配：设备会话生命周期、设备绑定命令与云开发设备路由收成一份依赖包。
 * 复用约定：设备会话的持久化由 deviceAuthLayer 维护，本层只在扩展激活时装配一次并监听环境 ID 变化；
 * 公众号业务经 getDeviceAuthSession() 取同一份会话，两条业务线共享设备身份但各自独立路由。
 * 关键约束：会话装配必须先于任何面板请求，且环境 ID 变更时清空旧会话，避免沿用旧网关地址。
 */
import * as vscode from 'vscode'
import { CloudbaseRoutes } from '@modules/cloudbase/cloudbaseRoutes'
import { createDeviceBindingAccess } from '@modules/cloudbase/deviceAccess'
import { issuePairingCode, registerCloudbaseDeviceBindingCommands } from '@modules/cloudbase/deviceBindingCommand'
import type { AccountSyncSummary } from '@modules/cloudbase/deviceBindingCommand'
import { configureDeviceAuthTransport, getDeviceAuthSession } from './deviceAuthLayer'

/** 装配依赖 */
export interface CloudbaseLayerDeps {
    context: vscode.ExtensionContext
    /** 绑定成功后的补同步回调（公众号账号）：由扩展入口注入，避免云开发层依赖公众号模块 */
    onPaired?: () => Promise<AccountSyncSummary>
}

/** 装配产物：设备路由交给面板 */
export interface CloudbaseLayer {
    routes: CloudbaseRoutes
}

/** 装配云开发层：设备会话 + 绑定命令 + 设备路由 */
export function assembleCloudbaseLayer(deps: CloudbaseLayerDeps): CloudbaseLayer {
    const { context, onPaired } = deps
    // 设备会话由统一装配层创建，公众号业务经 getDeviceAuthSession() 消费同一实例
    configureDeviceAuthTransport(context)
    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration('zhai.cloudbase.envId')) {
                configureDeviceAuthTransport(context)
            }
        }),
    )
    registerCloudbaseDeviceBindingCommands(context, () => getDeviceAuthSession(), onPaired)
    return {
        routes: new CloudbaseRoutes({
            deviceBinding: createDeviceBindingAccess(() => getDeviceAuthSession(), () => issuePairingCode(context)),
        }),
    }
}
