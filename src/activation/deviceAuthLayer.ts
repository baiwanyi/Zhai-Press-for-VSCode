/**
 * 设备鉴权装配层：统一创建并持有设备会话实例，供公众号与云开发信息面板共用。
 * 复用约定：会话实现来自 @modules/cloudbase/deviceAuth，本层只读取云开发环境配置并注入宿主 SecretStorage/globalState。
 * 关键约束：环境 ID 变化时旧会话必须清空，避免设置清空后仍沿用旧网关地址；本层不感知公众号业务动作。
 */
import * as vscode from 'vscode'
import { ProxySession } from '@modules/cloudbase/deviceAuth/proxySession'

/** 当前生效的设备会话，未配置云开发环境时为 null */
let activeSession: ProxySession | null = null
/** 设备绑定状态变化事件：配对或吊销成功后触发，供仪表盘等面板刷新 */
const bindingChanged = new vscode.EventEmitter<void>()
export const onDeviceBindingChanged = bindingChanged.event

/** 装配设备会话：读取 zhai.cloudbase.envId 并创建唯一实例 */
export function configureDeviceAuthTransport(context: vscode.ExtensionContext): void {
    activeSession = null
    const envId = vscode.workspace.getConfiguration('zhai.cloudbase').get<string>('envId', '').trim()
    if (envId.length === 0) return
    const baseUrl = `https://${envId}.service.tcloudbase.com/cloudbase/device`
    activeSession = new ProxySession({
        baseUrl,
        readSecret: (key: string): Promise<string | undefined> => Promise.resolve(context.secrets.get(key)),
        writeSecret: (key: string, value: string): Promise<void> => Promise.resolve(context.secrets.store(key, value)),
        deleteSecret: (key: string): Promise<void> => Promise.resolve(context.secrets.delete(key)),
        readState: (key: string): string | undefined => context.globalState.get<string>(key),
        writeState: (key: string, value: string): Promise<void> => Promise.resolve(context.globalState.update(key, value)),
    })
}

/** 当前设备会话：供公众号入口与云开发信息客户端共用 */
export function getDeviceAuthSession(): ProxySession | null {
    return activeSession
}

/** 通知面板设备绑定状态已变化：由配对/吊销命令在成功后调用 */
export function notifyDeviceBindingChanged(): void {
    bindingChanged.fire()
}
