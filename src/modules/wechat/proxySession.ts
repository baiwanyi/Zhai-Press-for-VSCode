/**
 * 中转平台会话管理：设备配对、会话建立、静默续期、登出与设备吊销。
 * 复用约定：本模块通过依赖注入拿宿主能力（SecretStorage / globalState / fetch），不直接 import vscode，
 * 因此可脱离扩展宿主单测；签名一律交给 proxySigner，令牌落盘位置按三层凭据约定分配。
 * 关键约束：`clientSecret` 与 `refreshToken` 只进 SecretStorage（OS 密钥链），`sessionToken` 只留内存；
 * 续期请求**不得自动重试**——重试会复用旧 refreshToken，触发云端重用检测并吊销该设备全部会话。
 */
import type { WechatDeviceSummary } from '@shared/types/wechat'
import { signProxyRequest, toSignatureHeaders } from './proxySigner'

/** 请求超时：云函数超时 60 秒 + 5 秒余量，短于它会出现「客户端已放弃、云端仍在执行」 */
const REQUEST_TIMEOUT_MS = 65_000

/** 会话提前续期窗口（秒） */
const REFRESH_AHEAD_SECONDS = 300

/** SecretStorage 的键名 */
export const SECRET_KEYS = {
    clientSecret: 'zhai.wechat.proxy.clientSecret',
    refreshToken: 'zhai.wechat.proxy.refreshToken',
} as const

/** globalState 的键名：clientId 与 deviceId 都不是秘密 */
export const STATE_KEYS = {
    clientId: 'zhai.wechat.proxy.clientId',
    deviceId: 'zhai.wechat.proxy.deviceId',
} as const

/** 会话依赖的宿主能力 */
export interface ProxySessionDeps {
    /** 平台基址，如 https://<env>.service.tcloudbase.com/wechat */
    readonly baseUrl: string
    readonly readSecret: (key: string) => Promise<string | undefined>
    readonly writeSecret: (key: string, value: string) => Promise<void>
    readonly deleteSecret: (key: string) => Promise<void>
    readonly readState: (key: string) => string | undefined
    readonly writeState: (key: string, value: string) => Promise<void>
    /** 当前时间（毫秒），便于单测注入 */
    readonly now?: () => number
    /** fetch 实现，便于单测注入 */
    readonly fetchImpl?: typeof fetch
}

/** 云端统一包络：与 5.1.4 的六字段契约一致 */
export interface ProxyEnvelope {
    readonly ok: boolean
    readonly requestId: string
    readonly action: string | null
    readonly data: Record<string, unknown> | null
    readonly error: ProxyErrorBody | null
    readonly meta: Record<string, unknown>
}

/** 包络里的 error 子结构 */
interface ProxyErrorBody {
    readonly code: string
    readonly errcode: number | null
    readonly message: string
    readonly retryable: boolean
    readonly retryAfterSeconds?: number
}

/**
 * 客户端侧错误：保留云端错误码与是否可重试，供上层决定提示与退避。
 * `errcode` 是上游业务码（如 46003「菜单未配置」），上层仍需要它做分支判断；
 * 网络层失败时为 null，与上游错误码区分开。
 */
export class ProxyClientError extends Error {
    public readonly code: string
    public readonly status: number
    public readonly isRetryable: boolean
    public readonly retryAfterSeconds: number | undefined
    public readonly errcode: number | null

    public constructor(
        code: string,
        message: string,
        status: number,
        isRetryable: boolean,
        retryAfterSeconds?: number,
        errcode: number | null = null,
    ) {
        super(message)
        this.name = 'ProxyClientError'
        this.code = code
        this.status = status
        this.isRetryable = isRetryable
        this.retryAfterSeconds = retryAfterSeconds
        this.errcode = errcode
    }
}

/** 配对结果 */
export interface PairResult {
    readonly clientId: string
    readonly accountHints: readonly string[]
}

/** 会话凭据：sessionToken 只在内存，refreshToken 落 SecretStorage */
interface SessionState {
    sessionToken: string
    sessionExpiresAt: number
}

