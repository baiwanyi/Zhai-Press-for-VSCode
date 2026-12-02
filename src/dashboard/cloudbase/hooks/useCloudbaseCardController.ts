/**
 * 云开发信息卡片状态控制器：统一管理加载、状态、连通性、冷却与轮询，
 * 视图层只消费状态与语义回调，不直接持有请求方法、useReducer 与定时器细节。
 * 复用约定：宿主协议经 useCloudbaseBridge，挂载判定复用 useIsMounted，请求序号防旧快照覆盖；
 * 状态归约与动作在本 Hook 内闭环，视图层只读 state。
 * 关键约束：静默刷新失败保留旧数据并恢复就绪态；手动刷新 30 秒冷却；
 * 面板不可见时跳过轮询；全部 effect 与异步回包都要在卸载后停止回写。
 */
'use client'

import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { CloudbaseInfoPayload } from '@shared/types/cloudbase'
import { toErrorText } from '@shared/utils/errorText'
import { useIsMounted } from '@webview/hooks/useIsMounted'
import { useCloudbaseBridge } from './useCloudbaseBridge'

/** 手动刷新冷却 */
const REFRESH_COOLDOWN_MS = 30_000
/** 自动轮询间隔：与云端用量缓存 TTL 对齐，面板不可见时跳过 */
const POLL_INTERVAL_MS = 15 * 60 * 1000

/** 卡片状态 */
export interface CardState {
    readonly status: 'loading' | 'ready' | 'error'
    readonly data: CloudbaseInfoPayload | null
    readonly error: string
    readonly envConfigured: boolean
    readonly paired: boolean | null
    /** 云开发服务器连通性：null 表示尚未检查 */
    readonly isReachable: boolean | null
    readonly lastRefreshAt: number
    readonly cooldownLeft: number
}

/** 状态动作 */
type CardAction =
    | { type: 'loading' }
    | { type: 'success'; readonly data: CloudbaseInfoPayload }
    | { type: 'ready' }
    | { type: 'failure'; readonly message: string }
    | { type: 'status'; readonly envConfigured: boolean; readonly paired: boolean }
    | { type: 'health'; readonly isReachable: boolean }
    | { type: 'refresh'; readonly at: number }
    | { type: 'cooldown'; readonly seconds: number }

/** 初始状态 */
const INITIAL_STATE: CardState = {
    status: 'loading',
    data: null,
    error: '',
    envConfigured: false,
    paired: null,
    isReachable: null,
    lastRefreshAt: 0,
    cooldownLeft: 0,
}

/** 状态归约 */
function reducer(state: CardState, action: CardAction): CardState {
    switch (action.type) {
        case 'loading':
            return { ...state, status: 'loading', error: '' }
        case 'success':
            return { ...state, status: 'ready', data: action.data, error: '' }
        case 'ready':
            return state.data !== null ? { ...state, status: 'ready' } : state
        case 'failure':
            return { ...state, status: 'error', error: action.message }
        case 'status':
            return { ...state, envConfigured: action.envConfigured, paired: action.paired, error: '' }
        case 'health':
            return { ...state, isReachable: action.isReachable }
        case 'refresh':
            return {
                ...state,
                status: 'loading',
                data: null,
                lastRefreshAt: action.at,
                cooldownLeft: Math.ceil(REFRESH_COOLDOWN_MS / 1000),
            }
        case 'cooldown':
            return { ...state, cooldownLeft: action.seconds }
        default:
            return state
    }
}

/** 加载选项：retry 控制失败重试，force 绕过云端缓存，silent 保留旧数据不切错误态 */
export interface LoadOptions {
    readonly retry?: boolean
    readonly force?: boolean
    readonly silent?: boolean
}

/** 控制器对外暴露的状态与语义回调 */
export interface CloudbaseCardController {
    readonly state: CardState
    readonly isEnabling: boolean
    readonly load: (options?: LoadOptions) => Promise<void>
    readonly handleRefresh: () => void
    readonly handleEnable: () => Promise<void>
    readonly handleRevoked: (isCurrent: boolean) => void
    /** 绑定成功后重读状态与用量，不改变冷却与展示态 */
    readonly reloadStatus: () => Promise<void>
}

