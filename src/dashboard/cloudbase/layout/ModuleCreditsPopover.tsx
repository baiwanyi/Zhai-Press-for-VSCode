/**
 * 模块资源点明细浮层：以资源点摘要为触发区，展开后按模块展示消耗，最多显示前六项。
 * 复用约定：浮层取 @components/ui/popover，模块名与占比由云端 DTO 提供，数值经 formatRoundedCount 统一千分位；
 * 本组件不持有状态，仅包装触发区与明细。
 * 关键约束：无模块数据时由调用方直接渲染触发区（不渲染空浮层）；模块名作 key，后端已过滤空 Module。
 */
'use client'

import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@components/ui/popover'
import type { CloudbaseModuleCredits } from '@shared/types/cloudbase'
import { formatRoundedCount } from '@shared/utils/format'
import type { JSX, ReactNode } from 'react'

/** 浮层最多展示的模块数 */
const MAX_VISIBLE_MODULES = 6

interface ModuleCreditsPopoverProps {
    readonly modules: readonly CloudbaseModuleCredits[]
    readonly children: ReactNode
}

export function ModuleCreditsPopover({ modules, children }: ModuleCreditsPopoverProps): JSX.Element {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <div
                    className="cursor-pointer rounded-md transition-colors hover:bg-muted/50"
                    role="button"
                    tabIndex={0}
                    aria-label="查看模块资源点消耗明细"
                >
                    {children}
                </div>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64">
                <PopoverHeader>
                    <PopoverTitle>模块资源点消耗</PopoverTitle>
                </PopoverHeader>
                <div className="grid grid-cols-2 gap-1.5">
                    {modules.slice(0, MAX_VISIBLE_MODULES).map((module) => (
                        <div key={module.module} className="rounded-md bg-muted/50 px-2 py-1">
                            <span className="text-muted-foreground">{module.label}</span>{' '}
                            <span className="font-medium">{formatRoundedCount(module.credits)}</span>
                        </div>
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    )
}
