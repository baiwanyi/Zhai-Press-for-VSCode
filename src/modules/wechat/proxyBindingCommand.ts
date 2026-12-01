/**
 * 设备绑定与吊销的命令入口：配对码换设备凭据、查看设备列表、吊销指定设备。
 * 复用约定：会话与凭据存取全部交给 ProxySession（clientSecret / refreshToken 只进 SecretStorage），
 * 本模块只负责「问用户拿信息 → 调一次 → 反馈结果」，不持有任何令牌。
 * 关键约束：提交配对码之前**必须**先展示隐私说明（6.11），说明逐项列明处理哪三类信息、
 * 用途与保存位置；配对码只显示一次、不写日志、不进错误消息。
 */
import { spawn } from 'node:child_process'
import * as os from 'node:os'
import * as vscode from 'vscode'
import type { ProxySession } from '@modules/deviceAuth/proxySession'
import type { WechatDeviceSummary } from '@shared/types/wechatDevice'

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

/** 统一云函数与配对码签发动作：由 cloudbase-cli 登录态调用 Event 入口，不暴露 HTTP */
const CLOUDBASE_FUNCTION = 'cloudbase'
const PAIRING_CODE_ACTION = 'pairingCode.issue'
/** 插件设置中的云开发环境 ID：getConfiguration 的 section 与 key */
const CLOUDBASE_ENV_SECTION = 'zhai.cloudbase'
const CLOUDBASE_ENV_KEY = 'envId'

/** 命令 ID */
export const BIND_DEVICE_COMMAND = 'zhai.wechat.bindDevice'
export const CREATE_PAIRING_CODE_AND_BIND_COMMAND = 'zhai.wechat.createPairingCodeAndBind'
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

/** 判断是否为对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** CLI 子进程输出 */
interface CliResult {
    readonly stdout: string
    readonly stderr: string
    readonly code: number | null
}

/** 执行 cloudbase-cli 命令 */
function runCli(args: readonly string[], timeoutMs = 180_000): Promise<CliResult> {
    return new Promise<CliResult>((resolve, reject) => {
        const child = spawn('tcb', [...args], { shell: true })
        let stdout = ''
        let stderr = ''
        const timer = setTimeout(() => {
            child.kill()
            reject(new Error('CloudBase CLI 执行超时'))
        }, timeoutMs)

        child.stdout.on('data', (chunk: Buffer | string): void => {
            stdout += chunk.toString()
        })
        child.stderr.on('data', (chunk: Buffer | string): void => {
            stderr += chunk.toString()
        })
        child.on('error', (): void => {
            clearTimeout(timer)
            reject(new Error('无法启动 CloudBase CLI，请先安装 @cloudbase/cli'))
        })
        child.on('close', (code: number | null): void => {
            clearTimeout(timer)
            resolve({ stdout, stderr, code })
        })
    })
}

