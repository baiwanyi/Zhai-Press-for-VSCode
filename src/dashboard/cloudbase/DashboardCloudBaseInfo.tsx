/**
 * 仪表盘云开发信息卡片：展示环境、套餐、资源点与模块消耗，替换原写作趋势占位槽位。
 * 复用约定：数据经 @shared/utils/bridge 的宿主请求获取，卡片与进度条复用 @components/ui，
 * 状态用 useReducer 管理，刷新冷却与请求超时都不依赖浏览器截图或额外依赖。
 * 关键约束：未配对时引导打开 CloudBase 配对页并触发配对码绑定，未配置环境或管理 API 不可用时给出中文降级提示；
 * 手动刷新 30 秒冷却，避免短时重复触发管理 API；零值不得伪装成真实用量。
 */
'use client'

import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useReducer, useState } from 'react'
import { Alert, AlertDescription } from '@components/ui/alert'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@components/ui/card'
import { Progress } from '@components/ui/progress'
import { Skeleton } from '@components/ui/skeleton'
import type { CloudbaseInfoPayload, CloudbaseStatusPayload } from '@shared/types/cloudbase'
import { onState, request } from '@shared/utils/bridge'
import { toErrorText } from '@shared/utils/errorText'
import type { JSX } from 'react'

/** 手动刷新冷却 */
const REFRESH_COOLDOWN_MS = 30_000
/** 宿主请求超时：与云函数 60 秒超时留 5 秒余量 */
const REQUEST_TIMEOUT_MS = 65_000
/** 绑定命令超时：包含隐私确认、令牌输入、云端签发与配对，留足用户交互时间 */
const BIND_COMMAND_TIMEOUT_MS = 300_000
/** 启用 CloudBase：宿主白名单已在 webviewCommands 登记 */
const ENABLE_CLOUDBASE_COMMAND = 'zhai.cloudbase.enable'
/** 插件内生成配对码并绑定：宿主白名单已在 webviewCommands 登记 */
const CREATE_PAIRING_CODE_AND_BIND_COMMAND = 'zhai.cloudbase.createPairingCodeAndBind'
/** 数字格式化器 */
const NUMBER_FORMATTER = new Intl.NumberFormat('zh-CN')

/** 环境状态中文映射 */
const STATUS_LABELS: Readonly<Record<string, string>> = {
    NORMAL: '正常',
    ACTIVE: '正常',
    ISOLATED: '已隔离',
    UNAVAILABLE: '不可用',
}

/** 卡片状态 */
interface CardState {
    readonly status: 'loading' | 'ready' | 'error'
    readonly data: CloudbaseInfoPayload | null
    readonly error: string
    readonly envConfigured: boolean
    readonly paired: boolean | null
    readonly binding: boolean
    readonly lastRefreshAt: number
    readonly cooldownLeft: number
}

/** 状态动作 */
type CardAction =
    | { type: 'loading' }
    | { type: 'success'; readonly data: CloudbaseInfoPayload }
    | { type: 'failure'; readonly message: string }
    | { type: 'status'; readonly envConfigured: boolean; readonly paired: boolean }
    | { type: 'binding'; readonly value: boolean }
    | { type: 'refresh'; readonly at: number }
    | { type: 'cooldown'; readonly seconds: number }

/** 初始状态 */
const INITIAL_STATE: CardState = {
    status: 'loading',
    data: null,
    error: '',
    envConfigured: false,
    paired: null,
    binding: false,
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
        case 'failure':
            return { ...state, status: 'error', error: action.message }
        case 'status':
            return { ...state, envConfigured: action.envConfigured, paired: action.paired, error: '' }
        case 'binding':
            return { ...state, binding: action.value }
        case 'refresh':
            return {
                ...state,
                status: 'loading',
                lastRefreshAt: action.at,
                cooldownLeft: Math.ceil(REFRESH_COOLDOWN_MS / 1000),
            }
        case 'cooldown':
            return { ...state, cooldownLeft: action.seconds }
        default:
            return state
    }
}

/** 格式化数字 */
function formatNumber(value: number): string {
    return NUMBER_FORMATTER.format(Math.round(value))
}

