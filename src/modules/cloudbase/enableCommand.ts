/**
 * CloudBase 环境启用：收集 envId、检查 CLI 登录态、创建环境级配置并部署云函数。
 * 复用约定：所有 CloudBase CLI 调用集中在本模块，进度由调用方注入的 step 呈现；
 * 命令注册与配对流程的自动补齐共用同一套 provisionCloudbase 流程。
 * 关键约束：envId 写入 VSCode 设置；API Key 与主密钥只写入本机 .env 供部署注入与配对码签发，
 * 不写日志、不回显、不进入 Webview。
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import * as vscode from 'vscode'
import type { ToastService } from '../common/toastService'
import { logger } from '../common/logger'

/** 命令 ID */
export const ENABLE_CLOUDBASE_COMMAND = 'zhai.cloudbase.enable'

/** 环境 ID 设置键 */
const ENV_ID_SECTION = 'zhai.cloudbase'
const ENV_ID_KEY = 'envId'
const ENV_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u

/** 等待用户完成终端登录的最长时间 */
const LOGIN_WAIT_MS = 5 * 60_000

/** CLI 子进程结果 */
interface CliResult {
    readonly stdout: string
    readonly stderr: string
    readonly code: number | null
}

/** 读取当前 envId */
function readEnvId(): string {
    return vscode.workspace.getConfiguration(ENV_ID_SECTION).get<string>(ENV_ID_KEY, '').trim()
}

/** 保存 envId 到用户设置 */
async function saveEnvId(envId: string): Promise<void> {
    await vscode.workspace.getConfiguration(ENV_ID_SECTION).update(ENV_ID_KEY, envId, vscode.ConfigurationTarget.Global)
}

/** 确保 envId 存在：为空时弹窗输入并保存 */
async function ensureEnvId(): Promise<string | null> {
    const current = readEnvId()
    if (current.length > 0) return current
    const input = await vscode.window.showInputBox({
        title: '启用 CloudBase',
        prompt: '请输入 CloudBase 环境 ID（envId）',
        placeHolder: '例如 your-env-1gabcdef1234',
        ignoreFocusOut: true,
        validateInput: (value): string | undefined => ENV_ID_PATTERN.test(value.trim()) ? undefined : '环境 ID 只能包含字母、数字、下划线和短横线',
    })
    if (input === undefined) return null
    const envId = input.trim()
    await saveEnvId(envId)
    return envId
}

/** 判断云端资源是否已存在：重复启用时视为幂等成功 */
function isAlreadyExists(text: string): boolean {
    return /already\s+exist|already\s+created|已存在|资源已存在|ALREADY_EXIST|RESOURCE_EXIST|DuplicateKey|DUPLICATE/u.test(text)
}

