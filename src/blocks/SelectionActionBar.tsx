/**
 * 多选底栏：等分的「次要动作 + 危险动作」按钮与竖分隔线，笔记多选与回收站批量操作共用。
 * 复用 @webview/components/Button 与 @components/ui/separator，图标由调用方以组件形式传入。
 * 关键约束：两个按钮等分底栏宽度；有操作在途时整组禁用，避免并发提交同一批条目；
 * 调用方只提供语义与回调，样式与布局在此固化，两处底栏不再各写一份。
 */
import { Separator } from '@components/ui/separator'
import { Button } from '@webview/components/Button'
import type { JSX, ReactNode } from 'react'

/** 图标签名：接受 className 的渲染函数，lucide 图标可直接传入 */
type ActionIcon = (props: { className?: string }) => ReactNode

interface SelectionActionBarProps {
    primaryLabel: string
    primaryIcon: ActionIcon
    onPrimary: () => void
    destructiveLabel: string
    destructiveIcon: ActionIcon
    onDestructive: () => void
    isBusy: boolean
}

export function SelectionActionBar({
    primaryLabel,
    primaryIcon,
    onPrimary,
    destructiveLabel,
    destructiveIcon,
    onDestructive,
    isBusy,
}: SelectionActionBarProps): JSX.Element {
    const PrimaryIcon = primaryIcon
    const DestructiveIcon = destructiveIcon

    return (
        <div className="flex flex-1 items-center gap-2">
            <Button variant="secondary" className="flex-1" disabled={isBusy} onClick={onPrimary}>
                <PrimaryIcon className="size-4" />
                {primaryLabel}
            </Button>
            <Separator orientation="vertical" className="mx-2 my-1 bg-muted" />
            <Button variant="destructive" className="flex-1" disabled={isBusy} onClick={onDestructive}>
                <DestructiveIcon className="size-4" />
                {destructiveLabel}
            </Button>
        </div>
    )
}
