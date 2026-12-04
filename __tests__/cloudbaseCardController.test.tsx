// @vitest-environment jsdom
/**
 * 云开发卡片控制器用例：覆盖状态拉取顺序、失败重试、静默刷新、冷却、广播重读与卸载隔离。
 * 复用约定：bridge 的 request / onState 由替身接管，按协议方法名分发回包；订阅者由用例集中持有并主动广播。
 * 关键约束：未配对不得拉用量；静默失败必须保留旧数据；卸载后与异通道广播都不得触发状态回写。
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CloudbaseInfoPayload } from '@shared/types/cloudbase'
import type { StateMessage } from '@shared/types/messages'
import { useCloudbaseCardController } from '@webview/dashboard/cloudbase/hooks/useCloudbaseCardController'

const { requestMock, listeners } = vi.hoisted(() => ({
    requestMock: vi.fn(),
    listeners: new Set<(message: StateMessage) => void>(),
}))

vi.mock('@shared/utils/bridge', () => ({
    request: requestMock,
    onState: (listener: (message: StateMessage) => void): (() => void) => {
        listeners.add(listener)
        return (): void => {
            listeners.delete(listener)
        }
    },
}))

const INFO: CloudbaseInfoPayload = {
    env: {
        alias: 'baiwanyi',
        maskedEnvId: 'baiwanyi-********',
        status: 'NORMAL',
        region: 'ap-shanghai',
        packageId: 'baas_personal',
        packageName: '个人版',
    },
    billing: { packageFee: 0, expireTime: '', isAutoRenew: false },
    credits: {
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
        quota: 100,
        packageUsed: 12,
        packageResourceUsed: 12,
        overage: 0,
        historyUsed: 0,
        remaining: 88,
        isOverQuota: false,
        modules: [],
    },
    isLive: true,
    fetchedAt: 1_700_000_000_000,
}

type Responder = () => Promise<unknown>

/** 按协议方法名安装回包工厂，便于控制重试与飞行中的请求 */
function setResponders(responders: {
    readonly status?: Responder
    readonly health?: Responder
    readonly info?: Responder
}): void {
    requestMock.mockImplementation((method: string) => {
        if (method === 'cloudbase/status' && responders.status !== undefined) return responders.status()
        if (method === 'cloudbase/health' && responders.health !== undefined) return responders.health()
        if (method === 'cloudbase/info' && responders.info !== undefined) return responders.info()
        return Promise.reject(new Error(`未预期的协议方法：${method}`))
    })
}

function pairResponders(info: Responder = () => Promise.resolve(INFO)): void {
    setResponders({
        status: () => Promise.resolve({ envConfigured: true, paired: true }),
        health: () => Promise.resolve({ isReachable: true }),
        info,
    })
}

function broadcast(channel: StateMessage['channel']): void {
    const message: StateMessage = { type: 'state', channel, payload: { kind: 'binding-changed' } }
    for (const listener of listeners) {
        listener(message)
    }
}

beforeEach(() => {
    requestMock.mockReset()
    listeners.clear()
    cleanup()
})

