/**
 * 留言数据：已群发图文 → 文章 → 留言列表，以及回复、加精、删除三个写操作。
 * 复用约定：图文读 wechat/news，留言读 wechat/comment/list（网络抖动重试一次），写操作走 comment/{reply,mark,remove}。
 * 关键约束：默认选中首个已群发图文的首篇；未群发时没有群发消息标识，不可选；
 * 写后按已加载范围重拉并去重，重拉失败保留成功结果但明确提示；
 * 各请求按序号丢弃迟到响应，续载用同步锁防双入口并发；
 * 写操作的忙状态按留言 id 标记，避免一条留言的提交禁用整页；
 * 已加载列表与总数镜像到 ref 以稳定回调链。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
    WechatCommentArticleRequest,
    WechatCommentArticleResult,
    WechatCommentListRequest,
    WechatCommentListResult,
    WechatCommentMarkRequest,
    WechatCommentRemoveRequest,
    WechatCommentReplyRequest,
    WechatCommentSummary,
    WechatCommentSwitchRequest,
    WechatCommentSwitchResult,
    WechatNewsSummary,
    WechatNewsRequest,
} from '@shared/types/wechat'
import { WECHAT_COMMENT_PAGE_SIZE } from '@shared/types/wechat'
import { WECHAT_METHODS } from '@shared/types/wechatMethods'
import { request } from '@shared/utils/bridge'
import { toErrorText } from '@shared/utils/errorText'
import { isNewsPublished } from '@shared/utils/wechat'
import { toastError, toastSuccess } from '@webview/components/Toast'

/** 写后重拉的最大页数：多拉一页的收益递减，超过这个量宁可保留截断也不让一次点击连发多请求 */
const REFRESH_MAX_PAGES = 3

/** 列表读取的重试间隔：只对只读请求重试一次，写操作不做自动重试以免重复副作用 */
const LIST_RETRY_DELAY_MS = 300

/** 合并两页留言并按 id 去重：总数变化时 offset 可能错位，重复项会让 React key 冲突 */
function mergeComments(current: WechatCommentSummary[], incoming: WechatCommentSummary[]): WechatCommentSummary[] {
    const seen = new Set(current.map((comment) => comment.id))
    return [...current, ...incoming.filter((comment) => !seen.has(comment.id))]
}

/** 只有已群发且有文章的图文才有留言可查：useMemo 与 loadNews 共用，避免两处口径漂移 */
function selectViewableNews(news: WechatNewsSummary[]): WechatNewsSummary[] {
    return news.filter((news) => isNewsPublished(news) && news.articles.length > 0)
}

export interface WechatCommentsState {
    /** 可作为留言筛选对象的图文：仅已群发且有文章 */
    news: WechatNewsSummary[]
    selectedNewsId: string | null
    selectedSortIndex: number
    comments: WechatCommentSummary[]
    total: number
    status: 'loading' | 'ready' | 'error'
    error: string | null
    isMutating: boolean
    /** 正在写操作的留言 id：null 表示没有或无法定位到具体条目 */
    mutatingCommentId: number | null
    /** 是否正在追加下一页：只标续载，首屏与写操作后的重拉不计入 */
    isLoadingMore: boolean
    selectNews: (newsId: string) => void
    selectArticle: (sortIndex: number) => void
    reload: () => Promise<void>
    loadMore: () => Promise<void>
    reply: (commentId: number, content: string) => Promise<boolean>
    mark: (commentId: number, elected: boolean) => Promise<boolean>
    remove: (commentId: number) => Promise<boolean>
    /** 打开/关闭当前文章的评论：成功后同步本地文章状态，开关不需要重拉留言 */
    switchComment: (enabled: boolean) => Promise<boolean>
    /** 打开当前文章的原文：链路由宿主从库中取并校验域名，前端不持有地址 */
    openArticle: () => Promise<boolean>
}

