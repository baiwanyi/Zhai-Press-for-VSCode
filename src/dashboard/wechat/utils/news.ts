/**
 * 公众号图文展示口径：显示名、状态文案与徽标变体、元信息、列表筛选排序。
 * 复用约定：相对时间取 shared/utils/format，筛选档位取 constants 的选项与收窄函数；
 * 状态文案与徽标变体的键与 shared/types/wechat 的图文状态同源。
 * 关键约束：图文没有标题，显示名一律取首篇文章标题；筛选排序先复制再排序，不改动宿主快照顺序；
 * 时间缺失时只展示篇数，不补占位文案。
 */
import type { WechatNewsStatus, WechatNewsSummary } from '@shared/types/wechat'
import { formatRelativeTime } from '@shared/utils/format'
import { isNewsPublished } from '@shared/utils/wechat'
import type { NewsFilter, NewsSort } from '../constants'

/** 数据加载状态：ready 表示已拿到快照，error 表示最近一次拉取失败 */
export type WechatListStatus = 'loading' | 'ready' | 'error'

/** 图文状态文案：只描述本地草稿与素材库这一段 */
export const WECHAT_NEWS_STATUS_LABELS: Readonly<Record<WechatNewsStatus, string>> = {
    draft: '草稿',
    uploaded: '已上传素材库',
    failed: '上传失败',
}

/** 图文徽标变体：与 shadcn badge 的变体名同源，避免各页面自选颜色 */
export const WECHAT_NEWS_STATUS_VARIANTS: Readonly<
    Record<WechatNewsStatus, 'default' | 'secondary' | 'destructive' | 'outline'>
> = {
    draft: 'outline',
    uploaded: 'secondary',
    failed: 'destructive',
}

/**
 * 图文显示名：图文本身没有标题，对外展示与检索一律取首篇文章标题。
 * 关键约束：没有任何文章时返回空串，由调用方决定该段文案是否省略。
 */
export function readNewsTitle(news: Pick<WechatNewsSummary, 'articles'>): string {
    const [first] = news.articles
    return first === undefined ? '' : first.title
}

/**
 * 图文元信息：篇数 + 时间。已群发的看群发时间，定时看计划时间，其余看更新时间。
 * 关键约束：时间缺失时只展示篇数，不补「未知」占位，避免列表里出现无信息量的文案。
 */
export function formatNewsMeta(news: WechatNewsSummary): string {
    const parts = [`${String(news.articleCount)} 篇`]
    if (isNewsPublished(news)) {
        parts.push(`群发于 ${formatRelativeTime(news.publishedAt)}`)
    } else if (news.scheduledAt !== undefined && news.scheduledAt.length > 0) {
        parts.push(`定时群发 ${formatRelativeTime(news.scheduledAt)}`)
    } else {
        parts.push(`更新于 ${formatRelativeTime(news.updatedAt)}`)
    }
    return parts.join(' · ')
}

/**
 * 按状态筛选并按选定字段倒序：群发时间档把未群发的排末尾，同档回落到更新时间。
 * 关键约束：先复制再排序，不改动宿主快照数组的顺序（列表与封面请求共用同一份快照）。
 */
export function filterAndSortNews(news: WechatNewsSummary[], filter: NewsFilter, sort: NewsSort): WechatNewsSummary[] {
    const filtered = filter === 'all' ? news : news.filter((news) => news.status === filter)
    return [...filtered].sort((left, right) => {
        if (sort === 'published') {
            const leftTime = left.publishedAt ?? ''
            const rightTime = right.publishedAt ?? ''
            if (leftTime !== rightTime) {
                return rightTime.localeCompare(leftTime)
            }
        }
        return right.updatedAt.localeCompare(left.updatedAt)
    })
}
