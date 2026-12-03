/**
 * 中转会话单测：配对、登录、静默续期、吊销清凭据、包络解包与错误归一。
 * 复用约定：宿主能力用内存实现注入（SecretStorage / globalState / fetch / now），
 * 用例不依赖扩展宿主与真实网络，凭据向量与 proxySigner 测试保持同一组取值。
 * 关键约束：续期失败只在 AUTH_REVOKED 时清凭据；非 JSON 响应必须降级为网络错误，
 * 不能把解析异常透给上层。
 */
import { describe, expect, it } from 'vitest'
import { ProxyClientError, ProxySession, SECRET_KEYS, STATE_KEYS } from '@modules/cloudbase/deviceAuth/proxySession'

const BASE_URL = 'https://example.service.tcloudbase.com/cloudbase/device'
const CLIENT_ID = 'dev-a1b2c3'
const CLIENT_SECRET = 'f1e2d3c4b5a69788796a5b4c3d2e1f00112233445566778899aabbccddeeff00'
const FIXED_NOW = 1_764_374_400_000

/** 一次被记录下来的请求：用例断言签名头、鉴权头与请求体 */
interface RecordedCall {
    url: string
    headers: Record<string, string>
    body: string | undefined
}

/** 测试台：内存存储 + 预置响应队列 + 可推进时钟 */
interface Harness {
    session: ProxySession
    secrets: Map<string, string>
    states: Map<string, string>
    calls: RecordedCall[]
    advance: (ms: number) => void
    enqueue: (...responses: Response[]) => void
}

/** 云端成功包络：默认六字段齐备，用例只覆盖需要变化的键 */
function envelope(payload: Record<string, unknown> = {}, status = 200): Response {
    return new Response(
        JSON.stringify({
            ok: true,
            requestId: 'req-0001',
            action: null,
            data: null,
            error: null,
            meta: {},
            ...payload,
        }),
        { status, headers: { 'Content-Type': 'application/json' } },
    )
}

/** 云端下发的凭据包 */
function grantPayload(): Record<string, unknown> {
    return { sessionToken: 'session-token-1', refreshToken: 'refresh-token-1', sessionExpiresIn: 7200 }
}

/** 读取请求地址：三种入参形态都要取到真实 URL，不能靠 String 隐式转换 */
function readRequestUrl(input: RequestInfo | URL): string {
    if (typeof input === 'string') {
        return input
    }
    if (input instanceof URL) {
        return input.href
    }
    return input.url
}

/** 构造测试台 */
function createHarness(initialSecrets: Record<string, string> = {}, initialStates: Record<string, string> = {}): Harness {
    const secrets = new Map<string, string>(Object.entries(initialSecrets))
    const states = new Map<string, string>(Object.entries(initialStates))
    const calls: RecordedCall[] = []
    const queue: Response[] = []
    let now = FIXED_NOW
    const fetchImpl: typeof fetch = (input, init) => {
        const headers = new Headers(init?.headers)
        calls.push({
            url: readRequestUrl(input),
            headers: Object.fromEntries(headers.entries()),
            body: typeof init?.body === 'string' ? init.body : undefined,
        })
        const next = queue.shift()
        if (next === undefined) {
            throw new Error('用例未预置响应')
        }
        return Promise.resolve(next)
    }
    const session = new ProxySession({
        baseUrl: BASE_URL,
        readSecret: (key: string): Promise<string | undefined> => Promise.resolve(secrets.get(key)),
        writeSecret: (key: string, value: string): Promise<void> => {
            secrets.set(key, value)
            return Promise.resolve()
        },
        deleteSecret: (key: string): Promise<void> => {
            secrets.delete(key)
            return Promise.resolve()
        },
        readState: (key: string): string | undefined => states.get(key),
        writeState: (key: string, value: string): Promise<void> => {
            states.set(key, value)
            return Promise.resolve()
        },
        now: (): number => now,
        fetchImpl,
    })
    return {
        session,
        secrets,
        states,
        calls,
        advance: (ms: number): void => {
            now += ms
        },
        enqueue: (...responses: Response[]): void => {
            queue.push(...responses)
        },
    }
}

/** 断言抛出中转客户端错误并取回实例 */
async function expectProxyError(task: Promise<unknown>): Promise<ProxyClientError> {
    try {
        await task
    } catch (error) {
        if (error instanceof ProxyClientError) {
            return error
        }
        throw error
    }
    throw new Error('期望抛出 ProxyClientError')
}

describe('ProxySession 配对状态', () => {
    it('无设备凭据时未配对', async () => {
        const harness = createHarness()
        await expect(harness.session.isPaired()).resolves.toBe(false)
        expect(harness.session.currentClientId()).toBeNull()
        expect(harness.session.hasSession()).toBe(false)
    })

    it('有 clientId 与设备凭据时已配对', async () => {
        const harness = createHarness({ [SECRET_KEYS.clientSecret]: CLIENT_SECRET }, { [STATE_KEYS.clientId]: CLIENT_ID })
        await expect(harness.session.isPaired()).resolves.toBe(true)
        expect(harness.session.currentClientId()).toBe(CLIENT_ID)
    })
})

