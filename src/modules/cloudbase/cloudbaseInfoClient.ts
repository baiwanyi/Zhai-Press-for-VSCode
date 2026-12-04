/**
 * 云开发信息客户端：宿主通过 CLI 登录态读取实时用量。
 * 复用约定：先经设备会话取得 Bearer，再调用 cloudbase-info 云函数；管理 API 临时凭据由宿主现取现传。
 * 关键约束：不缓存令牌、不读取 .env、不把云端原始错误体回传 Webview；临时凭据只通过仅宿主可见的请求头传递。
 */
import { spawn } from 'node:child_process'
import * as vscode from 'vscode'
import { ProxyClientError } from '@modules/cloudbase/deviceAuth/proxySession'
import type { CloudbaseHealthPayload, CloudbaseInfoPayload, CloudbaseStatusPayload } from '@shared/types/cloudbase'
import { getDeviceAuthSession, notifyDeviceBindingChanged } from '../../activation/deviceAuthLayer'

/** 请求超时：与设备会话请求保持一致 */
const REQUEST_TIMEOUT_MS = 65_000
/** 连通性检查超时：health 端点无鉴权，快速判定即可 */
const HEALTH_TIMEOUT_MS = 10_000
/** CLI 临时凭据读取超时 */
const SECRETS_TIMEOUT_MS = 20_000
/** 设备凭据已失效的错误码：云端拒绝旧凭据，本机必须清除后重新配对 */
const INVALID_CREDENTIAL_CODES = new Set(['AUTH_INVALID', 'AUTH_REVOKED', 'CREDENTIAL_INVALID'])

/** CLI 子进程输出 */
interface CliResult {
    readonly stdout: string
    readonly stderr: string
}

/** 管理 API 临时凭据 */
interface TemporaryCredentials {
    readonly secretId: string
    readonly secretKey: string
    readonly token: string
}

/** 判断是否为对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 判断是否为云开发信息 DTO */
function isCloudbaseInfoPayload(value: unknown): value is CloudbaseInfoPayload {
    if (!isRecord(value) || typeof value['isLive'] !== 'boolean' || !isRecord(value['env']) || !isRecord(value['billing'])) {
        return false
    }
    if (!isRecord(value['credits']) || !Array.isArray(value['credits']['modules'])) return false
    return typeof value['fetchedAt'] === 'number'
}

/** 收窄云函数响应 */
function readPayload(value: unknown): CloudbaseInfoPayload {
    if (!isRecord(value) || value['ok'] !== true || !isRecord(value['data'])) {
        const error = isRecord(value) && isRecord(value['error']) ? value['error'] : null
        const message = error !== null && typeof error['message'] === 'string' ? error['message'] : '云开发信息读取失败'
        throw new Error(message)
    }
    if (!isCloudbaseInfoPayload(value['data'])) {
        throw new Error('云开发信息响应结构异常')
    }
    return value['data']
}

/** 执行 tcb 命令 */
function runCli(args: readonly string[], timeoutMs: number): Promise<CliResult> {
    return new Promise<CliResult>((resolve, reject) => {
        const child = spawn('tcb', [...args], { shell: process.platform === 'win32' })
        let stdout = ''
        let stderr = ''
        const timer = setTimeout(() => {
            child.kill()
            reject(new Error('CloudBase CLI 读取临时凭据超时'))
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
            if (code !== 0) {
                reject(new Error(stderr.trim().length > 0 ? 'CloudBase CLI 读取临时凭据失败' : 'CloudBase CLI 未登录'))
                return
            }
            resolve({ stdout, stderr })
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

/** 读取当前 envId */
function readEnvId(): string {
    const envId = vscode.workspace.getConfiguration('zhai.cloudbase').get<string>('envId', '').trim()
    if (envId.length === 0) throw new Error('尚未配置云开发环境 ID')
    return envId
}

/** 从 CLI 登录态读取管理 API 临时凭据 */
async function readTemporaryCredentials(): Promise<TemporaryCredentials> {
    const envId = readEnvId()
    const result = await runCli(['-e', envId, 'secrets', 'get', '--json'], SECRETS_TIMEOUT_MS)
    const payload = parseCliJson(result.stdout)
    if (!isRecord(payload) || !isRecord(payload['data'])) {
        throw new Error('CloudBase CLI 未返回临时凭据')
    }
    const data = payload['data']
    const secretId = data['secretId']
    const secretKey = data['secretKey']
    const token = data['token']
    if (typeof secretId !== 'string' || typeof secretKey !== 'string' || typeof token !== 'string' || secretId.length === 0 || secretKey.length === 0 || token.length === 0) {
        throw new Error('CloudBase CLI 临时凭据不完整')
    }
    return { secretId, secretKey, token }
}

/** 检查云开发服务器连通性：请求无需鉴权的 /health，结构不符或异常都视为不可达 */
export async function getCloudbaseHealth(): Promise<CloudbaseHealthPayload> {
    const session = getDeviceAuthSession()
    if (session === null) {
        return { isReachable: false }
    }
    try {
        const response = await fetch(`${session.platformOrigin()}/health`, {
            method: 'GET',
            signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
        })
        if (!response.ok) return { isReachable: false }
        const raw: unknown = await response.json()
        return {
            isReachable: isRecord(raw) && raw['ok'] === true,
        }
    } catch {
        return { isReachable: false }
    }
}

/** 读取云开发接入状态 */
export async function getCloudbaseStatus(): Promise<CloudbaseStatusPayload> {
    const session = getDeviceAuthSession()
    if (session === null) {
        return { envConfigured: false, paired: false }
    }
    return { envConfigured: true, paired: await session.isPaired() }
}

/** 判断是否为设备凭据失效：云端已拒绝本机 clientId，重试无意义 */
function isInvalidCredential(cause: unknown): boolean {
    return cause instanceof ProxyClientError && INVALID_CREDENTIAL_CODES.has(cause.code)
}

/** 读取云开发信息：force 为 true 时绕过云端 15 分钟缓存，强制实时查询 */
export async function getCloudbaseInfo(force = false): Promise<CloudbaseInfoPayload> {
    const session = getDeviceAuthSession()
    if (session === null) {
        throw new Error('尚未配置云开发环境，请先在设置中填写环境 ID')
    }
    let token: string
    try {
        token = await session.ensureSession()
    } catch (cause) {
        if (isInvalidCredential(cause)) {
            await session.clearCredentials()
            notifyDeviceBindingChanged()
        }
        throw cause
    }
    const temporary = await readTemporaryCredentials()
    // 凭据只走请求头：不进 URL，避免临时密钥随访问日志或代理留存；query 仅承载 force
    const query = new URLSearchParams(force ? { force: '1' } : {})
    const url = `${session.platformOrigin()}/cloudbase/info?${query.toString()}`
    const response = await fetch(url, {
        method: 'GET',
        headers: {
            Authorization: `Bearer ${token}`,
            'x-cloudbase-tc-secret-id': temporary.secretId,
            'x-cloudbase-tc-secret-key': temporary.secretKey,
            'x-cloudbase-tc-token': temporary.token,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    let raw: unknown
    try {
        raw = await response.json()
    } catch {
        throw new Error('云开发信息读取失败')
    }
    return readPayload(raw)
}
