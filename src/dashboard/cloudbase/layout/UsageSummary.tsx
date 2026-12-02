/**
 * 资源点用量摘要：已用 / 额度、占用进度条与剩余提示。
 * 复用约定：数值经 @shared/utils/format 的 formatRoundedCount 走统一千分位口径，进度条取 @components/ui/progress；
 * 本组件不持有状态，只消费 credits 切片。
 * 关键约束：额度非正数时不计算占比（显示 0）并以「未知」占位，避免除零与把零额度伪装成真实数据。
 */
'use client'

import { Progress } from '@components/ui/progress'
import type { CloudbaseInfoPayload } from '@shared/types/cloudbase'
import { formatRoundedCount } from '@shared/utils/format'
import type { JSX } from 'react'

interface UsageSummaryProps {
    readonly credits: CloudbaseInfoPayload['credits']
}

export function UsageSummary({ credits }: UsageSummaryProps): JSX.Element {
    const quotaPercent = credits.quota > 0 ? Math.min((credits.packageUsed / credits.quota) * 100, 100) : 0
    return (
        <div className="flex flex-col gap-1 p-2">
            <div className="flex items-center justify-between">
                <span>资源点</span>
                <span>
                    {formatRoundedCount(credits.packageUsed)} / {credits.quota > 0 ? formatRoundedCount(credits.quota) : '未知'}
                </span>
            </div>
            <Progress value={quotaPercent} />
            <div className="flex items-center justify-between text-muted-foreground">
                <span>{credits.isOverQuota ? '已超用' : '剩余'}</span>
                <span className={credits.isOverQuota ? 'text-destructive' : ''}>
                    {formatRoundedCount(credits.remaining)}
                </span>
            </div>
        </div>
    )
}
