/**
 * 图文列表的搜索、筛选、排序与分页渲染：把「关键词 → 筛状态 → 排序 → 截断渲染 → 取封面」串成一条链。
 * 复用约定：筛选档位取 ../constants，排序实现取 ../utils 的 filterAndSortNews，
 * 关键词只在本地匹配（图文标题与文章标题），不发请求；封面由 useWechatNewsCovers 只为可见图文取图。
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

/** 关键词匹配：图文标题或任一文章标题包含即命中，忽略大小写与首尾空白 */
function matchesKeyword(news: WechatNewsSummary, keyword: string): boolean {
    const needle = keyword.trim().toLowerCase()
    if (needle.length === 0) {
        return true
    }
    if (news.title.toLowerCase().includes(needle)) {
        return true
    }
    return news.articles.some((article) => article.title.toLowerCase().includes(needle))
}

/** 分批渲染步长：图文多时先渲染 20 个，点「加载更多」再追加，避免一次挂载全部卡片 */
const NEWS_RENDER_STEP = 20

export interface WechatNewsQueryState {
    filter: NewsFilter
    sort: NewsSort
    /** 搜索关键词：本地过滤图文标题与文章标题 */
    keyword: string
    setFilter: (value: NewsFilter) => void
    setSort: (value: NewsSort) => void
    setKeyword: (value: string) => void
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
    const [keyword, setKeyword] = useState('')

    const visibleNews = useMemo(
        () => filterAndSortNews(news, filter, sort).filter((item) => matchesKeyword(item, keyword)),
        [filter, keyword, news, sort],
    )
    const { limit, hasMore, remaining, loadMore } = useRenderLimit(visibleNews.length, NEWS_RENDER_STEP)
    const renderNews = useMemo(() => visibleNews.slice(0, limit), [limit, visibleNews])
    const covers = useWechatNewsCovers(renderNews)

    return {
        filter,
        sort,
        keyword,
        setFilter,
        setSort,
        setKeyword,
        visibleNews,
        renderNews,
        covers,
        hasMore,
        remaining,
        loadMore,
    }
}
