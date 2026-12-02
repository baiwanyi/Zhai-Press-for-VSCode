/**
 * 回收站批量操作栏：固定于页面底部，承载选中项的批量恢复与批量彻底删除入口。
 * 复用 blocks/SelectionActionBar 的底栏布局，选中集合与在途态由页面下发。
 * 关键约束：彻底删除不可恢复，入口只负责打开确认弹窗，二次确认由页面持有；
 * 两个按钮等分底栏宽度并以分隔线隔开，与笔记多选操作栏保持同一形态。
 */
import { RotateCcw, Trash2 } from 'lucide-react'
import { SelectionActionBar } from '@webview/blocks/SelectionActionBar'
import type { JSX } from 'react'

interface TrashSelectionBarProps {
    /** 已选条目数：由页面按当前筛选结果收敛，不在此计算 */
    selectedCount: number
    /** 有操作在途时禁用两个入口，避免并发清除同一批条目 */
    isBusy: boolean
    onRestore: () => void
    onPurge: () => void
}

export function TrashSelectionBar({ selectedCount, isBusy, onRestore, onPurge }: TrashSelectionBarProps): JSX.Element {
    return (
        <SelectionActionBar
            primaryLabel={`恢复选中（${String(selectedCount)}）`}
            primaryIcon={RotateCcw}
            onPrimary={onRestore}
            destructiveLabel={`彻底删除（${String(selectedCount)}）`}
            destructiveIcon={Trash2}
            onDestructive={onPurge}
            isBusy={isBusy}
        />
    )
}
