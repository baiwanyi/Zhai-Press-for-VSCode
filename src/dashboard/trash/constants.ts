/**
 * 回收站页的共享常量：类型筛选项、类型图标与展示占位文案。
 * 复用约定：类型与标签取 @shared/types/trash，页面与条目标签同源，避免两处各写一份类型名。
 * 关键约束：筛选值 'all' 不参与接口请求，只在页面内过滤；保留规则文案由 utils 按天数生成。
 */
import { BookOpen, FileText, FolderTree, Newspaper } from 'lucide-react'
import { TRASH_KIND_LABELS, TRASH_KINDS } from '@shared/types/trash'
import type { TrashContentKind } from '@shared/types/trash'
import type { TrashFilter } from './types'
import type { ReactNode } from 'react'

/** 空标题兜底：空标题既不便于辨认，也会让操作按钮的可访问名残缺 */
export const UNTITLED_TRASH_TITLE = '未命名内容'

/** 操作人缺失时的占位：旧记录没有记录操作人 */
export const UNKNOWN_TRASH_OPERATOR = '未知操作人'

/** 类型图标：列表徽标按内容类型取用；筛选标签只用文字，避免窄侧栏拥挤 */
export const TRASH_KIND_ICONS: Record<TrashContentKind, (props: { className?: string }) => ReactNode> = {
    note: FileText,
    wechatArticle: Newspaper,
    pressProject: BookOpen,
    pressVolume: FolderTree,
    pressChapter: FileText,
}

/** 类型筛选项：全部在前，其后按契约中的类型顺序 */
export const TRASH_FILTERS: readonly { value: TrashFilter; label: string }[] = [
    { value: 'all', label: '全部' },
    ...TRASH_KINDS.map((kind) => ({ value: kind, label: TRASH_KIND_LABELS[kind] })),
]
