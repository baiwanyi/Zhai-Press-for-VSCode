/**
 * 公众号图文列表的筛选与排序口径：选项文案与入参收窄同源，页面、hooks 与后续分区共用。
 * 复用约定：筛选值只认本文件登记的档位，收窄用查找返回而非类型断言，非法值回落默认档。
 * 关键约束：新增档位只改这一处，避免「选项里有、收窄里缺」导致用户选择被静默忽略；
 * 本文件只导出常量与纯函数，不含组件与请求，便于被任意展示层引用。
 */

/** 状态筛选：与图文状态同源，全部之外只留这三档 */
export type NewsFilter = 'all' | 'draft' | 'uploaded' | 'failed'

/** 排序方式：最近更新或上传时间，后者把未上传的排在末尾 */
export type NewsSort = 'updated' | 'published'

/** 文章调序方向：顺序号即图文内文章的排列顺序 */
export type ArticleDirection = 'up' | 'down'

/** 筛选选项与文案 */
export const FILTER_OPTIONS: readonly { value: NewsFilter; label: string }[] = [
    { value: 'all', label: '全部状态' },
    { value: 'draft', label: '草稿' },
    { value: 'uploaded', label: '已上传素材库' },
    { value: 'failed', label: '上传失败' },
]

/** 排序选项与文案 */
export const SORT_OPTIONS: readonly { value: NewsSort; label: string }[] = [
    { value: 'updated', label: '最近更新' },
    { value: 'published', label: '群发时间' },
]

/** 收窄筛选回传值：非法值回落到「全部」，避免把任意字符串当成筛选条件 */
export function readNewsFilter(value: string): NewsFilter {
    return FILTER_OPTIONS.find((item) => item.value === value)?.value ?? 'all'
}

/** 收窄排序回传值：只认「群发时间」，其余一律按最近更新 */
export function readNewsSort(value: string): NewsSort {
    return value === 'published' ? 'published' : 'updated'
}
