/**
 * 回收站内容分派：按加载状态、失败、空集合与筛选空集选择提示或列表，自身不取数、不持有待处理状态。
 * 复用 Empty 承载加载与空态、Alert 承载失败提示、TrashItemRow 承载行；
 * 空态说明取 constants 的保留规则文案，与页头描述同源。
 * 关键约束：分支互斥且按 loading → error → 空 → 列表早返回；筛选后为空要给「查看全部」出口，
 * 不能与「回收站真的没有内容」共用同一句提示，否则用户会误以为内容已丢失。
 */
import { Trash2 } from 'lucide-react'
import { ItemGroup } from '@components/ui/item'
import type { TrashItem } from '@shared/types/trash'
import { toErrorDetail } from '@shared/utils/errorText'
import { Empty } from '@webview/blocks/Empty'
import { Alert } from '@webview/components/Alert'
import { Button } from '@webview/components/Button'
import { TrashItemRow } from './TrashItemRow'
import type { TrashStatus } from './types'
import type { JSX } from 'react'

interface TrashContentProps {
    status: TrashStatus
    error: string | null
    /** 已按当前类型筛选后的条目 */
    items: TrashItem[]
    /** 回收站全量条目数：用于区分「筛选后为空」与「整体为空」 */
    totalCount: number
    /** 有操作在途时禁用行内入口，避免并发清除同一批条目 */
    isBusy: boolean
    selectedIds: ReadonlySet<string>
    /** 当前是否处于类型筛选状态：决定空态文案与出口 */
    isFiltered: boolean
    /** 保留规则文案：由页面按宿主配置生成，与页头同源 */
    retentionHint: string
    onToggleSelect: (id: string) => void
    onRestore: (id: string) => void
    onPurge: (id: string) => void
    onClearFilter: () => void
}

export function TrashContent({
    status,
    error,
    items,
    totalCount,
    isBusy,
    selectedIds,
    isFiltered,
    retentionHint,
    onToggleSelect,
    onRestore,
    onPurge,
    onClearFilter,
}: TrashContentProps): JSX.Element {
    if (status === 'loading') {
        return <Empty title="正在读取回收站" isLoading className="border px-3 py-4" />
    }
    if (status === 'error') {
        return <Alert title="回收站读取失败" description={toErrorDetail(error)} variant="destructive" />
    }
    if (items.length === 0) {
        return isFiltered && totalCount > 0 ? (
            <Empty
                title="该类型下没有内容"
                description="回收站里还有其它类型的内容，切换筛选即可查看。"
                icon={Trash2}
                className="border px-3 py-4"
            >
                <Button variant="outline" onClick={onClearFilter}>
                    查看全部
                </Button>
            </Empty>
        ) : (
            <Empty title="回收站是空的" description={retentionHint} icon={Trash2} className="border px-3 py-4" />
        )
    }
    return (
        <ItemGroup className="has-data-[size=sm]:gap-0">
            {items.map((item) => (
                <TrashItemRow
                    key={item.id}
                    item={item}
                    isSelected={selectedIds.has(item.id)}
                    isBusy={isBusy}
                    onToggleSelect={() => onToggleSelect(item.id)}
                    onRestore={() => onRestore(item.id)}
                    onPurge={() => onPurge(item.id)}
                />
            ))}
        </ItemGroup>
    )
}