/** 格式化时间 */
function formatTime(timestamp: number): string {
    if (timestamp <= 0) return ''
    return new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false })
}

/** 云开发信息卡片 */
export function DashboardCloudBaseInfo(): JSX.Element {
    const [state, dispatch] = useReducer(reducer, INITIAL_STATE)
    const [isEnabling, setIsEnabling] = useState(false)

    // 首次加载或绑定后刷新时，CLI 临时凭据与设备会话可能尚未就绪；失败自动重试一次
    const load = useCallback(async (retryOnFailure = true): Promise<void> => {
        dispatch({ type: 'loading' })
        try {
            const data = await request<CloudbaseInfoPayload>('cloudbase/info', undefined, REQUEST_TIMEOUT_MS)
            dispatch({ type: 'success', data })
        } catch (error) {
            if (retryOnFailure) {
                await load(false)
                return
            }
            dispatch({ type: 'failure', message: toErrorText(error) })
        }
    }, [])

    const loadStatus = useCallback(async (): Promise<void> => {
        try {
            const status = await request<CloudbaseStatusPayload>('cloudbase/status')
            dispatch({ type: 'status', envConfigured: status.envConfigured, paired: status.paired })
            if (status.paired) {
                await load()
            }
        } catch (error) {
            dispatch({ type: 'failure', message: toErrorText(error) })
        }
    }, [load])

    useEffect(() => {
        void loadStatus()
    }, [loadStatus])

    // 配对/吊销由命令面板触发时 Webview 收不到响应，靠宿主广播的 cloudbase 通道重读状态
    useEffect(() => onState((message) => {
        if (message.channel === 'cloudbase') {
            void loadStatus()
        }
    }), [loadStatus])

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

    const handleRefresh = useCallback((): void => {
        const elapsed = Date.now() - state.lastRefreshAt
        if (state.lastRefreshAt !== 0 && elapsed < REFRESH_COOLDOWN_MS) return
        dispatch({ type: 'refresh', at: Date.now() })
        if (state.paired === true) {
            void load()
            return
        }
        void loadStatus()
    }, [load, loadStatus, state.lastRefreshAt, state.paired])

    const handleEnable = useCallback(async (): Promise<void> => {
        setIsEnabling(true)
        try {
            await request('host/command', ENABLE_CLOUDBASE_COMMAND, BIND_COMMAND_TIMEOUT_MS)
            await loadStatus()
        } catch (error) {
            dispatch({ type: 'failure', message: toErrorText(error) })
        } finally {
            setIsEnabling(false)
        }
    }, [loadStatus])

    const handleBind = useCallback(async (): Promise<void> => {
        dispatch({ type: 'binding', value: true })
        try {
            await request('host/command', CREATE_PAIRING_CODE_AND_BIND_COMMAND, BIND_COMMAND_TIMEOUT_MS)
            await loadStatus()
        } catch (error) {
            dispatch({ type: 'failure', message: toErrorText(error) })
        } finally {
            dispatch({ type: 'binding', value: false })
        }
    }, [loadStatus])

    // 状态已确认配对但信息尚未回来时也要显示骨架，避免闪现「暂无可用信息」；
    // 已确认未配对（paired=false）时不显示骨架，让下面的引导卡片立即呈现。
    if (state.status === 'loading' && state.data === null && state.paired !== false) {
        return <Skeleton className="h-28 w-full" />
    }

    if (state.envConfigured && state.paired === false) {
        return (
            <Card size="sm">
                <CardHeader>
                    <CardTitle>云开发信息</CardTitle>
                    <CardDescription>本机尚未绑定设备，暂不能读取云开发环境用量</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                    <Alert>
                        <AlertDescription>点击后通过 CloudBase CLI 登录当前云开发环境并签发一次性配对码，确认后立即完成本机设备绑定。</AlertDescription>
                    </Alert>
                    <Button size="sm" onClick={() => void handleBind()} disabled={state.binding}>
                        {state.binding ? '生成并绑定中…' : '生成配对码并绑定'}
                    </Button>
                    {state.error.length > 0 && <p className="text-xs text-destructive">{state.error}</p>}
                </CardContent>
            </Card>
        )
    }

    if (!state.envConfigured && state.paired === false) {
        return (
            <Card size="sm">
                <CardHeader>
                    <CardTitle>云开发信息</CardTitle>
                    <CardDescription>尚未配置云开发环境 ID</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                    <Alert>
                        <AlertDescription>点击后将要求输入环境 ID 并保存，然后通过 CloudBase CLI 登录、部署并初始化云函数。</AlertDescription>
                    </Alert>
                    <Button size="sm" onClick={() => void handleEnable()} disabled={isEnabling}>
                        {isEnabling ? '启用中…' : '启用 CloudBase'}
                    </Button>
                    {state.error.length > 0 && <p className="text-xs text-destructive">{state.error}</p>}
                </CardContent>
            </Card>
        )
    }

    if (state.status === 'error' || state.data === null) {
        return (
            <Card size="sm">
                <CardHeader>
                    <CardTitle>云开发信息</CardTitle>
                    <CardDescription>{state.error || '暂无可用信息'}</CardDescription>
                    <CardAction>
                        <Button variant="outline" size="sm" onClick={handleRefresh} disabled={state.cooldownLeft > 0}>
                            {state.cooldownLeft > 0 ? `${state.cooldownLeft}s` : '重试'}
                        </Button>
                    </CardAction>
                </CardHeader>
            </Card>
        )
    }

    const { data } = state
    const { credits } = data
    const quotaPercent = credits.quota > 0 ? Math.min((credits.packageUsed / credits.quota) * 100, 100) : 0
    const fetchedAt = formatTime(data.fetchedAt)

    return (
        <Card size="sm">
            <CardHeader>
                <CardTitle>云开发信息</CardTitle>
                <CardDescription>
                    {data.env.alias || data.env.maskedEnvId || '未绑定环境'}
                    {data.env.packageName ? ` · ${data.env.packageName}` : ''}
                    {fetchedAt.length > 0 ? ` · ${fetchedAt} 更新` : ''}
                </CardDescription>
                <CardAction>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleRefresh}
                        disabled={state.cooldownLeft > 0 || state.status === 'loading'}>
                        <RefreshCw className="size-3.5" />
                        {state.cooldownLeft > 0 ? `${state.cooldownLeft}s` : '刷新'}
                    </Button>
                </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-xs">
                {!data.isLive && (
                    <Alert>
                        <AlertDescription>管理 API 暂不可用，当前显示为降级数据</AlertDescription>
                    </Alert>
                )}

                <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    {data.env.status.length > 0 && <Badge variant="secondary">{STATUS_LABELS[data.env.status] ?? data.env.status}</Badge>}
                    {data.env.region.length > 0 && <span>{data.env.region}</span>}
                    <span>¥{data.billing.packageFee.toFixed(2)}/月</span>
                    {data.billing.expireTime.length > 0 && <span>到期 {data.billing.expireTime}</span>}
                    {data.billing.isAutoRenew && <Badge variant="outline">自动续费</Badge>}
                </div>

                <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                        <span>资源点</span>
                        <span>
                            {formatNumber(credits.packageUsed)} / {credits.quota > 0 ? formatNumber(credits.quota) : '未知'}
                        </span>
                    </div>
                    <Progress value={quotaPercent} />
                    <div className="flex items-center justify-between text-muted-foreground">
                        <span>{credits.isOverQuota ? '已超用' : '剩余'}</span>
                        <span className={credits.isOverQuota ? 'text-destructive' : ''}>
                            {formatNumber(credits.remaining)}
                        </span>
                    </div>
                </div>

                {credits.modules.length > 0 && (
                    <div className="grid grid-cols-2 gap-1.5">
                        {credits.modules.slice(0, 6).map((module) => (
                            <div key={module.module} className="rounded-md bg-muted/50 px-2 py-1">
                                <span className="text-muted-foreground">{module.label}</span>{' '}
                                <span className="font-medium">{formatNumber(module.credits)}</span>
                            </div>
                        ))}
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