describe('ProxySession 配对', () => {
    it('配对成功只把设备凭据写进安全存储，clientId 写状态', async () => {
        const harness = createHarness()
        harness.enqueue(
            envelope({ data: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, accountHints: ['zhai-main', 42] } }),
        )
        const result = await harness.session.pair('a1b2c3d4', '我的台式机')
        expect(result).toEqual({ clientId: CLIENT_ID, accountHints: ['zhai-main'] })
        expect(harness.secrets.get(SECRET_KEYS.clientSecret)).toBe(CLIENT_SECRET)
        expect(harness.states.get(STATE_KEYS.clientId)).toBe(CLIENT_ID)
        expect(harness.calls[0]?.url).toBe(`${BASE_URL}/auth.pair`)
        expect(harness.calls[0]?.body).toBe(JSON.stringify({ pairingCode: 'a1b2c3d4', deviceName: '我的台式机' }))
    })

    it('配对响应缺凭据时给出中文错误且不落库', async () => {
        const harness = createHarness()
        harness.enqueue(envelope({ data: { clientId: CLIENT_ID } }))
        const error = await expectProxyError(harness.session.pair('a1b2c3d4', '设备'))
        expect(error.code).toBe('INTERNAL_ERROR')
        expect(error.message).toContain('配对响应缺少设备凭据')
        expect(harness.secrets.size).toBe(0)
    })
})

describe('ProxySession 登录与续期', () => {
    it('登录携带四个签名头且请求体为空串', async () => {
        const harness = createHarness({ [SECRET_KEYS.clientSecret]: CLIENT_SECRET }, { [STATE_KEYS.clientId]: CLIENT_ID })
        harness.enqueue(envelope({ data: grantPayload() }))
        await harness.session.login()
        const call = harness.calls[0]
        expect(call?.url).toBe(`${BASE_URL}/auth.session`)
        expect(call?.body).toBe('')
        expect(call?.headers['x-wx-client-id']).toBe(CLIENT_ID)
        expect(call?.headers['x-wx-timestamp']).toMatch(/^\d{10}$/)
        expect(call?.headers['x-wx-nonce']).toHaveLength(32)
        expect(call?.headers['x-wx-signature']).toHaveLength(64)
        expect(harness.secrets.get(SECRET_KEYS.refreshToken)).toBe('refresh-token-1')
        expect(harness.session.currentSessionToken()).toBe('session-token-1')
        expect(harness.session.hasSession()).toBe(true)
    })

    it('会话未临近过期时复用内存令牌，不再发请求', async () => {
        const harness = createHarness({ [SECRET_KEYS.clientSecret]: CLIENT_SECRET }, { [STATE_KEYS.clientId]: CLIENT_ID })
        harness.enqueue(envelope({ data: grantPayload() }))
        await expect(harness.session.ensureSession()).resolves.toBe('session-token-1')
        await expect(harness.session.ensureSession()).resolves.toBe('session-token-1')
        expect(harness.calls).toHaveLength(1)
    })

    it('剩余不足 300 秒时走续期接口', async () => {
        const harness = createHarness({ [SECRET_KEYS.clientSecret]: CLIENT_SECRET }, { [STATE_KEYS.clientId]: CLIENT_ID })
        harness.enqueue(envelope({ data: grantPayload() }), envelope({ data: { ...grantPayload(), sessionToken: 'session-token-2' } }))
        await harness.session.ensureSession()
        harness.advance(7000 * 1000)
        await expect(harness.session.ensureSession()).resolves.toBe('session-token-2')
        expect(harness.calls[1]?.url).toBe(`${BASE_URL}/auth.refresh`)
        expect(harness.calls[1]?.body).toBe(JSON.stringify({ refreshToken: 'refresh-token-1' }))
    })

    it('续期被判定为泄露时清除本地配对准据', async () => {
        const harness = createHarness(
            { [SECRET_KEYS.clientSecret]: CLIENT_SECRET, [SECRET_KEYS.refreshToken]: 'refresh-token-1' },
            { [STATE_KEYS.clientId]: CLIENT_ID },
        )
        harness.enqueue(
            envelope({
                ok: false,
                error: { code: 'AUTH_REVOKED', message: '刷新令牌已被使用，设备会话已吊销', retryable: false },
            }),
        )
        const error = await expectProxyError(harness.session.ensureSession())
        expect(error.code).toBe('AUTH_REVOKED')
        expect(harness.secrets.has(SECRET_KEYS.clientSecret)).toBe(false)
        expect(harness.secrets.has(SECRET_KEYS.refreshToken)).toBe(false)
    })
})

