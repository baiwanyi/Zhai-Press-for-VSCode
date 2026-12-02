/**
 * 公众号图文页（#/wechat）：账号名、本地公众号文档列表、图文内文章的增删与导入。
 * 复用约定：外壳取 components/AppPage（页头由 layout/WechatPostHeader 承担），
 * 数据取 hooks/useWechatAccounts 与 hooks/useWechatNews，筛选分页取 useWechatNewsQuery，
 * 弹窗编排取 useWechatContentDialogs，
 * 弹窗状态由该 hook 持有，渲染统一交给 layout/WechatPostDialogs。
 * 关键约束：本页只做数据装配与布局，不承载筛选状态，也不拼装展示文案（口径在 wechat/utils）；
 * 这里管理的是本地草稿图文：上传到素材库后由素材库群发，本页因此不发起群发动作；
 * 工作流区的公众号感知只在本页成立：进入页面时同步模块并补齐宿主当前账号，菜单项因此归属到该公众号；
 * 本页从宿主已选账号定位，账号切换在工作流账号管理页完成；
 * 新建图文、添加文章与导入都不弹表单，宿主直接建目录/文件并打开编辑器；
 * 账号不存在（被删除）与图文列表读取失败都要给出可执行出口，不渲染空白页。
 */
import { Send } from 'lucide-react'
import { useCallback, useEffect, useMemo } from 'react'
import { Spinner } from '@components/ui/spinner'
import type { WechatArticleSummary, WechatNewsSummary } from '@shared/types/wechat'
import { readArticleCoverUri } from '@shared/utils/wechat'
import { Empty } from '@webview/blocks/Empty'
import { LoadMoreButton } from '@webview/blocks/LoadMoreButton'
import { LoadMoreSentinel } from '@webview/blocks/LoadMoreSentinel'
import { Alert } from '@webview/components/Alert'
import { AppContent, AppPage } from '@webview/components/AppPage'
import { Button } from '@webview/components/Button'
import { useScrollSentinel } from '@webview/hooks/useScrollSentinel'
import { useWechatAccounts } from './hooks/useWechatAccounts'
import { useWechatContentDialogs } from './hooks/useWechatContentDialogs'
import { useWechatModuleSync } from './hooks/useWechatModuleSync'
import { useWechatNews } from './hooks/useWechatNews'
import { useWechatNewsQuery } from './hooks/useWechatNewsQuery'
import { WechatNewsList } from './layout/WechatNewsList'
import { WechatPostDialogs } from './layout/WechatPostDialogs'
import { WechatPostHeader } from './layout/WechatPostHeader'
import { readDefaultArticleAuthor } from './utils'
import type { WechatNewsCardActions } from './layout/WechatNewsCard'
import type { JSX } from 'react'

interface DashboardWechatProps {
    /** 添加账号：跳转工作流「账号管理」分区 */
    onAddAccount: () => void
}

