/**
 * 折叠切换按钮：统一展开/收起文案、箭头旋转与 aria 关联属性。
 * 复用约定：底层按钮取 @webview/components/Button，变体、尺寸与外观类名由调用方按所在区域传入；
 * 合并类名取 cn，调用方需保证 controlsId 指向真实存在的折叠容器。
 * 关键约束：展开态同时驱动 aria-expanded 与箭头方向，箭头仅作视觉指示并对读屏隐藏；
 * 本组件不持有状态，点击回调由调用方提供。
 */
import { cn } from 'cn'
import { ChevronDown } from 'lucide-react'
import { Button } from '@webview/components/Button'
import type { ComponentProps, JSX } from 'react'

interface CollapseToggleButtonProps {
    isExpanded: boolean
    expandedLabel: string
    collapsedLabel: string
    controlsId: string
    onClick: () => void
    variant: ComponentProps<typeof Button>['variant']
    size: ComponentProps<typeof Button>['size']
    className?: string
}

export function CollapseToggleButton({
    isExpanded,
    expandedLabel,
    collapsedLabel,
    controlsId,
    onClick,
    variant,
    size,
    className,
}: CollapseToggleButtonProps): JSX.Element {
    return (
        <Button
            variant={variant}
            size={size}
            className={className}
            aria-expanded={isExpanded}
            aria-controls={controlsId}
            onClick={onClick}
        >
            {isExpanded ? expandedLabel : collapsedLabel}
            <ChevronDown
                className={cn(
                    'size-3.5 transition-transform duration-300 ease-in-out motion-reduce:transition-none',
                    isExpanded && 'rotate-180',
                )}
                aria-hidden="true"
            />
        </Button>
    )
}