/** 执行子进程，输出按需写日志；创建密钥等敏感命令的输出不落日志 */
function runCommand(command: string, args: readonly string[], cwd: string, timeoutMs = 10 * 60_000, logOutput = true): Promise<CliResult> {
    return new Promise<CliResult>((resolve, reject) => {
        const child = spawn(command, [...args], { cwd, shell: process.platform === 'win32' })
        let stdout = ''
        let stderr = ''
        const timer = setTimeout(() => {
            child.kill()
            reject(new Error(`${command} 执行超时`))
        }, timeoutMs)

        child.stdout.on('data', (chunk: Buffer | string): void => {
            const text = chunk.toString()
            stdout += text
            if (logOutput) logger.info(text.trimEnd())
        })
        child.stderr.on('data', (chunk: Buffer | string): void => {
            const text = chunk.toString()
            stderr += text
            if (logOutput) logger.info(text.trimEnd())
        })
        child.on('error', (): void => {
            clearTimeout(timer)
            reject(new Error(`无法启动 ${command}`))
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

/** 递归查找字符串字段 */
function findString(value: unknown, predicate: (key: string, text: string) => boolean): string | null {
    if (Array.isArray(value)) {
        for (const item of value) {
            const found = findString(item, predicate)
            if (found !== null) return found
        }
        return null
    }
    if (typeof value === 'object' && value !== null) {
        for (const [key, item] of Object.entries(value)) {
            if (typeof item === 'string' && predicate(key, item)) return item
            const found = findString(item, predicate)
            if (found !== null) return found
        }
    }
    return null
}

/** 检查 CLI 登录态 */
async function isLoggedIn(cwd: string): Promise<boolean> {
    try {
        const result = await runCommand('tcb', ['login', '--json'], cwd, 20_000)
        const payload = parseCliJson(result.stdout)
        return typeof payload === 'object' && payload !== null && JSON.stringify(payload).includes('"authenticated":true')
    } catch {
        return false
    }
}

/** 确保 CLI 已登录 */
async function ensureLogin(cwd: string, notify: (message: string) => void): Promise<void> {
    if (await isLoggedIn(cwd)) return
    notify('CloudBase CLI 未登录，正在打开终端登录')
    const terminal = vscode.window.createTerminal('CloudBase 登录')
    terminal.show()
    terminal.sendText('tcb login')
    const deadline = Date.now() + LOGIN_WAIT_MS
    while (Date.now() < deadline) {
        const choice = await vscode.window.showInformationMessage(
            '请在终端完成腾讯云账号授权，完成后点击继续。',
            { modal: true },
            '已完成登录',
            '取消',
        )
        if (choice !== '已完成登录') return
        if (await isLoggedIn(cwd)) return
        notify('仍未检测到登录态，请确认终端授权已完成')
    }
    throw new Error('CloudBase CLI 登录超时')
}

/** 读取或写入 .env 键值 */
function readEnvFile(envPath: string): Map<string, string> {
    const values = new Map<string, string>()
    if (!existsSync(envPath)) return values
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/u)) {
        const matched = /^(?:export\s+)?([A-Z][A-Z0-9_]*)=(.*)$/u.exec(line.trim())
        const key = matched?.[1]
        const value = matched?.[2]
        if (key !== undefined && value !== undefined) values.set(key, value)
    }
    return values
}

/** 读取本机 .env 中的服务端 API Key：用作配对码 HTTP 签发的调用凭据 */
export function readPairingCredential(context: vscode.ExtensionContext): string | null {
    const envPath = path.join(context.extensionUri.fsPath, '.env')
    const value = readEnvFile(envPath).get('CLOUDBASE_APIKEY')
    if (value === undefined || value.trim().length === 0) return null
    return value.trim()
}

/** 写回 .env：只改指定键，不覆盖其它配置 */
function writeEnvFile(envPath: string, values: Map<string, string>): void {
    const lines = existsSync(envPath)
        ? readFileSync(envPath, 'utf8').split(/\r?\n/u)
        : ['# CloudBase deployment configuration']
    const keys = new Set(values.keys())
    const output: string[] = []
    const seen = new Set<string>()
    for (const line of lines) {
        const matched = /^(?:export\s+)?([A-Z][A-Z0-9_]*)=/u.exec(line.trim())
        const key = matched?.[1]
        if (key !== undefined && keys.has(key)) {
            if (!seen.has(key)) {
                output.push(`${key}=${values.get(key) ?? ''}`)
                seen.add(key)
            }
            continue
        }
        output.push(line)
    }
    for (const [key, value] of values) {
        if (!seen.has(key)) output.push(`${key}=${value}`)
    }
    writeFileSync(envPath, `${output.join('\n').replace(/\n{3,}/gu, '\n\n')}\n`, 'utf8')
}

/** 创建服务端 API Key 并写入 .env */
async function ensureApiKey(envId: string, cwd: string, values: Map<string, string>, notify: (message: string) => void): Promise<void> {
    const existing = values.get('CLOUDBASE_APIKEY')?.trim() ?? ''
    if (existing.length > 0) return
    notify('正在创建环境服务端 API Key')
    const keyName = `zhai-platform-server-${Date.now()}`
    const result = await runCommand('tcb', ['-e', envId, 'env', 'apikey', 'create', keyName, '--json'], cwd, undefined, false)
    if (result.code !== 0) {
        const output = `${result.stdout}\n${result.stderr}`
        if (isAlreadyExists(output)) throw new Error('服务端 API Key 已存在但无法读取完整值，请清理本机 .env 的 CLOUDBASE_APIKEY 后重试')
        throw new Error('创建服务端 API Key 失败，请确认账号有环境管理权限')
    }
    const payload = parseCliJson(result.stdout)
    const apiKey = findString(payload, (key, text): boolean =>
        key.toLowerCase().includes('apikey') || key.toLowerCase().includes('key') || text.startsWith('eyJ'),
    )
    if (apiKey === null) throw new Error('API Key 创建成功但无法读取结果')
    values.set('CLOUDBASE_APIKEY', apiKey)
}

/** 生成本地主密钥：只填充空值，不覆盖已有密钥 */
function ensureMasterKeys(values: Map<string, string>): void {
    if ((values.get('CLOUDBASE_MASTER_KEY')?.trim() ?? '').length === 0) {
        values.set('CLOUDBASE_MASTER_KEY', randomBytes(32).toString('base64'))
    }
    if ((values.get('CLOUDBASE_MASTER_KEY_NEXT')?.trim() ?? '').length === 0) {
        values.set('CLOUDBASE_MASTER_KEY_NEXT', randomBytes(32).toString('base64'))
    }
}

/** 调用云函数建齐集合并写入元数据：API Key 只经 HTTPS 请求体传递 */
async function initializeMeta(envId: string, credential: string): Promise<void> {
    let response: Response
    try {
        response = await fetch(`https://${envId}.service.tcloudbase.com/cloudbase`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'platform.init', credential }),
            signal: AbortSignal.timeout(60_000),
        })
    } catch {
        throw new Error('无法连接云开发服务器，平台初始化中止')
    }
    let payload: unknown
    try {
        payload = await response.json()
    } catch {
        throw new Error('平台初始化服务返回数据异常')
    }
    if (typeof payload !== 'object' || payload === null || !('ok' in payload) || payload.ok !== true) {
        let message = '平台初始化失败'
        if (typeof payload === 'object' && payload !== null && 'error' in payload) {
            const error = payload.error
            if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
                message = error.message
            }
        }
        throw new Error(message)
    }
}