/** 请求入参：只用得到三样，避免 RequestInit 的 headers 联合类型带来的类型断言 */
interface ProxyRequestInit {
    readonly method: 'GET' | 'POST' | 'DELETE'
    readonly headers?: Record<string, string>
    readonly body?: string
}

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 收窄云端设备记录：只认 active 一种可用状态，其它值一律按已停用展示。
 * 关键约束：设备名缺失时给中文占位，不把空串透到界面；isCurrent 由本地 clientId 比对得出，
 * 云端不感知「哪一台是当前设备」。
 */
function readDeviceSummary(item: Record<string, unknown>, currentClientId: string | null): WechatDeviceSummary {
    const clientId = typeof item['clientId'] === 'string' ? item['clientId'] : ''
    const deviceName = typeof item['deviceName'] === 'string' ? item['deviceName'].trim() : ''
    return {
        clientId,
        deviceName: deviceName.length > 0 ? deviceName : '未命名设备',
        status: item['status'] === 'active' ? 'active' : 'revoked',
        activeSessions: typeof item['activeSessions'] === 'number' ? item['activeSessions'] : 0,
        createdAt: typeof item['createdAt'] === 'string' ? item['createdAt'] : null,
        lastSeenAt: typeof item['lastSeenAt'] === 'string' ? item['lastSeenAt'] : null,
        isCurrent: clientId.length > 0 && clientId === currentClientId,
    }
}

/** 从响应里收窄包络：结构不符返回 null，调用方按「非 JSON 响应」降级 */
function parseEnvelope(raw: unknown): ProxyEnvelope | null {
    if (!isRecord(raw)) {
        return null
    }
    const ok = raw['ok']
    const requestId = raw['requestId']
    if (typeof ok !== 'boolean' || typeof requestId !== 'string') {
        return null
    }
    const error = raw['error']
    const data = raw['data']
    const meta = raw['meta']
    return {
        ok,
        requestId,
        action: typeof raw['action'] === 'string' ? raw['action'] : null,
        data: isRecord(data) ? data : null,
        error: isRecord(error)
            ? {
                  code: typeof error['code'] === 'string' ? error['code'] : 'INTERNAL_ERROR',
                  errcode: typeof error['errcode'] === 'number' ? error['errcode'] : null,
                  message: typeof error['message'] === 'string' ? error['message'] : '请求失败，请稍后重试',
                  retryable: error['retryable'] === true,
                  ...(typeof error['retryAfterSeconds'] === 'number'
                      ? { retryAfterSeconds: error['retryAfterSeconds'] }
                      : {}),
              }
            : null,
        meta: isRecord(meta) ? meta : {},
    }
}

/** 中转会话管理器 */
export class ProxySession {
    private readonly deps: ProxySessionDeps

    private session: SessionState | null = null

    private refreshInFlight: Promise<string> | null = null

    public constructor(deps: ProxySessionDeps) {
        this.deps = deps
    }

    /** 是否已配对（本地存在 clientId 与 clientSecret） */
    public async isPaired(): Promise<boolean> {
        const clientId = this.deps.readState(STATE_KEYS.clientId)
        const clientSecret = await this.deps.readSecret(SECRET_KEYS.clientSecret)
        return clientId !== undefined && clientSecret !== undefined
    }

    /**
     * 配对：用一次性配对码换设备凭据。
     * clientSecret 只写 SecretStorage，clientId 与 deviceId 写 globalState。
     */
    public async pair(pairingCode: string, deviceName: string): Promise<PairResult> {
        const response = await this.request('/v1/auth/pair', {
            method: 'POST',
            body: JSON.stringify({ pairingCode, deviceName }),
        })
        const data = response.data ?? {}
        const clientId = data['clientId']
        const clientSecret = data['clientSecret']
        if (typeof clientId !== 'string' || typeof clientSecret !== 'string') {
            throw new ProxyClientError('INTERNAL_ERROR', '配对响应缺少设备凭据', 500, false)
        }
        await this.deps.writeSecret(SECRET_KEYS.clientSecret, clientSecret)
        await this.deps.writeState(STATE_KEYS.clientId, clientId)
        const rawHints = data['accountHints']
        const accountHints = Array.isArray(rawHints) ? rawHints.filter((item): item is string => typeof item === 'string') : []
        this.session = null
        return { clientId, accountHints }
    }

