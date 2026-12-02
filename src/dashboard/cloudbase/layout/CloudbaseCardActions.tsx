/**
 * 云开发信息卡片头部操作区：更多按钮下拉菜单承载刷新与吊销设备两个动作。
 * 复用约定：按钮取 @webview/components/Button，浮层取 @components/ui/dropdown-menu，
 * 本组件不持有状态，刷新与吊销意图经回调上抛给控制器。
 * 关键约束：冷却中或加载中禁用整个菜单触发按钮，避免用户点开后才发现菜单项不可用。
 */
'use client'

import { MoreHorizontal, RefreshCw, Trash2 } from 'lucide-react'
import { CardAction } from '@components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/dropdown-menu'
import { Button } from '@webview/components/Button'
import type { JSX } from 'react'

interface CloudbaseCardActionsProps {
    readonly onRefresh: () => void
    readonly onRevoke: () => void
    readonly isDisabled: boolean
}

export function CloudbaseCardActions({ onRefresh, onRevoke, isDisabled }: CloudbaseCardActionsProps): JSX.Element {
    return (
        <CardAction>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="更多操作"
                        tooltip="更多操作"
                        disabled={isDisabled}
                        className="focus-visible:border-transparent focus-visible:ring-0 aria-expanded:bg-transparent"
                    >
                        <MoreHorizontal className="size-3.5" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem onSelect={onRefresh}>
                        <RefreshCw />
                        刷新
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={onRevoke}>
                        <Trash2 />
                        吊销设备
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </CardAction>
    )
}