export function useWechatComments(accountId: string): WechatCommentsState {
    const [allNews, setAllNews] = useState<WechatNewsSummary[]>([])
    const [selectedNewsId, setSelectedNewsId] = useState<string | null>(null)
    const [selectedSortIndex, setSelectedSortIndex] = useState(1)
    const [comments, setComments] = useState<WechatCommentSummary[]>([])
    const [total, setTotal] = useState(0)
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
    const [error, setError] = useState<string | null>(null)
    const [isMutating, setIsMutating] = useState(false)
    const [mutatingCommentId, setMutatingCommentId] = useState<number | null>(null)
    const [isLoadingMore, setIsLoadingMore] = useState(false)

    // 请求序号：切换图文/文章与写后重拉会让在途响应失效，避免旧数据覆盖新视图
    const commentsReloadIdRef = useRef(0)
    const newsReloadIdRef = useRef(0)
    // 已加载列表与总数的镜像：让 refreshLoaded / loadMore 不随分页状态重建
    const commentsRef = useRef<WechatCommentSummary[]>([])
    const totalRef = useRef(0)
    // 同步锁：哨兵与手动按钮是两条入口，state 更新滞后会放行两次并发续载
    const isLoadingMoreRef = useRef(false)

    /** 只有已群发且有文章的图文才有留言可查 */
    const news = useMemo(() => selectViewableNews(allNews), [allNews])

    // 卸载时让在途请求全部失效，避免组件销毁后仍写入状态
    useEffect(
        () => (): void => {
            commentsReloadIdRef.current += 1
            newsReloadIdRef.current += 1
        },
        [],
    )

    // 首次拿到图文后补默认选中；刷新后旧图文被删除时也要重选，否则会用失效 id 请求并卡在错误态
    useEffect(() => {
        if (news.length === 0) {
            return
        }
        if (selectedNewsId !== null) {
            if (news.some((news) => news.id === selectedNewsId)) {
                return
            }
            setSelectedNewsId(null)
            setSelectedSortIndex(1)
            return
        }
        const [first] = news
        if (first !== undefined) {
            setSelectedNewsId(first.id)
            setSelectedSortIndex(first.articles[0]?.sortIndex ?? 1)
        }
    }, [news, selectedNewsId])

    /** 单页请求：不落状态，由 loadComments（首屏/续载）与 refreshLoaded（写后重拉）各自决定如何合并 */
    const fetchPage = useCallback(
        async (offset: number): Promise<WechatCommentListResult> => {
            if (selectedNewsId === null) {
                return { comments: [], total: 0 }
            }
            const payload: WechatCommentListRequest = {
                accountId,
                newsId: selectedNewsId,
                sortIndex: selectedSortIndex,
                offset,
            }
            const send = (): Promise<WechatCommentListResult> =>
                request<WechatCommentListResult>(WECHAT_METHODS.commentList, payload, 60_000)
            try {
                return await send()
            } catch {
                // 只读请求对网络抖动重试一次；写操作不在这里重试，避免重复副作用
                await new Promise<void>((resolve) => setTimeout(resolve, LIST_RETRY_DELAY_MS))
                return send()
            }
        },
        [accountId, selectedNewsId, selectedSortIndex],
    )

    const loadComments = useCallback(
        async (offset: number): Promise<void> => {
            if (selectedNewsId === null) {
                commentsRef.current = []
                totalRef.current = 0
                setComments([])
                setTotal(0)
                setStatus('ready')
                return
            }
            const reloadId = ++commentsReloadIdRef.current
            try {
                const result = await fetchPage(offset)
                if (reloadId !== commentsReloadIdRef.current) {
                    return
                }
                const merged = offset === 0 ? result.comments : mergeComments(commentsRef.current, result.comments)
                commentsRef.current = merged
                totalRef.current = result.total
                setComments(merged)
                setTotal(result.total)
                setStatus('ready')
                setError(null)
            } catch (cause) {
                if (reloadId !== commentsReloadIdRef.current) {
                    return
                }
                setStatus('error')
                setError(toErrorText(cause))
            }
        },
        [fetchPage, selectedNewsId],
    )

    /**
     * 写操作后的重拉：覆盖当前已加载范围，避免回复一次就整页跳回第一条。
     * 关键约束：最多连续拉 REFRESH_MAX_PAGES 页，超出部分宁可截断也不无限续拉；
     * 返回刷新是否成功，写操作成功但刷新失败时由调用方给出「请手动刷新」提示，
     * 不把已经成功的写操作改写成失败；每页返回后都校验序号，切换文章时立即丢弃剩余页。
     */
    const refreshLoaded = useCallback(async (): Promise<boolean> => {
        if (selectedNewsId === null) {
            return true
        }
        const reloadId = ++commentsReloadIdRef.current
        const pageCount = Math.min(
            REFRESH_MAX_PAGES,
            Math.max(1, Math.ceil(Math.max(commentsRef.current.length, 1) / WECHAT_COMMENT_PAGE_SIZE)),
        )
        try {
            let merged: WechatCommentSummary[] = []
            let latestTotal = totalRef.current
            for (let page = 0; page < pageCount; page += 1) {
                const result = await fetchPage(merged.length)
                if (reloadId !== commentsReloadIdRef.current) {
                    return true
                }
                merged = mergeComments(merged, result.comments)
                latestTotal = result.total
                if (result.comments.length === 0) {
                    break
                }
            }
            commentsRef.current = merged
            totalRef.current = latestTotal
            setComments(merged)
            setTotal(latestTotal)
            setStatus('ready')
            setError(null)
            return true
        } catch (cause) {
            if (reloadId !== commentsReloadIdRef.current) {
                return true
            }
            setStatus('error')
            setError(toErrorText(cause))
            return false
        }
    }, [fetchPage, selectedNewsId])

    /** 只拉图文列表：与留言分开，避免切换文章时重复请求图文 */
    const loadNews = useCallback(async (): Promise<void> => {
        const reloadId = ++newsReloadIdRef.current
        const payload: WechatNewsRequest = { accountId }
        try {
            const next = await request<WechatNewsSummary[]>(WECHAT_METHODS.news, payload)
            if (reloadId !== newsReloadIdRef.current) {
                return
            }
            const nextNews = Array.isArray(next) ? next : []
            setAllNews(nextNews)
            // 没有可查看图文时选中 effect 与留言 effect 都会提前返回，loadComments 永不执行；
            // 必须在这里收尾 loading 并清空旧选中态，否则骨架屏永久不退、旧数据也会残留。
            if (selectViewableNews(nextNews).length === 0) {
                commentsRef.current = []
                totalRef.current = 0
                setComments([])
                setTotal(0)
                setSelectedNewsId(null)
                setSelectedSortIndex(1)
                setStatus('ready')
                setError(null)
            }
        } catch (cause) {
            if (reloadId !== newsReloadIdRef.current) {
                return
            }
            setStatus('error')
            setError(toErrorText(cause))
        }
    }, [accountId])

    // 进入页面或账号切换时拉图文
    useEffect(() => {
        void loadNews()
    }, [loadNews])

    // 选中图文或文章变化时重载首页留言
    useEffect(() => {
        if (selectedNewsId === null) {
            return
        }
        void loadComments(0)
    }, [loadComments, selectedNewsId])

    const reload = useCallback(async (): Promise<void> => {
        setStatus('loading')
        await loadNews()
        await loadComments(0)
    }, [loadComments, loadNews])

    const selectNews = useCallback(
        (newsId: string): void => {
            setSelectedNewsId(newsId)
            const target = news.find((item) => item.id === newsId)
            setSelectedSortIndex(target?.articles[0]?.sortIndex ?? 1)
        },
        [news],
    )

    const selectArticle = useCallback((sortIndex: number): void => {
        setSelectedSortIndex(sortIndex)
    }, [])

    const loadMore = useCallback(async (): Promise<void> => {
        if (isLoadingMoreRef.current || commentsRef.current.length >= totalRef.current) {
            return
        }
        isLoadingMoreRef.current = true
        setIsLoadingMore(true)
        try {
            await loadComments(commentsRef.current.length)
        } finally {
            isLoadingMoreRef.current = false
            setIsLoadingMore(false)
        }
    }, [loadComments])

    /** 写操作的公共骨架：校验选中项、按条置忙、调用、按已加载范围刷新并反馈刷新结果 */
    const runWrite = useCallback(
        async (action: () => Promise<unknown>, successText: string, commentId: number | null): Promise<boolean> => {
            if (selectedNewsId === null) {
                return false
            }
            setIsMutating(true)
            setMutatingCommentId(commentId)
            let isSucceeded = false
            try {
                await action()
                isSucceeded = true
                const isRefreshed = await refreshLoaded()
                toastSuccess(isRefreshed ? successText : `${successText}，但列表刷新失败，请手动刷新`)
            } catch (cause) {
                toastError(cause)
            } finally {
                setIsMutating(false)
                setMutatingCommentId(null)
            }
            return isSucceeded
        },
        [refreshLoaded, selectedNewsId],
    )

    const reply = useCallback(
        async (commentId: number, content: string): Promise<boolean> => {
            if (selectedNewsId === null) {
                return false
            }
            const payload: WechatCommentReplyRequest = {
                accountId,
                newsId: selectedNewsId,
                sortIndex: selectedSortIndex,
                commentId,
                content,
            }
            return runWrite(() => request(WECHAT_METHODS.commentReply, payload, 30_000), '回复成功', commentId)
        },
        [accountId, runWrite, selectedNewsId, selectedSortIndex],
    )

    const mark = useCallback(
        async (commentId: number, elected: boolean): Promise<boolean> => {
            if (selectedNewsId === null) {
                return false
            }
            const payload: WechatCommentMarkRequest = {
                accountId,
                newsId: selectedNewsId,
                sortIndex: selectedSortIndex,
                commentId,
                elected,
            }
            return runWrite(
                () => request(WECHAT_METHODS.commentMark, payload, 30_000),
                elected ? '已设为精选' : '已取消精选',
                commentId,
            )
        },
        [accountId, runWrite, selectedNewsId, selectedSortIndex],
    )

    const remove = useCallback(
        async (commentId: number): Promise<boolean> => {
            if (selectedNewsId === null) {
                return false
            }
            const payload: WechatCommentRemoveRequest = {
                accountId,
                newsId: selectedNewsId,
                sortIndex: selectedSortIndex,
                commentId,
            }
            return runWrite(() => request(WECHAT_METHODS.commentRemove, payload, 30_000), '留言已删除', commentId)
        },
        [accountId, runWrite, selectedNewsId, selectedSortIndex],
    )

    /**
     * 打开/关闭当前文章的评论：平台无状态查询接口，成功后按返回的 enabled 更新本地文章，
     * 开关状态即取这个字段，因此不需要重拉留言列表；失败只提示，不动本地状态。
     */
    const switchComment = useCallback(
        async (enabled: boolean): Promise<boolean> => {
            if (selectedNewsId === null) {
                return false
            }
            const payload: WechatCommentSwitchRequest = {
                accountId,
                newsId: selectedNewsId,
                sortIndex: selectedSortIndex,
                enabled,
            }
            setIsMutating(true)
            try {
                const result = await request<WechatCommentSwitchResult>(WECHAT_METHODS.commentSwitch, payload, 30_000)
                setAllNews((previous) =>
                    previous.map((news) =>
                        news.id === selectedNewsId
                            ? {
                                  ...news,
                                  articles: news.articles.map((article) =>
                                      article.sortIndex === selectedSortIndex
                                          ? { ...article, allowComment: result.enabled }
                                          : article,
                                  ),
                              }
                            : news,
                    ),
                )
                const actionText = result.enabled ? '已打开评论' : '已关闭评论'
                toastSuccess(result.localSyncFailed ? `${actionText}，但本地同步失败，请刷新页面` : actionText)
                return true
            } catch (cause) {
                toastError(cause)
                return false
            } finally {
                setIsMutating(false)
            }
        },
        [accountId, selectedNewsId, selectedSortIndex],
    )

    /**
     * 打开原文：只传账号与图文，地址由宿主取库并校验域名后在 VS Code 内置浏览器打开。
     * 关键约束：失败用 toast 提示而不是改写列表状态——打开链接失败与留言数据无关。
     */
    const openArticle = useCallback(async (): Promise<boolean> => {
        if (selectedNewsId === null) {
            return false
        }
        const payload: WechatCommentArticleRequest = { accountId, newsId: selectedNewsId }
        try {
            await request<WechatCommentArticleResult>(WECHAT_METHODS.commentArticle, payload)
            return true
        } catch (cause) {
            toastError(cause)
            return false
        }
    }, [accountId, selectedNewsId])

    return {
        news,
        selectedNewsId,
        selectedSortIndex,
        comments,
        total,
        status,
        error,
        isMutating,
        mutatingCommentId,
        isLoadingMore,
        selectNews,
        selectArticle,
        reload,
        loadMore,
        reply,
        mark,
        remove,
        switchComment,
        openArticle,
    }
}