    /**
     * 建立会话：用 clientSecret 签名换取 sessionToken 与 refreshToken。
     * refreshToken 落 SecretStorage，sessionToken 只留内存。
     */
    public async login(): Promise<void> {
        const clientId = this.requireClientId()
        const clientSecret = await this.requireClientSecret()
        const rawBody = ''
        const signatureHeaders = this.buildSignatureHeaders(clientId, clientSecret, rawBody)
        const response = await this.request('/v1/auth/session', {
            method: 'POST',
            headers: signatureHeaders,
            body: rawBody,
        })
        await this.applyGrant(response.data ?? {})
    }

    /**
     * 确保有可用会话：内存会话剩余不足 300 秒时静默续期。
     * 续期失败不清除配对准据（除非被判定为泄露），用户全程无感。
     */
    public async ensureSession(): Promise<string> {
        if (this.session !== null && this.session.sessionExpiresAt - this.now() > REFRESH_AHEAD_SECONDS * 1000) {
            return this.session.sessionToken
        }
        if (this.refreshInFlight !== null) {
            return this.refreshInFlight
        }
        const task = this.refreshOrLogin()
        this.refreshInFlight = task
        try {
            return await task
        } finally {
            this.refreshInFlight = null
        }
    }

    /** 有 refreshToken 就续期，否则重新登录 */
    private async refreshOrLogin(): Promise<string> {
        const refreshToken = await this.deps.readSecret(SECRET_KEYS.refreshToken)
        if (refreshToken === undefined) {
            await this.login()
            return this.requireSessionToken()
        }
        const clientId = this.requireClientId()
        const clientSecret = await this.requireClientSecret()
        const rawBody = JSON.stringify({ refreshToken })
        const signatureHeaders = this.buildSignatureHeaders(clientId, clientSecret, rawBody)
        try {
            const response = await this.request('/v1/auth/refresh', {
                method: 'POST',
                headers: signatureHeaders,
                body: rawBody,
            })
            await this.applyGrant(response.data ?? {})
            return this.requireSessionToken()
        } catch (error) {
            if (error instanceof ProxyClientError && error.code === 'AUTH_REVOKED') {
                // 刷新令牌被重复使用：云端已吊销该设备全部会话，本地凭据必须一并清除
                await this.clearCredentials()
            }
            throw error
        }
    }