/** 解析 CLI JSON 输出 */
function parseCliJson(stdout: string): unknown {
    const trimmed = stdout.trim()
    const start = trimmed.search(/[[{]/u)
    if (start === -1) return null
    try {
        return JSON.parse(trimmed.slice(start)) as unknown
    } catch {
        return null
    }
}

/** 从 CLI 输出中递归查找签发结果 */
function findIssued(value: unknown): { code: string; expiresAt: number } | null {
    if (Array.isArray(value)) {
        for (const item of value) {
            const found = findIssued(item)
            if (found !== null) return found
        }
        return null
    }
    if (!isRecord(value)) return null
    const code = value['code']
    const expiresAt = value['expiresAt']
    if (typeof code === 'string' && /^[A-Za-z0-9]{8}$/u.test(code) && typeof expiresAt === 'number') {
        return { code, expiresAt }
    }
    for (const nested of Object.values(value)) {
        const found = findIssued(nested)
        if (found !== null) return found
    }
    return null
}

/** 检查 CLI 是否已登录；未登录时不在此处启动登录流程 */
async function isCloudbaseLoggedIn(): Promise<boolean> {
    try {
        const status = await runCli(['login', '--json'], 10_000)
        const payload = parseCliJson(status.stdout)
        return isRecord(payload) && isRecord(payload['data']) && payload['data']['authenticated'] === true
    } catch {
        return false
    }
}

/** 确认 CLI 登录态，未登录时用集成终端展示设备码登录 */
async function ensureCloudbaseLogin(): Promise<void> {
    if (await isCloudbaseLoggedIn()) return

    const terminal = vscode.window.createTerminal('CloudBase 登录')
    terminal.show()
    terminal.sendText('tcb login')
    const choice = await vscode.window.showInformationMessage(
        '请在终端中按提示完成腾讯云账号扫码/设备码登录，完成后点击继续。',
        { modal: true },
        '已完成登录',
        '取消',
    )
    if (choice !== '已完成登录') return
    if (!(await isCloudbaseLoggedIn())) {
        throw new Error('CloudBase CLI 登录未完成，请在终端执行 tcb login 后重试')
    }
}

/** 读取插件配置的环境 ID */
function readEnvId(): string {
    const envId = vscode.workspace.getConfiguration(CLOUDBASE_ENV_SECTION).get<string>(CLOUDBASE_ENV_KEY, '').trim()
    if (!/^[A-Za-z0-9_-]{1,64}$/u.test(envId)) {
        throw new Error('请先在插件设置中填写有效的云开发环境 ID')
    }
    return envId
}

/** 通过 cloudbase-cli 登录态调用 Event 函数签发一次性配对码 */
async function issuePairingCode(): Promise<{ code: string; expiresAt: number } | null> {
    await ensureCloudbaseLogin()
    const envId = readEnvId()
    const result = await runCli([
        '-e', envId, 'fn', 'invoke', CLOUDBASE_FUNCTION,
        '--params', JSON.stringify({ action: PAIRING_CODE_ACTION }),
        '--json',
    ], 60_000)
    const payload = parseCliJson(result.stdout)
    const issued = findIssued(payload)
    if (issued !== null) return issued

    if (isRecord(payload)) {
        const error = payload['error']
        if (isRecord(error) && typeof error['message'] === 'string') {
            const message = error['message']
            if (error['code'] === 'RESOURCE_NOT_FOUND' || message.includes('does not exist')) {
                throw new Error('当前环境未部署配对码签发函数，请先执行「启用 CloudBase」')
            }
            throw new Error(message)
        }
        if (payload['ok'] === false) throw new Error('云端签发服务返回异常')
    }
    const detail = result.stderr.trim()
    if (result.code !== 0 && detail.length > 0) {
        throw new Error('CloudBase CLI 调用签发函数失败，请确认账号有该环境权限')
    }
    throw new Error('云端签发服务返回数据异常')
}

/**
 * 插件内生成配对码并显示，用户确认后直接进入绑定流程。
 * 关键约束：配对码只显示一次并写入剪贴板，不写日志、不进错误消息。
 */
async function createPairingCodeAndBind(
    session: ProxySession,
    onPaired?: () => Promise<AccountSyncSummary>,
): Promise<void> {
    const acknowledged = await vscode.window.showInformationMessage(
        PRIVACY_NOTICE,
        { modal: true },
        '我已了解，继续生成配对码',
    )
    if (acknowledged !== '我已了解，继续生成配对码') {
        return
    }

    try {
        const issued = await issuePairingCode()
        if (issued === null) return
        await vscode.env.clipboard.writeText(issued.code)
        const expiresAt = new Date(issued.expiresAt).toLocaleTimeString('zh-CN', { hour12: false })
        const choice = await vscode.window.showInformationMessage(
            `已生成一次性配对码：${issued.code}\n已复制到剪贴板，有效期至 ${expiresAt}，且只能使用一次。`,
            { modal: true },
            '立即绑定',
            '稍后手动绑定',
        )
        if (choice !== '立即绑定') {
            return
        }
        await bindDevice(session, onPaired, { pairingCode: issued.code, skipPrivacy: true })
    } catch (error) {
        await vscode.window.showErrorMessage(`生成配对码失败：${errorMessage(error)}`)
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
        vscode.commands.registerCommand(CREATE_PAIRING_CODE_AND_BIND_COMMAND, async (): Promise<void> => {
            const session = requireSession()
            if (session === null) {
                return
            }
            await createPairingCodeAndBind(session, onPaired)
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