describe('useCloudbaseCardController', () => {
    it('挂载后先查状态与连通性，未配对时不拉用量', async () => {
        setResponders({
            status: () => Promise.resolve({ envConfigured: true, paired: false }),
            health: () => Promise.resolve({ isReachable: true }),
        })
        const { result } = renderHook(() => useCloudbaseCardController())
        await waitFor(() => {
            expect(result.current.state.paired).toBe(false)
        })
        expect(requestMock).toHaveBeenCalledWith('cloudbase/status')
        expect(requestMock).toHaveBeenCalledWith('cloudbase/health')
        expect(requestMock).not.toHaveBeenCalledWith('cloudbase/info', undefined, expect.any(Number))
    })

    it('已配对时拉取用量并落到就绪态', async () => {
        pairResponders()
        const { result } = renderHook(() => useCloudbaseCardController())
        await waitFor(() => {
            expect(result.current.state.data?.env.alias).toBe('baiwanyi')
        })
        expect(result.current.state.status).toBe('ready')
        expect(result.current.state.isReachable).toBe(true)
    })

    it('降级用量（isLive=false）仍落到就绪态，由视图层展示降级提示', async () => {
        pairResponders(() => Promise.resolve({ ...INFO, isLive: false }))
        const { result } = renderHook(() => useCloudbaseCardController())
        await waitFor(() => {
            expect(result.current.state.data?.isLive).toBe(false)
        })
        expect(result.current.state.status).toBe('ready')
    })

    it('用量首次失败时自动重试一次', async () => {
        let infoCalls = 0
        pairResponders(() => {
            infoCalls += 1
            return infoCalls === 1 ? Promise.reject(new Error('临时故障')) : Promise.resolve(INFO)
        })
        const { result } = renderHook(() => useCloudbaseCardController())
        await waitFor(() => {
            expect(result.current.state.data).not.toBeNull()
        })
        expect(infoCalls).toBe(2)
    })

    it('静默刷新失败保留旧数据并恢复就绪态', async () => {
        pairResponders()
        const { result } = renderHook(() => useCloudbaseCardController())
        await waitFor(() => {
            expect(result.current.state.data).not.toBeNull()
        })
        setResponders({
            status: () => Promise.resolve({ envConfigured: true, paired: true }),
            health: () => Promise.resolve({ isReachable: true }),
            info: () => Promise.reject(new Error(' Silent 故障')),
        })
        await act(async () => {
            await result.current.load({ retry: false, silent: true })
        })
        expect(result.current.state.data).not.toBeNull()
        expect(result.current.state.status).toBe('ready')
    })

    it('手动刷新 30 秒冷却内不重复请求', async () => {
        pairResponders()
        const { result } = renderHook(() => useCloudbaseCardController())
        await waitFor(() => {
            expect(result.current.state.paired).toBe(true)
        })
        act(() => result.current.handleRefresh())
        const callsAfterFirst = requestMock.mock.calls.filter((call) => call[0] === 'cloudbase/info').length
        act(() => result.current.handleRefresh())
        const callsAfterSecond = requestMock.mock.calls.filter((call) => call[0] === 'cloudbase/info').length
        expect(callsAfterFirst).toBeGreaterThan(0)
        expect(callsAfterSecond).toBe(callsAfterFirst)
    })

    it('重试先重读配对状态：凭据已在宿主侧清除时切到未配对，不再拉用量', async () => {
        let isPaired = true
        setResponders({
            status: () => Promise.resolve({ envConfigured: true, paired: isPaired }),
            health: () => Promise.resolve({ isReachable: true }),
            info: () => Promise.resolve(INFO),
        })
        const { result } = renderHook(() => useCloudbaseCardController())
        await waitFor(() => {
            expect(result.current.state.paired).toBe(true)
        })
        isPaired = false
        const infoCallsBefore = requestMock.mock.calls.filter((call) => call[0] === 'cloudbase/info').length

        await act(async () => {
            result.current.handleRefresh()
            await Promise.resolve()
        })

        await waitFor(() => {
            expect(result.current.state.paired).toBe(false)
        })
        expect(requestMock.mock.calls.filter((call) => call[0] === 'cloudbase/info').length).toBe(infoCallsBefore)
    })

    it('cloudbase 通道广播触发重读，其它通道不触发', async () => {
        pairResponders()
        renderHook(() => useCloudbaseCardController())
        await waitFor(() => {
            expect(listeners.size).toBe(1)
        })
        const callsBefore = requestMock.mock.calls.filter((call) => call[0] === 'cloudbase/status').length
        act(() => broadcast('press'))
        expect(requestMock.mock.calls.filter((call) => call[0] === 'cloudbase/status').length).toBe(callsBefore)
        await act(async () => {
            broadcast('cloudbase')
            await Promise.resolve()
        })
        expect(requestMock.mock.calls.filter((call) => call[0] === 'cloudbase/status').length).toBeGreaterThan(callsBefore)
    })

    it('卸载后解除订阅，迟到回包不回写', async () => {
        let resolveInfo: (value: unknown) => void = () => undefined
        pairResponders(() => new Promise<unknown>((resolve) => {
            resolveInfo = resolve
        }))
        const { result, unmount } = renderHook(() => useCloudbaseCardController())
        await waitFor(() => {
            expect(listeners.size).toBe(1)
        })
        unmount()
        expect(listeners.size).toBe(0)
        await act(async () => {
            resolveInfo(INFO)
            await Promise.resolve()
        })
        expect(result.current.state.data).toBeNull()
    })
})
