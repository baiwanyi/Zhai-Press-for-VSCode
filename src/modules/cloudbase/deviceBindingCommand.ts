/**
 * 云开发设备绑定与吊销的命令入口：配对码换设备凭据、查看设备列表、吊销指定设备。
 * 复用约定：会话与凭据存取全部交给 ProxySession（clientSecret / refreshToken 只进 SecretStorage），
 * 配对码签发走统一网关 HTTP 根路径；本模块只负责「问用户拿信息 → 调一次 → 反馈结果」。
 * 关键约束：提交配对码之前**必须**先展示隐私说明（6.11）；配对码与服务端 API Key 只经 HTTPS 传输，
 * 不写日志、不进错误消息，也不回传 Webview。
 */
import * as os from 'node:os'
import * as vscode from 'vscode'
import type { ProxySession } from '@modules/cloudbase/deviceAuth/proxySession'
import type { DeviceSummary, PairingCodeIssued } from '@shared/types/cloudbaseDevice'
import { PRIVACY_NOTICE } from '@shared/types/cloudbaseDevice'
import { readPairingCredential } from './enableCommand'
import { notifyDeviceBindingChanged } from '../../activation/deviceAuthLayer'

/** 配对码签发路径与动作：挂在统一网关根路径，由 body 指定动作 */
const PAIRING_CODE_PATH = '/cloudbase'
const PAIRING_CODE_ACTION = 'pairingCode.issue'
/** 插件设置中的云开发环境 ID：getConfiguration 的 section 与 key */
const CLOUDBASE_ENV_SECTION = 'zhai.cloudbase'
const CLOUDBASE_ENV_KEY = 'envId'
/** 签发请求超时 */
const REQUEST_TIMEOUT_MS = 60_000

/** 命令 ID */
export const BIND_DEVICE_COMMAND = 'zhai.cloudbase.bindDevice'
export const REVOKE_DEVICE_COMMAND = 'zhai.cloudbase.revokeDevice'

/** 收窄异常信息：不透出堆栈 */
function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

/** 取默认设备名：主机名，取不到时用固定文案 */
function defaultDeviceName(): string {
    try {
        const hostname = os.hostname()
        return hostname.length > 0 ? hostname : 'VSCode 设备'
    } catch {
        return 'VSCode 设备'
    }
}

/** 绑定后补同步的回执：没有可同步账号时两项都为 0 */
export interface AccountSyncSummary {
    synced: number
    failed: number
}

/**
 * 绑定设备：展示隐私说明 → 输入配对码 → 输入设备名 → 换取设备凭据。
 * 关键约束：任一环节用户取消即整体中止，不留半成品凭据；
 * 账号补同步在绑定成功后后台触发，不阻塞命令返回与仪表盘刷新，结果由账号管理页呈现。
 */
async function bindDevice(
    session: ProxySession,
    onPaired?: () => Promise<AccountSyncSummary>,
    options?: { readonly pairingCode?: string; readonly skipPrivacy?: boolean },
): Promise<void> {
    if (options?.skipPrivacy !== true) {
        const acknowledged = await vscode.window.showInformationMessage(
            PRIVACY_NOTICE,
            { modal: true },
            '我已了解，继续绑定',
        )
        if (acknowledged !== '我已了解，继续绑定') {
            return
        }
    }

    let pairingCode = options?.pairingCode
    if (pairingCode === undefined) {
        const input = await vscode.window.showInputBox({
            title: '绑定设备（1/2）',
            prompt: '输入运维签发的 8 位配对码（10 分钟内有效，仅可使用一次）',
            placeHolder: '例如 A1B2C3D4',
            ignoreFocusOut: true,
            validateInput: (value): string | undefined =>
                /^[A-Za-z0-9]{8}$/.test(value.trim()) ? undefined : '配对码为 8 位字母或数字',
        })
        if (input === undefined) {
            return
        }
        pairingCode = input
    }

    const deviceName = await vscode.window.showInputBox({
        title: '绑定设备（2/2）',
        prompt: '为这台设备取一个名字，便于日后在设备列表里识别',
        value: defaultDeviceName(),
        ignoreFocusOut: true,
        validateInput: (value): string | undefined =>
            value.trim().length === 0 ? '设备名不能为空' : undefined,
    })
    if (deviceName === undefined) {
        return
    }

    try {
        const result = await session.pair(pairingCode.trim().toUpperCase(), deviceName.trim())
        notifyDeviceBindingChanged()
        const hint = result.accountHints.length > 0
            ? `可用账号：${result.accountHints.join('、')}`
            : '云端账号待运维登记后即可使用'
        // 账号补同步后台执行：不阻塞绑定命令与仪表盘刷新，结果落库后由账号管理页呈现
        if (onPaired !== undefined) {
            void onPaired().catch((): void => undefined)
        }
        // 非阻塞提示：绑定成功后命令立即返回，宿主侧面板随之刷新，不等待用户关闭通知
        void vscode.window.showInformationMessage(`设备已绑定（${result.clientId}）。${hint}`)
    } catch (error) {
        await vscode.window.showErrorMessage(`绑定失败：${errorMessage(error)}`)
    }
}

