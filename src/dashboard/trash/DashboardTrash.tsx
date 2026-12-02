/**
 * 回收站页：统一列出笔记、公众号文章、作品（含卷章）的已删除内容，支持类型筛选、多选、
 * 单项/批量恢复与彻底删除，以及按类型清空。
 * 复用 AppPage 骨架、SegmentedRail 的类型筛选、useTrashSelection 的选择状态、TrashContent 的内容分派、
 * TrashSelectionBar 的批量入口、TrashDialogs 的确认弹窗与 useConfirmAction 的确认时序；
 * 单条彻底删除的二次确认由 TrashItemRow 内的 DeleteConfirmButton 承担。
 * 关键约束：彻底删除、批量彻底删除与清空都必须先经二次确认，确认后才触达宿主；
 * 恢复与清除完成后重新拉取回收站快照，列表与选中集合立即收敛；
 * 有操作在途时禁用全部入口，避免并发清除同一批条目。
 */
'use client'

import { Trash2 } from 'lucide-react'
import { useState, type JSX } from 'react'
import { Checkbox } from '@components/ui/checkbox'
import { AppAction, AppContent, AppDescription, AppFooter, AppHeader, AppMenu, AppPage, AppTitle } from '@webview/components/AppPage'
import { Button } from '@webview/components/Button'
import { SegmentedRail } from '@webview/components/SegmentedRail'
import { TRASH_FILTERS } from './constants'
import { useTrashSelection } from './hooks/useTrashSelection'
import { TrashDialogs } from './layout/TrashDialogs'
import { TrashContent } from './TrashContent'
import { TrashSelectionBar } from './TrashSelectionBar'
import { useTrash } from './useTrash'
import { readTrashClearCopy, readTrashRetentionHint } from './utils'
import { useConfirmAction } from '../hooks/useConfirmAction'
import { usePendingAction } from '../hooks/usePendingAction'
import { useTrashActions } from '../hooks/useTrashActions'
import { DashboardBackAction } from '../layout/DashboardBackAction'

export function DashboardTrash(): JSX.Element {
    const { items, retentionDays, status, error, reload } = useTrash()
    const tracker = usePendingAction()
    const { restoreTrash, purgeTrash, clearTrash } = useTrashActions({ tracker, onCompleted: reload })
    const selection = useTrashSelection({ items, restoreTrash, purgeTrash })
    const [isClearOpen, setIsClearOpen] = useState(false)
    const [isBulkPurgeOpen, setIsBulkPurgeOpen] = useState(false)
    const clearConfirm = useConfirmAction({ close: () => setIsClearOpen(false) })
    const bulkPurgeConfirm = useConfirmAction({ close: () => setIsBulkPurgeOpen(false) })
    const isBusy = tracker.pendingAction !== null

    const retentionHint = readTrashRetentionHint(retentionDays)
    const { filteredItems, selectedIds } = selection
    const clearCopy = readTrashClearCopy(selection.filter)
    const clearCount = filteredItems.length

    /** 批量彻底删除在确认后才提交，结果落定才关闭弹窗 */
    const handleConfirmBulkPurge = (): void => {
        bulkPurgeConfirm.confirm(async () => {
            const result = await selection.purge(selection.selectedIds)
            return result !== null
        })
    }

    /** 清空在结果落定后才关闭弹窗，整单异常（null）保留弹窗供原地重试 */
    const handleConfirmClear = (): void => {
        clearConfirm.confirm(async () => {
            const result = await clearTrash(clearCopy.kind)
            if (result !== null) {
                selection.clearSelection()
            }
            return result !== null
        })
    }

    return (
        <AppPage>
            <AppHeader align="start">
                <DashboardBackAction kind="home" />
                <AppTitle>回收站</AppTitle>
                <AppAction>
                    <Button
                        variant="destructive"
                        disabled={clearCount === 0 || isBusy}
                        onClick={() => setIsClearOpen(true)}
                    >
                        <Trash2 className="size-4" />
                        {clearCopy.actionLabel}
                    </Button>
                </AppAction>
                <AppDescription>{`共 ${String(items.length)} 项。${retentionHint}`}</AppDescription>
                <AppMenu>
                    <SegmentedRail
                        items={TRASH_FILTERS}
                        label="按内容类型筛选"
                        variant="chip"
                        size="sm"
                        isWrapped
                        value={selection.filter}
                        onChange={selection.setFilter}
                    />
                </AppMenu>
            </AppHeader>

            <AppContent isScrollable className="gap-2">
                <div className="flex items-center gap-2 px-1">
                    <Checkbox
                        checked={selection.isAllSelected}
                        aria-label="全选当前列表"
                        disabled={filteredItems.length === 0 || isBusy}
                        onCheckedChange={selection.toggleSelectAll}
                    />
                    <span className="text-muted-foreground text-xs">
                        {selection.isAllSelected ? '取消全选' : `全选（${String(filteredItems.length)}）`}
                    </span>
                    {selectedIds.length > 0 ? (
                        <span className="text-muted-foreground ml-auto text-xs">
                            {`已选 ${String(selectedIds.length)} 项`}
                        </span>
                    ) : null}
                </div>
                <TrashContent
                    status={status}
                    error={error}
                    items={filteredItems}
                    totalCount={items.length}
                    isBusy={isBusy}
                    selectedIds={selection.selectedSet}
                    isFiltered={selection.filter !== 'all'}
                    retentionHint={retentionHint}
                    onToggleSelect={selection.toggleSelect}
                    onRestore={(id) => void selection.restore([id])}
                    onPurge={(id) => void selection.purge([id])}
                    onClearFilter={() => selection.setFilter('all')}
                />
            </AppContent>

            {selectedIds.length > 0 ? (
                <AppFooter className="pt-2">
                    <TrashSelectionBar
                        selectedCount={selectedIds.length}
                        isBusy={isBusy}
                        onRestore={() => void selection.restore(selectedIds)}
                        onPurge={() => setIsBulkPurgeOpen(true)}
                    />
                </AppFooter>
            ) : null}

            <TrashDialogs
                isBulkPurgeOpen={isBulkPurgeOpen}
                isClearOpen={isClearOpen}
                selectedCount={selectedIds.length}
                clearTarget={clearCopy.target}
                clearCount={clearCount}
                isPurging={tracker.isPending('trash-purge')}
                isClearing={tracker.isPending('trash-clear')}
                onBulkPurgeOpenChange={bulkPurgeConfirm.onOpenChange}
                onClearOpenChange={clearConfirm.onOpenChange}
                onConfirmBulkPurge={handleConfirmBulkPurge}
                onConfirmClear={handleConfirmClear}
            />
        </AppPage>
    )
}
