/**
 * 云开发信息卡片骨架：四个展示态共用标题与头部结构，仅描述、标题元信息、操作区与内容不同。
 * 复用约定：卡片结构取 @components/ui/card，插槽内容由调用方传入，本组件不持有状态。
 * 关键约束：标题区 min-w-0 配合省略号，避免长元信息撑破卡片宽度。
 */
'use client'

import { Card, CardHeader, CardTitle, CardDescription } from '@components/ui/card'
import type { JSX, ReactNode } from 'react'

interface InfoCardProps {
    readonly description: ReactNode
    /** 紧跟标题文字之后显示的附加信息（状态、区域、套餐等） */
    readonly titleSuffix?: ReactNode
    readonly action?: ReactNode
    readonly children?: ReactNode
}

export function InfoCard({ description, titleSuffix, action, children }: InfoCardProps): JSX.Element {
    return (
        <Card size="sm">
            <CardHeader>
                <CardTitle className="flex min-w-0 items-center gap-1">
                    <span className="truncate text-sm font-medium">云开发信息</span>
                    {titleSuffix ?? null}
                </CardTitle>
                <CardDescription className="text-xs">{description}</CardDescription>
                {action ?? null}
            </CardHeader>
            {children ?? null}
        </Card>
    )
}