/**
 * 执行环境配置、云函数部署与元数据初始化：命令与配对自动补齐共用。
 * 返回 false 表示用户在环境 ID 输入处取消；失败以异常抛出，由调用方决定呈现方式。
 */
export async function provisionCloudbase(
    context: vscode.ExtensionContext,
    step: (message: string) => void,
): Promise<boolean> {
    step('检查环境 ID')
    const envId = await ensureEnvId()
    if (envId === null) return false
    const extensionRoot = context.extensionUri.fsPath

    step('检查 CloudBase CLI')
    const version = await runCommand('tcb', ['--version'], extensionRoot, 20_000)
    if (version.code !== 0) throw new Error('未找到 CloudBase CLI，请先安装 @cloudbase/cli')

    await ensureLogin(extensionRoot, step)

    step('准备环境配置')
    const envPath = path.join(extensionRoot, '.env')
    const values = readEnvFile(envPath)
    values.set('CLOUDBASE_ENV_ID', envId)
    ensureMasterKeys(values)
    await ensureApiKey(envId, extensionRoot, values, step)
    writeEnvFile(envPath, values)

    step('构建并部署云函数')
    const deploy = await runCommand('pnpm', ['run', 'cloudbase:deploy'], extensionRoot, 15 * 60_000)
    if (deploy.code !== 0) throw new Error('云函数部署失败，详见输出面板')

    step('初始化云端集合')
    const credential = values.get('CLOUDBASE_APIKEY')
    if (credential === undefined || credential.trim().length === 0) {
        throw new Error('服务端 API Key 缺失，平台初始化中止')
    }
    await initializeMeta(envId, credential.trim())
    return true
}

/** 注册命令 */
export function registerEnableCloudbaseCommand(
    context: vscode.ExtensionContext,
    toastService: ToastService,
): void {
    context.subscriptions.push(
        vscode.commands.registerCommand(ENABLE_CLOUDBASE_COMMAND, async (): Promise<void> => {
            const notify = (message: string): void => {
                toastService.notifyOrShow('info', message)
            }
            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: '启用 CloudBase',
                cancellable: false,
            }, async (progress): Promise<void> => {
                const step = (message: string): void => {
                    progress.report({ message })
                    notify(message)
                }
                try {
                    const isProvisioned = await provisionCloudbase(context, step)
                    if (!isProvisioned) {
                        toastService.notifyOrShow('warning', '已取消启用 CloudBase')
                        return
                    }
                    toastService.notifyOrShow('info', 'CloudBase 已启用，云函数部署和初始化完成')
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error)
                    toastService.notifyOrShow('error', `启用 CloudBase 失败：${message}`)
                }
            })
        }),
    )
}
