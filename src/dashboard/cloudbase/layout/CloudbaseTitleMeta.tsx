/**
 * 云开发信息卡片标题旁的环境状态与计费元信息：状态徽章按服务器连通性切换样式，悬停展开环境与计费详情。
 * 复用约定：数据取 CloudbaseInfoPayload 的 env/billing 白名单切片，浮层取 @components/ui/hover-card，
 * 状态文案经模块级映射表归一，本组件不持有状态、不发请求。
 * 关键约束：连通性为 false 时徽章走 destructive 并在面板顶部提示信息可能过期；未检查时保持中性 secondary。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@components/ui/hover-card'
import type { CloudbaseInfoPayload } from '@shared/types/cloudbase'
import type { JSX } from 'react'

/** 环境状态中文映射 */
const STATUS_LABELS: Readonly<Record<string, string>> = {
    NORMAL: '正常',
    ACTIVE: '正常',
    ISOLATED: '已隔离',
    UNAVAILABLE: '不可用',
}

interface CloudbaseTitleMetaProps {
    readonly env: CloudbaseInfoPayload['env']
    readonly billing: CloudbaseInfoPayload['billing']
    readonly isReachable: boolean | null
}

export function CloudbaseTitleMeta({ env, billing, isReachable }: CloudbaseTitleMetaProps): JSX.Element | null {
    if (env.status.length === 0) return null
    return (
        <HoverCard>
            <HoverCardTrigger asChild>
                <Badge
                    variant={
                        isReachable === false
                            ? 'destructive'
                            : isReachable === true
                              ? 'default'
                              : 'secondary'
                    }
                    className="cursor-pointer font-light"
                >
                    {isReachable === false ? '连接异常' : (STATUS_LABELS[env.status] ?? env.status)}
                </Badge>
            </HoverCardTrigger>
            <HoverCardContent align="start" className="w-72 text-xs">
                <div className="flex flex-col gap-2">
                    <div className="font-medium">环境与计费</div>
                    {isReachable === false && (
                        <div className="text-destructive">云开发服务器连接异常，以下信息可能已过期。</div>
                    )}
                    <div className="flex flex-col gap-1.5">
                        {env.region.length > 0 && (
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">区域</span>
                                <span>{env.region}</span>
                            </div>
                        )}
                        <div className="flex items-center justify-between gap-3">
                            <span className="text-muted-foreground">套餐月费</span>
                            <span>¥{billing.packageFee.toFixed(2)}/月</span>
                        </div>
                        {billing.expireTime.length > 0 && (
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">到期时间</span>
                                <span>{billing.expireTime}</span>
                            </div>
                        )}
                        {billing.isAutoRenew && (
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-muted-foreground">续费方式</span>
                                <Badge variant="outline">自动续费</Badge>
                            </div>
                        )}
                    </div>
                </div>
            </HoverCardContent>
        </HoverCard>
    )
}
