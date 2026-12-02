/**
 * 回收站纯函数：条目展示文案拼装与选中集合收敛，供页面、行组件与选择 Hook 共用。
 * 复用 @shared/utils/format 的相对时间与 constants 的占位文案，不持有状态、不触达宿主。
 * 关键约束：无变化时返回原集合引用，调用方可直接 setState 而不触发无谓渲染；
 * 空标题与空操作人必须走占位文案，否则按钮可访问名与副标题会残缺。
 */
import { TRASH_KIND_LABELS } from '@shared/types/trash'
import type { TrashContentKind, TrashItem } from '@shared/types/trash'
import { formatRelativeTime } from '@shared/utils/format'
import { UNKNOWN_TRASH_OPERATOR, UNTITLED_TRASH_TITLE } from './constants'
import type { TrashFilter } from './types'

/** 清空动作的三份派生结果：按钮文案、确认目标与提交给宿主的类型 */
export interface TrashClearCopy {
    actionLabel: string
    target: string
    /** 'all' 时为 undefined，表示清空全部 */
    kind: TrashContentKind | undefined
}

/** 按当前筛选派生清空文案：按钮、确认弹窗与提交类型共用同一结果，避免三处各推一遍 */
export function readTrashClearCopy(filter: TrashFilter): TrashClearCopy {
    if (filter === 'all') {
        return { actionLabel: '清空回收站', target: '回收站', kind: undefined }
    }
    const label = TRASH_KIND_LABELS[filter]
    return { actionLabel: `清空${label}`, target: `「${label}」`, kind: filter }
}

/** 保留规则文案：0 天表示不自动清理，与宿主配置语义一致 */
export function readTrashRetentionHint(days: number): string {
    return days > 0
        ? `删除的内容先进入回收站，超过 ${String(days)} 天将自动彻底清除。`
        : '删除的内容先进入回收站，不会自动清理，需手动彻底删除。'
}

/** 条目标题：空标题回落到占位文案，保证恢复与删除入口的可访问名完整 */
export function readTrashItemTitle(item: TrashItem): string {
    return item.title.trim() === '' ? UNTITLED_TRASH_TITLE : item.title
}

/** 条目副标题：位置、操作人与相对时间按可用片段拼接，空片段不留下悬空分隔点 */
export function buildTrashItemSubtitle(item: TrashItem): string {
    const deletedAt = formatRelativeTime(item.deletedAt)
    const operator = item.deletedBy.trim() === '' ? UNKNOWN_TRASH_OPERATOR : item.deletedBy
    return [item.location, operator, deletedAt].filter((part) => part.length > 0).join(' · ')
}

/** 从选中集合剔除指定 id：恢复/删除只收敛成功项，失败项保留供原地重试 */
export function excludeIds(previous: string[], ids: Iterable<string>): string[] {
    const excluded = new Set(ids)
    const next = previous.filter((id) => !excluded.has(id))
    return next.length === previous.length ? previous : next
}
