/**
 * 回收站确认弹窗组：批量彻底删除与按类型清空的二次确认。
 * 复用 AlertDialog 承载确认交互，开关、在途态与提交任务全部由页面注入。
 * 关键约束：组件自身不持有开关与提交逻辑，只在 open 时渲染，保持「展示与执行分离」；
 * 提交结果由页面判定，整单失败时页面保留弹窗供原地重试。
 */
import { AlertDialog } from '@webview/components/AlertDialog'
import type { JSX } from 'react'

interface TrashDialogsProps {
    isBulkPurgeOpen: boolean
    isClearOpen: boolean
    /** 已选条目数：决定批量删除的确认文案 */
    selectedCount: number
    /** 清空目标：'回收站' 或「类型名」，由页面按筛选派生 */
    clearTarget: string
    /** 当前筛选下的条目数：决定清空确认文案 */
    clearCount: number
    isPurging: boolean
    isClearing: boolean
    onBulkPurgeOpenChange: (open: boolean) => void
    onClearOpenChange: (open: boolean) => void
    onConfirmBulkPurge: () => void
    onConfirmClear: () => void
}

export function TrashDialogs({
    isBulkPurgeOpen,
    isClearOpen,
    selectedCount,
    clearTarget,
    clearCount,
    isPurging,
    isClearing,
    onBulkPurgeOpenChange,
    onClearOpenChange,
    onConfirmBulkPurge,
    onConfirmClear,
}: TrashDialogsProps): JSX.Element {
    return (
        <>
            {isBulkPurgeOpen ? (
                <AlertDialog
                    open
                    title={`彻底删除选中的 ${String(selectedCount)} 项？`}
                    description="彻底删除后无法恢复，内容将从磁盘移除。"
                    confirmLabel="彻底删除"
                    isDestructive
                    isSubmitting={isPurging}
                    onOpenChange={onBulkPurgeOpenChange}
                    onConfirm={onConfirmBulkPurge}
                />
            ) : null}

            {isClearOpen ? (
                <AlertDialog
                    open
                    title={`清空${clearTarget}？`}
                    description={`将彻底删除${clearTarget}全部 ${String(clearCount)} 项，操作不可恢复。`}
                    confirmLabel="全部清除"
                    isDestructive
                    isSubmitting={isClearing}
                    onOpenChange={onClearOpenChange}
                    onConfirm={onConfirmClear}
                />
            ) : null}
        </>
    )
}