/** 判断是否为对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 收窄签发响应：只认成功包络里的 8 位配对码与到期时间 */
function readPairingPayload(raw: unknown): PairingCodeIssued {
    if (!isRecord(raw) || raw['ok'] !== true || !isRecord(raw['data'])) {
        const error = isRecord(raw) && isRecord(raw['error']) ? raw['error'] : null
        const message = error !== null && typeof error['message'] === 'string' ? error['message'] : '云端签发服务返回数据异常'
        throw new Error(message)
    }
    const code = raw['data']['code']
    const expiresAt = raw['data']['expiresAt']
    if (typeof code !== 'string' || !/^[A-Za-z0-9]{8}$/u.test(code) || typeof expiresAt !== 'number') {
        throw new Error('云端签发服务返回数据异常')
    }
    return { code, expiresAt }
}

/** 读取插件配置的环境 ID */
function readEnvId(): string {
    const envId = vscode.workspace.getConfiguration(CLOUDBASE_ENV_SECTION).get<string>(CLOUDBASE_ENV_KEY, '').trim()
    if (!/^[A-Za-z0-9_-]{1,64}$/u.test(envId)) {
        throw new Error('请先在插件设置中填写有效的云开发环境 ID')
    }
    return envId
}

/** 通过统一网关签发一次性配对码：服务端 API Key 只经 HTTPS 请求体传递 */
async function invokePairingCode(envId: string, credential: string): Promise<PairingCodeIssued> {
    let response: Response
    try {
        response = await fetch(`https://${envId}.service.tcloudbase.com${PAIRING_CODE_PATH}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: PAIRING_CODE_ACTION, credential }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        })
    } catch {
        throw new Error('无法连接云开发服务器，请检查网络后重试')
    }
    let payload: unknown
    try {
        payload = await response.json()
    } catch {
        throw new Error('云端签发服务返回数据异常')
    }
    return readPairingPayload(payload)
}

/** 通过统一网关签发一次性配对码；本机缺少服务端 API Key 时给出可执行提示 */
export async function issuePairingCode(context: vscode.ExtensionContext): Promise<PairingCodeIssued> {
    const envId = readEnvId()
    const credential = readPairingCredential(context)
    if (credential === null) {
        throw new Error('尚未配置服务端 API Key，请先执行「启用 CloudBase」')
    }
    return invokePairingCode(envId, credential)
}

/**
 * 吊销设备：列出本组设备 → 选择一台 → 二次确认后吊销。
 * 关键约束：吊销会同时使其全部会话失效，必须二次确认；不能吊销当前设备以外的误操作也由确认挡住。
 */
async function revokeDevice(session: ProxySession): Promise<void> {
    let devices: readonly DeviceSummary[]
    try {
        devices = await session.listDevices()
    } catch (error) {
        await vscode.window.showErrorMessage(`读取设备列表失败：${errorMessage(error)}`)
        return
    }
    if (devices.length === 0) {
        await vscode.window.showInformationMessage('当前设备组内没有可吊销的设备')
        return
    }

    const items = devices.map((device) => ({
        label: device.deviceName,
        description: `${device.clientId} · ${device.status === 'active' ? '启用中' : '已停用'} · ${String(device.activeSessions)} 个会话${device.isCurrent ? ' · 当前设备' : ''}`,
        clientId: device.clientId,
    }))
    const picked = await vscode.window.showQuickPick(items, {
        title: '吊销设备',
        placeHolder: '选择要吊销的设备（其全部会话将立即失效）',
        ignoreFocusOut: true,
    })
    if (picked === undefined) {
        return
    }

    const confirmed = await vscode.window.showWarningMessage(
        `确定吊销「${picked.label}」吗？该设备需要重新配对才能使用。`,
        { modal: true },
        '确定吊销',
    )
    if (confirmed !== '确定吊销') {
        return
    }

    try {
        await session.revokeDevice(picked.clientId)
        notifyDeviceBindingChanged()
        await vscode.window.showInformationMessage(`已吊销设备 ${picked.clientId}`)
    } catch (error) {
        await vscode.window.showErrorMessage(`吊销失败：${errorMessage(error)}`)
    }
}

/**
 * 注册云开发设备绑定相关命令。
 * @param getSession 取当前设备会话；未配置云开发环境时返回 null，命令给出明确提示而不是静默失败
 * @param onPaired 绑定成功后的补同步回调：把已配置别名的账号重新同步一次
 */
export function registerCloudbaseDeviceBindingCommands(
    context: vscode.ExtensionContext,
    getSession: () => ProxySession | null,
    onPaired?: () => Promise<AccountSyncSummary>,
): void {
    const requireSession = (): ProxySession | null => {
        const session = getSession()
        if (session === null) {
            void vscode.window.showWarningMessage(
                '尚未配置云开发环境：请在设置里填写「宅写作：云开发 → 环境 ID」后重试',
            )
            return null
        }
        return session
    }

    context.subscriptions.push(
        vscode.commands.registerCommand(BIND_DEVICE_COMMAND, async (): Promise<void> => {
            const session = requireSession()
            if (session === null) {
                return
            }
            await bindDevice(session, onPaired)
        }),
        vscode.commands.registerCommand(REVOKE_DEVICE_COMMAND, async (): Promise<void> => {
            const session = requireSession()
            if (session === null) {
                return
            }
            await revokeDevice(session)
        }),
    )
}
