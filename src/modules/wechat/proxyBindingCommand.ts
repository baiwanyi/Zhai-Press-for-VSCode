/**
 * 设备绑定与吊销的命令入口：配对码换设备凭据、查看设备列表、吊销指定设备。
 * 复用约定：会话与凭据存取全部交给 ProxySession（clientSecret / refreshToken 只进 SecretStorage），
 * 本模块只负责「问用户拿信息 → 调一次 → 反馈结果」，不持有任何令牌。
 * 关键约束：提交配对码之前**必须**先展示隐私说明（6.11），说明逐项列明处理哪三类信息、
 * 用途与保存位置；配对码只显示一次、不写日志、不进错误消息。
 */
import * as os from 'node:os'
import * as vscode from 'vscode'
import type { WechatDeviceSummary } from '@shared/types/wechat'
import type { ProxySession } from './proxySession'

/** 隐私说明：与 6.11 的三类信息逐项对应，绑定前必须展示 */
const PRIVACY_NOTICE = [
    '绑定设备后，插件会经中转平台访问你的公众号，并处理以下三类信息：',
    '1. 粉丝 openid——随请求体透传，不落库、不写日志；',
    '2. 来源 IP——哈希后仅用于安全防护，不保留明文；',
    '3. 设备名——由你填写，仅用于设备列表展示与吊销。',
    '',
    '公众号 AppSecret 只保存在云端，本机不再留存。安全防护所必需的来源 IP 处理',
    '依据最小必要原则，不单独征得同意。',
].join('\n')

/** 命令 ID */
export const BIND_DEVICE_COMMAND = 'zhai.wechat.bindDevice'
export const REVOKE_DEVICE_COMMAND = 'zhai.wechat.revokeDevice'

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
 * 绑定后的账号补同步：绑定前没有会话，账号同步必然失败，配对成功后补一次。
 * 关键约束：同步失败不影响绑定结果本身，只把结论补进提示里，由用户决定是否重试。
 */
async function describeAccountSync(onPaired?: () => Promise<AccountSyncSummary>): Promise<string> {
    if (onPaired === undefined) {
        return ''
    }
    try {
        const { synced, failed } = await onPaired()
        if (synced === 0 && failed === 0) {
            return ''
        }
        return failed === 0
            ? `已同步 ${String(synced)} 个账号。`
            : `已同步 ${String(synced)} 个账号，${String(failed)} 个失败，可在「账号管理」里点「重试同步」。`
    } catch (error) {
        return `账号同步失败：${errorMessage(error)}`
    }
}

/**
 * 绑定设备：展示隐私说明 → 输入配对码 → 输入设备名 → 换取设备凭据 → 补同步账号。
 * 关键约束：任一环节用户取消即整体中止，不留半成品凭据；
 * 补同步在绑定成功之后执行，同步结果只作提示，不改变「设备已绑定」的结论。
 */
async function bindDevice(session: ProxySession, onPaired?: () => Promise<AccountSyncSummary>): Promise<void> {
    const acknowledged = await vscode.window.showInformationMessage(
        PRIVACY_NOTICE,
        { modal: true },
        '我已了解，继续绑定',
    )
    if (acknowledged !== '我已了解，继续绑定') {
        return
    }

    const pairingCode = await vscode.window.showInputBox({
        title: '绑定设备（1/2）',
        prompt: '输入运维签发的 8 位配对码（10 分钟内有效，仅可使用一次）',
        placeHolder: '例如 A1B2C3D4',
        ignoreFocusOut: true,
        validateInput: (value): string | undefined =>
            /^[A-Za-z0-9]{8}$/.test(value.trim()) ? undefined : '配对码为 8 位字母或数字',
    })
    if (pairingCode === undefined) {
        return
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
        const hint =
            result.accountHints.length > 0
                ? `可用账号：${result.accountHints.join('、')}`
                : '云端尚未登记账号，请联系运维在 init-data 脚本里写入'
        const syncText = await describeAccountSync(onPaired)
        await vscode.window.showInformationMessage(
            `设备已绑定（${result.clientId}）。${hint}${syncText.length === 0 ? '' : `\n${syncText}`}`,
        )
    } catch (error) {
        await vscode.window.showErrorMessage(`绑定失败：${errorMessage(error)}`)
    }
}

/**
 * 吊销设备：列出本组设备 → 选择一台 → 二次确认后吊销。
 * 关键约束：吊销会同时使其全部会话失效，必须二次确认；不能吊销当前设备以外的误操作也由确认挡住。
 */
async function revokeDevice(session: ProxySession): Promise<void> {
    let devices: readonly WechatDeviceSummary[]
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
        await vscode.window.showInformationMessage(`已吊销设备 ${picked.clientId}`)
    } catch (error) {
        await vscode.window.showErrorMessage(`吊销失败：${errorMessage(error)}`)
    }
}

/**
 * 注册绑定相关命令。
 * @param getSession 取当前中转会话；未配置平台地址时返回 null，命令给出明确提示而不是静默失败
 * @param onPaired 绑定成功后的补同步回调：把已配置别名的账号重新同步一次
 */
export function registerWechatBindingCommands(
    context: vscode.ExtensionContext,
    getSession: () => ProxySession | null,
    onPaired?: () => Promise<AccountSyncSummary>,
): void {
    const requireSession = (): ProxySession | null => {
        const session = getSession()
        if (session === null) {
            void vscode.window.showWarningMessage(
                '尚未配置中转平台地址：请在设置里填写「宅写作：公众号中转 → 平台基址」后重试',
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