describe('ProxySession 响应归一', () => {
    it('非 JSON 响应降级为网络错误', async () => {
        const harness = createHarness({ [SECRET_KEYS.clientSecret]: CLIENT_SECRET }, { [STATE_KEYS.clientId]: CLIENT_ID })
        harness.enqueue(new Response('<html>502 Bad Gateway</html>', { status: 502 }))
        const error = await expectProxyError(harness.session.login())
        expect(error.code).toBe('NETWORK_ERROR')
        expect(error.message).toContain('无法解析')
        expect(error.isRetryable).toBe(true)
    })

    it('失败包络保留上游错误码、可重试标记与等待时间', async () => {
        const harness = createHarness({ [SECRET_KEYS.clientSecret]: CLIENT_SECRET }, { [STATE_KEYS.clientId]: CLIENT_ID })
        harness.enqueue(
            envelope({
                ok: false,
                error: {
                    code: 'RATE_LIMITED',
                    errcode: 45009,
                    message: '接口调用超过当日额度，请稍后再试',
                    retryable: true,
                    retryAfterSeconds: 60,
                },
            }),
        )
        const error = await expectProxyError(harness.session.login())
        expect(error.code).toBe('RATE_LIMITED')
        expect(error.errcode).toBe(45009)
        expect(error.isRetryable).toBe(true)
        expect(error.retryAfterSeconds).toBe(60)
    })
})

describe('ProxySession 设备', () => {
    it('吊销当前设备后清除本地凭据', async () => {
        const harness = createHarness(
            { [SECRET_KEYS.clientSecret]: CLIENT_SECRET, [SECRET_KEYS.refreshToken]: 'refresh-token-1' },
            { [STATE_KEYS.clientId]: CLIENT_ID },
        )
        harness.enqueue(envelope({ data: grantPayload() }), envelope({ data: {} }))
        await harness.session.revokeDevice(CLIENT_ID)
        expect(harness.calls[1]?.url).toBe(`${BASE_URL}/auth.devices/${CLIENT_ID}`)
        expect(harness.calls[1]?.headers['authorization']).toBe('Bearer session-token-1')
        expect(harness.secrets.has(SECRET_KEYS.clientSecret)).toBe(false)
        expect(harness.session.currentClientId()).toBe(CLIENT_ID)
    })

    it('设备列表归一：标记当前设备、补设备名占位、非 active 归为已停用', async () => {
        const harness = createHarness(
            { [SECRET_KEYS.clientSecret]: CLIENT_SECRET, [SECRET_KEYS.refreshToken]: 'refresh-token-1' },
            { [STATE_KEYS.clientId]: CLIENT_ID },
        )
        harness.enqueue(
            envelope({ data: grantPayload() }),
            envelope({
                data: {
                    devices: [
                        { clientId: CLIENT_ID, deviceName: '台式机', status: 'active', activeSessions: 2 },
                        { clientId: 'dev-other', deviceName: '  ', status: 'unknown' },
                    ],
                },
            }),
        )
        const devices = await harness.session.listDevices()
        expect(devices).toHaveLength(2)
        expect(devices[0]).toMatchObject({
            clientId: CLIENT_ID,
            deviceName: '台式机',
            status: 'active',
            activeSessions: 2,
            isCurrent: true,
            lastSeenAt: null,
        })
        expect(devices[1]).toMatchObject({
            clientId: 'dev-other',
            deviceName: '未命名设备',
            status: 'revoked',
            activeSessions: 0,
            isCurrent: false,
        })
    })

    it('设备列表按游标翻完所有页，时间戳归一为 ISO', async () => {
        const harness = createHarness(
            { [SECRET_KEYS.clientSecret]: CLIENT_SECRET, [SECRET_KEYS.refreshToken]: 'refresh-token-1' },
            { [STATE_KEYS.clientId]: CLIENT_ID },
        )
        harness.enqueue(
            envelope({ data: grantPayload() }),
            envelope({
                data: {
                    devices: [
                        { clientId: 'dev-a', deviceName: 'A', status: 'active', activeSessions: 1, lastSeenAt: 1764374400000 },
                    ],
                    cursor: 1,
                },
            }),
            envelope({
                data: {
                    devices: [
                        { clientId: 'dev-b', deviceName: 'B', status: 'active', activeSessions: 0, lastSeenAt: null },
                    ],
                    cursor: 2,
                },
            }),
            envelope({ data: { devices: [], cursor: null } }),
        )

        const devices = await harness.session.listDevices()

        // 两页都拿到，服务端返回的毫秒时间戳转成 ISO 字符串
        expect(devices.map((item) => item.clientId)).toEqual(['dev-a', 'dev-b'])
        expect(devices[0]?.lastSeenAt).toBe(new Date(1764374400000).toISOString())
        expect(devices[1]?.lastSeenAt).toBeNull()
        // 首页带 limit，后续页带上服务端给的游标
        expect(harness.calls[1]?.url).toContain('limit=100')
        expect(harness.calls[2]?.url).toContain('cursor=1')
        expect(harness.calls[3]?.url).toContain('cursor=2')
    })
})
