/**
 * 云开发信息卡片的四个非正常展示态：加载骨架、未绑定、未配置、错误。
 * 复用约定：通用引导结构由同目录 GuideContent 承担，弹窗由调用方在视图外编排，本组组件只负责展示。
 * 关键约束：任一视图都不自行发请求，确认与重试经回调上抛给控制器。
 */
'use client'

import { Alert, AlertDescription } from '@components/ui/alert'
import { CardAction, CardContent } from '@components/ui/card'
import { Skeleton } from '@components/ui/skeleton'
import { Button } from '@webview/components/Button'
import { InfoCard } from './InfoCard'
import type { JSX } from 'react'

interface GuideContentProps {
    readonly description: string
    readonly buttonLabel: string
    readonly isLoading: boolean
    readonly onConfirm: () => void
    readonly error: string
}

function GuideContent({ description, buttonLabel, isLoading, onConfirm, error }: GuideContentProps): JSX.Element {
    return (
        <CardContent className="flex flex-col gap-2">
            <Alert>
                <AlertDescription>{description}</AlertDescription>
            </Alert>
            <Button size="sm" onClick={onConfirm} disabled={isLoading}>
                {isLoading ? '处理中…' : buttonLabel}
            </Button>
            {error.length > 0 && <p className="text-xs text-destructive">{error}</p>}
        </CardContent>
    )
}

export function LoadingView(): JSX.Element {
    return (
        <InfoCard description="正在读取云开发信息…">
            <CardContent className="flex flex-col gap-2">
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-3 w-2/3" />
                <Skeleton className="h-4 w-full" />
            </CardContent>
        </InfoCard>
    )
}

interface UnpairedViewProps {
    readonly error: string
    readonly onBind: () => void
}

export function UnpairedView({ error, onBind }: UnpairedViewProps): JSX.Element {
    return (
        <InfoCard description="本机尚未绑定设备，暂不能读取云开发环境用量">
            <GuideContent
                description="点击下方按钮，在页面内确认隐私说明、签发一次性配对码并完成本机设备绑定。"
                buttonLabel="生成配对码并绑定"
                isLoading={false}
                onConfirm={onBind}
                error={error}
            />
        </InfoCard>
    )
}

interface UnconfiguredViewProps {
    readonly error: string
    readonly isEnabling: boolean
    readonly onEnable: () => void
}

export function UnconfiguredView({ error, isEnabling, onEnable }: UnconfiguredViewProps): JSX.Element {
    return (
        <InfoCard description="尚未配置云开发环境 ID">
            <GuideContent
                description="点击后将要求输入环境 ID 并保存，然后通过 CloudBase CLI 登录、部署并初始化云函数。"
                buttonLabel="启用 CloudBase"
                isLoading={isEnabling}
                onConfirm={onEnable}
                error={error}
            />
        </InfoCard>
    )
}

interface ErrorViewProps {
    readonly message: string
    readonly cooldownLeft: number
    readonly onRetry: () => void
}

export function ErrorView({ message, cooldownLeft, onRetry }: ErrorViewProps): JSX.Element {
    return (
        <InfoCard
            description={message || '暂无可用信息'}
            action={
                <CardAction>
                    <Button variant="outline" onClick={onRetry} disabled={cooldownLeft > 0}>
                        {cooldownLeft > 0 ? cooldownLeft : '重试'}
                    </Button>
                </CardAction>
            }
        />
    )
}
