/**
 * 公众号账号页（#/wechat/{accountId}）：账号名与状态、本地草稿图文列表、图文内文章的增删与导入。
 * 复用约定：外壳取 components/AppPage（页头/页脚由 layout/WechatPostHeader、WechatPostFooter 承担），
 * 数据取 hooks/useWechatAccounts 与 hooks/useWechatNews，筛选分页取 useWechatNewsQuery，
 * 弹窗编排取 useWechatContentDialogs / useWechatAccountDialogs，
 * 弹窗状态由本页与 hooks 持有，渲染统一交给 layout/WechatPostDialogs。
 * 关键约束：本页只做数据装配与布局，不承载筛选状态，也不拼装展示文案（口径在 wechat/utils）；
 * 这里管理的是本地草稿图文：上传到素材库后由素材库群发，本页因此不发起群发动作；
 * 工作流区的公众号感知只在本页成立：按路径 accountId 设置宿主当前账号，菜单项因此归属到该公众号；
 * 本页按 accountId 从账号快照中定位，切换账号由路由外壳重新挂载（key 为 accountId）；
 * 新建图文、添加文章与导入都不弹表单，宿主直接建目录/文件并打开编辑器；
 * 账号不存在（被删除或 hash 手改）与账号读取失败都要给出可执行出口，不渲染空白页。
 */
import { Send } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Spinner } from '@components/ui/spinner'
import type { WechatAccountSummary, WechatArticleSummary, WechatNewsSummary } from '@shared/types/wechat'
import { Empty } from '@webview/blocks/Empty'
import { LoadMoreButton } from '@webview/blocks/LoadMoreButton'
import { LoadMoreSentinel } from '@webview/blocks/LoadMoreSentinel'
import { Alert } from '@webview/components/Alert'
import { AppContent, AppPage } from '@webview/components/AppPage'
import { Button } from '@webview/components/Button'
import { useScrollSentinel } from '@webview/hooks/useScrollSentinel'
import { useWechatAccountDialogs } from './hooks/useWechatAccountDialogs'
import { useWechatAccounts } from './hooks/useWechatAccounts'
import { useWechatContentDialogs } from './hooks/useWechatContentDialogs'
import { useWechatModuleSync } from './hooks/useWechatModuleSync'
import { useWechatNews } from './hooks/useWechatNews'
import { useWechatNewsQuery } from './hooks/useWechatNewsQuery'
import { WechatNewsList } from './layout/WechatNewsList'
import { WechatPostDialogs } from './layout/WechatPostDialogs'
import { WechatPostFooter } from './layout/WechatPostFooter'
import { WechatPostHeader } from './layout/WechatPostHeader'
import { formatAccountMeta, formatAccountStatusHint, readDefaultArticleAuthor, WECHAT_STATUS_LABELS } from './utils'
import type { JSX } from 'react'

interface DashboardWechatPostProps {
    /** 当前账号 id：由路由外壳下发，来自 #/wechat/{accountId} */
    accountId: string
    /** 账号被删除后的出口：由路由外壳下发，回到账号列表 */
    onRemoved: () => void
}