    /** 登出：只吊销当前会话，不影响同设备其它窗口与其它设备 */
    public async logout(): Promise<void> {
        if (this.session === null) {
            return
        }
        const token = this.session.sessionToken
        this.session = null
        await this.request('/v1/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
    }

    /** 吊销指定设备：其全部会话立即失效，用于设备丢失或电脑转手 */
    public async revokeDevice(clientId: string): Promise<void> {
        const token = await this.ensureSession()
        await this.request(`/v1/auth/devices/${encodeURIComponent(clientId)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
        })
        if (this.deps.readState(STATE_KEYS.clientId) === clientId) {
            await this.clearCredentials()
        }
    }

    /** 列出本组设备：字段在云端回写，这里统一归一成设备摘要，界面不再各自收窄 */
    public async listDevices(): Promise<readonly WechatDeviceSummary[]> {
        const token = await this.ensureSession()
        const response = await this.request('/v1/auth/devices', {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
        })
        const currentClientId = this.currentClientId()
        const devices = response.data?.['devices']
        if (!Array.isArray(devices)) {
            return []
        }
        return devices
            .filter((item): item is Record<string, unknown> => isRecord(item))
            .map((item) => readDeviceSummary(item, currentClientId))
    }

    /** 清除本地配对准据：设备被停用、凭据失效或用户主动解绑时调用 */
    public async clearCredentials(): Promise<void> {
        this.session = null
        await this.deps.deleteSecret(SECRET_KEYS.clientSecret)
        await this.deps.deleteSecret(SECRET_KEYS.refreshToken)
    }

    /** 当前会话令牌：未建立会返回 null，供上层判断是否已登录 */
    public currentSessionToken(): string | null {
        return this.session?.sessionToken ?? null
    }

    /** 当前设备标识：未绑定时返回 null，设备列表用它标出「当前设备」 */
    public currentClientId(): string | null {
        return this.deps.readState(STATE_KEYS.clientId) ?? null
    }

    /** 运行时是否已建立会话：仅表示内存中有令牌，不代表令牌仍然有效 */
    public hasSession(): boolean {
        return this.session !== null
    }

    /** 写回云端下发的凭据包 */
    private async applyGrant(response: Record<string, unknown>): Promise<void> {
        const sessionToken = response['sessionToken']
        const refreshToken = response['refreshToken']
        const sessionExpiresIn = response['sessionExpiresIn']
        if (typeof sessionToken !== 'string' || typeof refreshToken !== 'string') {
            throw new ProxyClientError('INTERNAL_ERROR', '会话响应缺少令牌', 500, false)
        }
        const ttlSeconds = typeof sessionExpiresIn === 'number' ? sessionExpiresIn : 7200
        this.session = { sessionToken, sessionExpiresAt: this.now() + ttlSeconds * 1000 }
        await this.deps.writeSecret(SECRET_KEYS.refreshToken, refreshToken)
    }

    /** 构造签名头：rawBody 必须与实际发送的字节串一致 */
    private buildSignatureHeaders(
        clientId: string,
        clientSecret: string,
        rawBody: string,
    ): Record<string, string> {
        return toSignatureHeaders(signProxyRequest(clientId, clientSecret, rawBody))
    }

    /** 取 clientId，缺失即要求重新配对 */
    private requireClientId(): string {
        const clientId = this.deps.readState(STATE_KEYS.clientId)
        if (clientId === undefined) {
            throw new ProxyClientError('AUTH_INVALID', '本机尚未绑定设备，请先用配对码绑定', 401, false)
        }
        return clientId
    }

    /** 取 clientSecret，缺失即要求重新配对 */
    private async requireClientSecret(): Promise<string> {
        const clientSecret = await this.deps.readSecret(SECRET_KEYS.clientSecret)
        if (clientSecret === undefined) {
            throw new ProxyClientError('AUTH_INVALID', '本机缺少设备凭据，请重新绑定设备', 401, false)
        }
        return clientSecret
    }

    /** 取内存会话令牌 */
    private requireSessionToken(): string {
        if (this.session === null) {
            throw new ProxyClientError('AUTH_INVALID', '会话尚未建立，请重新登录', 401, false)
        }
        return this.session.sessionToken
    }

    /** 当前时间 */
    private now(): number {
        return this.deps.now === undefined ? Date.now() : this.deps.now()
    }

    /** 平台基址：供上层拼其它端点（如业务入口 `/v1/invoke`） */
    public baseUrl(): string {
        return this.deps.baseUrl
    }

    /**
     * 发一次请求并返回已校验的包络。
     * 非 JSON 响应（网关 HTML 错误页、空 body、执行被强制中断）统一降级为网络错误提示——
     * 这是应用层唯一无法统一的分支，必须显式处理，不能因解析失败而崩溃。
     * 供 proxyInvoke 复用的理由：超时、注入的 fetch 实现与包络校验只应有一份。
     */
    public async request(path: string, init: ProxyRequestInit): Promise<ProxyEnvelope> {
        const fetchImpl = this.deps.fetchImpl ?? fetch
        const url = `${this.deps.baseUrl.replace(/\/$/, '')}${path}`
        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            ...init.headers,
        }
        let response: Response
        try {
            response = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
        } catch (error) {
            if (error instanceof Error) {
                throw new ProxyClientError('NETWORK_ERROR', '无法连接中转平台，请检查网络后重试', 0, true)
            }
            throw error
        }
        let payload: unknown
        try {
            payload = await response.json()
        } catch (error) {
            if (error instanceof Error) {
                throw new ProxyClientError(
                    'NETWORK_ERROR',
                    '中转平台返回了无法解析的响应，请稍后重试',
                    response.status,
                    response.status >= 500,
                )
            }
            throw error
        }
        const envelope = parseEnvelope(payload)
        if (envelope === null) {
            throw new ProxyClientError('NETWORK_ERROR', '中转平台响应结构异常，请稍后重试', response.status, false)
        }
        if (!envelope.ok) {
            const body = envelope.error
            throw new ProxyClientError(
                body?.code ?? 'INTERNAL_ERROR',
                body?.message ?? '请求失败，请稍后重试',
                response.status,
                body?.retryable ?? false,
                body?.retryAfterSeconds,
                body?.errcode ?? null,
            )
        }
        return envelope
    }
}