export function DashboardWechat({ onAddAccount }: DashboardWechatProps): JSX.Element {
    // 直接落到图文页（刷新、深链）时同样需要同步模块，否则侧栏不会出现公众号分区
    useWechatModuleSync()
    const { accounts, selectedId, selectAccount } = useWechatAccounts()

    /** 生效账号：宿主已选优先，未选时回落到第一个账号（列表是模块级的，不需要强依赖选择） */
    const effectiveAccountId = selectedId ?? accounts[0]?.id ?? null
    const account = useMemo(
        () => accounts.find((item) => item.id === effectiveAccountId) ?? null,
        [accounts, effectiveAccountId],
    )

    /**
     * 补齐宿主当前账号：工作流六分区的作用域来自 selectedId，进入图文页时若为空则用第一个账号补齐；
     * 已选定则跳过，避免重复写与重拉，账号切换由工作流账号管理页负责。
     */
    useEffect(() => {
        if (accounts.length === 0 || selectedId !== null) {
            return
        }
        const [first] = accounts
        if (first !== undefined) {
            void selectAccount(first.id)
        }
    }, [accounts, selectedId, selectAccount])

    const {
        news,
        status: newsStatus,
        error: newsError,
        isMutating: isNewsMutating,
        reload: reloadNews,
        createNews,
        removeNews,
        quickCreateArticle,
        openArticle,
        moveArticle,
        updateArticleMeta,
        readCoverSource,
        saveArticleCover,
        removeArticle,
        importArticle,
        publishDraft,
        publishProgress,
    } = useWechatNews(account?.id ?? '')

    const query = useWechatNewsQuery(news)
    // 图文是本地分批渲染、没有在途请求，哨兵只承担滚动续载，转圈恒为隐形占位
    const newsSentinelRef = useScrollSentinel({
        hasMore: query.hasMore,
        onLoadMore: query.loadMore,
        observeKey: query.renderNews.length,
    })
    const content = useWechatContentDialogs({ updateArticleMeta, saveArticleCover, removeArticle, removeNews })

    /** 作者默认值：账号设置优先，其次是列表里最近一篇填过作者的文章，取值口径在 wechat/utils */
    const defaultArticleAuthor = useMemo(() => readDefaultArticleAuthor(account, news), [account, news])

    /** 新建图文：宿主按默认命名直接建好目录，不弹表单 */
    const handleCreateNews = useCallback((): void => {
        void createNews()
    }, [createNews])

    /** 添加文章：宿主直接建 md 文件并打开编辑器，标题与封面等元信息随后在工作流面板设置 */
    const handleAddArticle = useCallback(
        (news: WechatNewsSummary): void => {
            void quickCreateArticle(news.id)
        },
        [quickCreateArticle],
    )

    /** 导入即进入二次编辑：源内容已复制成图文目录内的副本，直接打开该文件代替弹窗 */
    const handleImportArticle = useCallback(
        async (news: WechatNewsSummary, sourceKind: 'note' | 'press'): Promise<void> => {
            const detail = await importArticle(news.id, sourceKind)
            if (detail !== null) {
                await openArticle(detail.id)
            }
        },
        [importArticle, openArticle],
    )

    /** 打开文章：正文在图文目录的 md 里维护，点击文章行即打开该文档 */
    const handleOpenArticle = useCallback(
        (article: WechatArticleSummary): void => {
            void openArticle(article.id)
        },
        [openArticle],
    )

    /** 封面地址：只认当前渲染图文的取图结果，缺失项返回 undefined 由弹窗回落占位 */
    const coverUriOf = useCallback(
        (article: WechatArticleSummary): string | undefined => readArticleCoverUri(query.covers, article.coverPath),
        [query.covers],
    )

    /** 卡片动作统一装配后下发：列表与卡片只做透传，不再逐条声明回调 */
    const newsCardActions: WechatNewsCardActions = {
        addArticle: handleAddArticle,
        importArticle: (news, sourceKind) => void handleImportArticle(news, sourceKind),
        openArticle: handleOpenArticle,
        openArticleSetting: content.meta.open,
        pickCover: content.cover.open,
        moveArticle: (article, direction) => void moveArticle(article.id, direction),
        removeArticle: (_news, article) => content.articleRemove.request(article),
        removeNews: content.newsRemove.request,
        uploadNews: (news) => void publishDraft(news.id),
    }

    if (newsStatus === 'loading') {
        return <Empty title="正在读取本地公众号文档列表" isLoading />
    }

    if (newsStatus === 'error') {
        return (
            <Empty title="无法读取本地公众号文档列表" description={newsError ?? '请稍后重试'}>
                <Button variant="outline" onClick={() => void reloadNews()}>
                    重试
                </Button>
            </Empty>
        )
    }

    if (account === null) {
        return (
            <Empty
                title="还没有公众号账号"
                description="添加账号并填写账号别名后会同步至云开发服务器，随后就能在这里新建图文。"
                icon={Send}
            >
                <Button variant="primary" onClick={onAddAccount}>
                    添加账号
                </Button>
            </Empty>
        )
    }

    return (
        <>
            <AppPage>
                <WechatPostHeader
                    account={account}
                    keyword={query.keyword}
                    filter={query.filter}
                    sort={query.sort}
                    isCreateDisabled={isNewsMutating}
                    onKeywordChange={query.setKeyword}
                    onFilterChange={query.setFilter}
                    onSortChange={query.setSort}
                    onCreate={handleCreateNews}
                />
                <AppContent isScrollable>
                    {/* 上传阶段：宿主分阶段播报，动作结束后由 hook 清空 */}
                    {publishProgress !== null && (
                        <Alert
                            title={publishProgress.message}
                            icon={<Spinner className="size-3" aria-hidden />}
                            className="mb-2 shrink-0"
                        />
                    )}
                    <WechatNewsList
                        news={query.renderNews}
                        status={newsStatus}
                        error={newsError}
                        isBusy={isNewsMutating}
                        covers={query.covers}
                        isFiltered={query.filter !== 'all'}
                        onClearFilter={() => query.setFilter('all')}
                        onAdd={handleCreateNews}
                        onRetry={() => void reloadNews()}
                        actions={newsCardActions}
                    />
                    {query.hasMore ? <LoadMoreSentinel sentinelRef={newsSentinelRef} isLoading={false} /> : null}
                    {/* 哨兵负责滚动续载，按钮留作手动兜底 */}
                    {query.hasMore ? (
                        <LoadMoreButton
                            remaining={query.remaining}
                            onLoadMore={query.loadMore}
                            label={`加载更多（还有 ${String(query.remaining)} 个）`}
                            variant="ghost"
                            className="mt-2 w-full"
                        />
                    ) : null}
                </AppContent>
            </AppPage>

            <WechatPostDialogs
                content={content}
                defaultAuthor={defaultArticleAuthor}
                isBusy={isNewsMutating}
                coverUriOf={coverUriOf}
                onReadCoverSource={readCoverSource}
            />
        </>
    )
}
