/**
 * 图文列表的筛选、排序与分页渲染：把「筛状态 → 排序 → 截断渲染 → 取封面」串成一条数据链。
 * 复用约定：筛选档位取 ../constants，排序实现取 ../utils 的 filterAndSortNews，
 * 封面地址由 useWechatNewsCovers 按渲染结果请求，只为可见图文取图。
 * 关键约束：切换筛选/排序刻意不重置渲染上限——沿用当前上限只是多渲染几个卡片，
 * 而在 effect 里同步 setState 会多一轮渲染，代价更明显；
 * 列表与封面共用同一份切片结果，口径不得两处各切一次。
 */
import { useMemo, useState } from 'react'
import type { WechatNewsSummary } from '@shared/types/wechat'
import { useRenderLimit } from '@webview/hooks/useRenderLimit'
import { useWechatNewsCovers } from '@webview/hooks/useWechatNewsCovers'
import type { NewsFilter, NewsSort } from '../constants'
import { filterAndSortNews } from '../utils'

/** 分批渲染步长：图文多时先渲染 20 个，点「加载更多」再追加，避免一次挂载全部卡片 */
const NEWS_RENDER_STEP = 20

export interface WechatNewsQueryState {
    filter: NewsFilter
    sort: NewsSort
    setFilter: (value: NewsFilter) => void
    setSort: (value: NewsSort) => void
    /** 筛选排序后的全量结果：页脚计数与「加载更多」依赖它 */
    visibleNews: WechatNewsSummary[]
    /** 实际渲染的图文：列表与封面请求都只认这一份切片 */
    renderNews: WechatNewsSummary[]
    /** 封面路径 → Webview 地址，缺失项由卡片回落占位图 */
    covers: Record<string, string>
    hasMore: boolean
    /** 仍未渲染的图文数 */
    remaining: number
    loadMore: () => void
}

export function useWechatNewsQuery(news: WechatNewsSummary[]): WechatNewsQueryState {
    const [filter, setFilter] = useState<NewsFilter>('all')
    const [sort, setSort] = useState<NewsSort>('updated')

    const visibleNews = useMemo(() => filterAndSortNews(news, filter, sort), [filter, news, sort])
    const { limit, hasMore, remaining, loadMore } = useRenderLimit(visibleNews.length, NEWS_RENDER_STEP)
    const renderNews = useMemo(() => visibleNews.slice(0, limit), [limit, visibleNews])
    const covers = useWechatNewsCovers(renderNews)

    return {
        filter,
        sort,
        setFilter,
        setSort,
        visibleNews,
        renderNews,
        covers,
        hasMore,
        remaining,
        loadMore,
    }
}
