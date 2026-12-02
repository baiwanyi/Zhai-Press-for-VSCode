/**
 * 回收站选择状态：类型筛选、多选集合与恢复/彻底删除后的选中收敛。
 * 复用 utils 的 excludeIds 与 @shared/types/trash 的标签类型；动作函数与在途态由页面注入。
 * 关键约束：切换类型必须清空选中，避免批量操作误伤刚切走类型的条目；
 * 恢复与删除只剔除成功项，失败项保留供原地重试；
 * restore / purge 回传动作结果，批量确认由页面据结果决定是否关闭弹窗。
 */
'use client'

import { useCallback, useMemo, useState } from 'react'
import type { TrashItem, TrashPurgeResult, TrashRestoreResult } from '@shared/types/trash'
import type { TrashFilter } from '../types'
import { excludeIds } from '../utils'

interface UseTrashSelectionOptions {
    /** 回收站全量条目：筛选在此 Hook 内完成 */
    items: TrashItem[]
    restoreTrash: (ids: string[]) => Promise<TrashRestoreResult | null>
    purgeTrash: (ids: string[]) => Promise<TrashPurgeResult | null>
}

export interface TrashSelectionState {
    filter: TrashFilter
    filteredItems: TrashItem[]
    selectedIds: string[]
    selectedSet: ReadonlySet<string>
    isAllSelected: boolean
    setFilter: (value: TrashFilter) => void
    toggleSelect: (id: string) => void
    toggleSelectAll: () => void
    restore: (ids: string[]) => Promise<TrashRestoreResult | null>
    purge: (ids: string[]) => Promise<TrashPurgeResult | null>
    clearSelection: () => void
}

export function useTrashSelection({
    items,
    restoreTrash,
    purgeTrash,
}: UseTrashSelectionOptions): TrashSelectionState {
    const [filter, setFilterState] = useState<TrashFilter>('all')
    const [selectedIds, setSelectedIds] = useState<string[]>([])

    const filteredItems = useMemo(
        () => (filter === 'all' ? items : items.filter((item) => item.kind === filter)),
        [filter, items],
    )
    const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
    const isAllSelected = filteredItems.length > 0 && filteredItems.every((item) => selectedSet.has(item.id))

    /** 切换类型：选中集合随之清空，避免批量操作跨类型误伤 */
    const setFilter = useCallback((value: TrashFilter): void => {
        setFilterState(value)
        setSelectedIds([])
    }, [])

    const toggleSelect = useCallback((id: string): void => {
        setSelectedIds((previous) =>
            previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
        )
    }, [])

    const toggleSelectAll = useCallback((): void => {
        setSelectedIds(isAllSelected ? [] : filteredItems.map((item) => item.id))
    }, [filteredItems, isAllSelected])

    const restore = useCallback(
        async (ids: string[]): Promise<TrashRestoreResult | null> => {
            const result = await restoreTrash(ids)
            if (result !== null) {
                setSelectedIds((previous) => excludeIds(previous, result.restored.map((entry) => entry.id)))
            }
            return result
        },
        [restoreTrash],
    )

    const purge = useCallback(
        async (ids: string[]): Promise<TrashPurgeResult | null> => {
            const result = await purgeTrash(ids)
            if (result !== null) {
                setSelectedIds((previous) => excludeIds(previous, result.purgedIds))
            }
            return result
        },
        [purgeTrash],
    )

    const clearSelection = useCallback((): void => {
        setSelectedIds([])
    }, [])

    return {
        filter,
        filteredItems,
        selectedIds,
        selectedSet,
        isAllSelected,
        setFilter,
        toggleSelect,
        toggleSelectAll,
        restore,
        purge,
        clearSelection,
    }
}