export function useCloudbaseCardController(): CloudbaseCardController {
    const bridge = useCloudbaseBridge()
    const [state, dispatch] = useReducer(reducer, INITIAL_STATE)
    const [isEnabling, setIsEnabling] = useState(false)
    const isMountedRef = useIsMounted()
    /** 加载请求序号：仅最新一次回包可回写，避免旧快照覆盖新快照 */
    const loadIdRef = useRef(0)
    /** 健康检查序号：仅最新一次回包可回写 */
    const healthIdRef = useRef(0)
    /** 状态请求序号：仅最新一次回包可回写 */
    const statusIdRef = useRef(0)

    // 首次加载或绑定后刷新时，CLI 临时凭据与设备会话可能尚未就绪；失败自动重试一次
    const load = useCallback(
        async ({ retry = true, force = false, silent = false }: LoadOptions = {}): Promise<void> => {
            const loadId = ++loadIdRef.current
            dispatch({ type: 'loading' })
            try {
                const data = await bridge.loadInfo(force)
                if (!isMountedRef.current || loadId !== loadIdRef.current) return
                dispatch({ type: 'success', data })
            } catch (error) {
                if (!isMountedRef.current || loadId !== loadIdRef.current) return
                if (retry) {
                    await load({ retry: false, force, silent })
                    return
                }
                if (silent) {
                    dispatch({ type: 'ready' })
                    return
                }
                dispatch({ type: 'failure', message: toErrorText(error) })
            }
        },
        [bridge, isMountedRef],
    )

    const checkHealth = useCallback((): void => {
        const healthId = ++healthIdRef.current
        void bridge.checkHealth()
            .then((health) => {
                if (!isMountedRef.current || healthId !== healthIdRef.current) return
                dispatch({ type: 'health', isReachable: health.isReachable })
            })
            .catch(() => {
                if (!isMountedRef.current || healthId !== healthIdRef.current) return
                dispatch({ type: 'health', isReachable: false })
            })
    }, [bridge, isMountedRef])

    const loadStatus = useCallback(async (): Promise<void> => {
        const statusId = ++statusIdRef.current
        checkHealth()
        try {
            const status = await bridge.loadStatus()
            if (!isMountedRef.current || statusId !== statusIdRef.current) return
            dispatch({ type: 'status', envConfigured: status.envConfigured, paired: status.paired })
            if (status.paired) {
                await load()
            }
        } catch (error) {
            if (!isMountedRef.current || statusId !== statusIdRef.current) return
            dispatch({ type: 'failure', message: toErrorText(error) })
        }
    }, [bridge, checkHealth, isMountedRef, load])

    useEffect(() => {
        void loadStatus()
    }, [loadStatus])

    // 已配对且面板可见时每 15 分钟静默刷新，与云端用量缓存 TTL 对齐
    useEffect(() => {
        if (state.paired !== true) return
        const intervalId = setInterval(() => {
            if (document.visibilityState !== 'visible') return
            checkHealth()
            void load({ silent: true })
        }, POLL_INTERVAL_MS)
        return (): void => clearInterval(intervalId)
    }, [checkHealth, load, state.paired])

    // 配对/吊销由命令面板触发时 Webview 收不到响应，靠宿主广播的 cloudbase 通道重读状态
    useEffect(
        () => bridge.subscribeCloudbaseState(() => {
            void loadStatus()
        }),
        [bridge, loadStatus],
    )

    useEffect(() => {
        if (state.lastRefreshAt === 0) return
        const intervalId = setInterval(() => {
            const elapsed = Date.now() - state.lastRefreshAt
            const seconds = Math.max(0, Math.ceil((REFRESH_COOLDOWN_MS - elapsed) / 1000))
            dispatch({ type: 'cooldown', seconds })
            if (seconds === 0) clearInterval(intervalId)
        }, 1000)
        return (): void => clearInterval(intervalId)
    }, [state.lastRefreshAt])

    /** 手动刷新冷却的同步判重：dispatch 异步更新 state，不能用于同一帧二次判断 */
    const lastRefreshAtRef = useRef(0)

    const handleRefresh = useCallback((): void => {
        const now = Date.now()
        if (lastRefreshAtRef.current !== 0 && now - lastRefreshAtRef.current < REFRESH_COOLDOWN_MS) return
        lastRefreshAtRef.current = now
        dispatch({ type: 'refresh', at: now })
        if (state.paired === true) {
            checkHealth()
            void load({ force: true })
            return
        }
        void loadStatus()
    }, [checkHealth, load, loadStatus, state.paired])

    const handleEnable = useCallback(async (): Promise<void> => {
        setIsEnabling(true)
        try {
            await bridge.enableCloudbase()
            await loadStatus()
        } catch (error) {
            if (!isMountedRef.current) return
            dispatch({ type: 'failure', message: toErrorText(error) })
        } finally {
            if (isMountedRef.current) setIsEnabling(false)
        }
    }, [bridge, isMountedRef, loadStatus])

    const handleRevoked = useCallback((isCurrent: boolean): void => {
        if (isCurrent) {
            dispatch({ type: 'status', envConfigured: true, paired: false })
            return
        }
        void loadStatus()
    }, [loadStatus])

    return { state, isEnabling, load, handleRefresh, handleEnable, handleRevoked, reloadStatus: loadStatus }
}