export function DashboardWechatPost({ accountId, onRemoved }: DashboardWechatPostProps): JSX.Element {
    // 直接落到账号页（刷新、深链）时同样需要同步模块，否则侧栏不会出现公众号分区
    useWechatModuleSync()
    const {
        accounts,
        status: accountStatus,
        error: accountError,
        isMutating: isAccountMutating,
        selectedId,
        reload: reloadAccounts,
        updateAccount,
        saveCredentials,
        removeAccount,
        testAccount,
        selectAccount,
    } = useWechatAccounts()

    const account = useMemo(() => accounts.find((item) => item.id === accountId) ?? null, [accountId, accounts])

    /**
     * 按路径设置宿主当前账号：工作流六分区的作用域来自 selectedId，深链或刷新进入账号页时
     * 它可能仍指向上一个账号或为空，必须在账号页按路径纠正；已一致则跳过，避免重复写与重拉。
     * 账号不在快照中时（被删除或手改链接）不写宿主，避免选定态指向无效账号。
     */
    useEffect(() => {
        if (accountStatus === 'ready' && account !== null && selectedId !== accountId) {
            void selectAccount(accountId)
        }
    }, [account, accountId, accountStatus, selectedId, selectAccount])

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
        openBackend,
    } = useWechatNews(accountId)

    const query = useWechatNewsQuery(news)
    // 图文是本地分批渲染、没有在途请求，哨兵只承担滚动续载，转圈恒为隐形占位
    const newsSentinelRef = useScrollSentinel({
        hasMore: query.hasMore,
        onLoadMore: query.loadMore,
        observeKey: query.renderNews.length,
    })
    const content = useWechatContentDialogs({ updateArticleMeta, saveArticleCover, removeArticle, removeNews })
    const accountDialogs = useWechatAccountDialogs({
        accountId,
        onRemoved,
        updateAccount,
        saveCredentials,
        removeAccount,
    })
    /** 关注二维码目标账号：非 null 即打开弹窗，切换账号由路由外壳重挂载本页 */
    const [qrcodeAccount, setQrcodeAccount] = useState<WechatAccountSummary | null>(null)
    const closeQrcode = useCallback((): void => {
        setQrcodeAccount(null)
    }, [])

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
        (article: WechatArticleSummary): string | undefined =>
            article.coverPath === undefined ? undefined : query.covers[article.coverPath],
        [query.covers],
    )

    if (accountStatus === 'loading') {
        return <Empty title="正在读取账号" isLoading />
    }

    if (accountStatus === 'error') {
        return (
            <Empty title="无法读取账号" description={accountError ?? '请稍后重试'}>
                <Button variant="outline" onClick={() => void reloadAccounts()}>
                    重试
                </Button>
                <Button variant="ghost" onClick={onRemoved}>
                    返回账号列表
                </Button>
            </Empty>
        )
    }

    if (account === null) {
        return (
            <Empty title="找不到该公众号账号" description="账号可能已被删除，或链接里的标识不完整。" icon={Send}>
                <Button variant="outline" onClick={onRemoved}>
                    返回账号列表
                </Button>
            </Empty>
        )
    }

    const statusText =
        account.status === 'connected'
            ? formatAccountMeta(account)
            : `${WECHAT_STATUS_LABELS[account.status]} · ${formatAccountStatusHint(account)}`

    return (
        <>
            <AppPage>
                <WechatPostHeader
                    account={account}
                    statusText={statusText}
                    filter={query.filter}
                    sort={query.sort}
                    onFilterChange={query.setFilter}
                    onSortChange={query.setSort}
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
                        onAddArticle={handleAddArticle}
                        onImport={(news, sourceKind) => void handleImportArticle(news, sourceKind)}
                        onOpenArticle={handleOpenArticle}
                        onOpenArticleSetting={content.meta.open}
                        onPickCover={content.cover.open}
                        onMoveArticle={(article, direction) => void moveArticle(article.id, direction)}
                        onRemoveArticle={(news, article) => content.articleRemove.request(article)}
                        onRemoveNews={content.newsRemove.request}
                        onUploadNews={(news) => void publishDraft(news.id)}
                        onOpenBackend={() => void openBackend()}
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
                <WechatPostFooter
                    account={account}
                    isBusy={isNewsMutating}
                    isAccountBusy={isAccountMutating}
                    onOpenAccountSettings={accountDialogs.edit.open}
                    onOpenCredentials={accountDialogs.credentials.open}
                    onTestAccount={() => void testAccount(accountId)}
                    onShowQrcode={() => setQrcodeAccount(account)}
                    onOpenAccountRemove={accountDialogs.remove.open}
                    onCreateNews={handleCreateNews}
                />
            </AppPage>

            <WechatPostDialogs
                content={content}
                accountDialogs={accountDialogs}
                account={account}
                defaultAuthor={defaultArticleAuthor}
                isBusy={isNewsMutating}
                isAccountBusy={isAccountMutating}
                coverUriOf={coverUriOf}
                onReadCoverSource={readCoverSource}
                qrcodeAccount={qrcodeAccount}
                onQrcodeClose={closeQrcode}
            />
        </>
    )
}
