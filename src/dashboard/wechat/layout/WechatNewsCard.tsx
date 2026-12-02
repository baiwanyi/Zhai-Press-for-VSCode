/**
 * 本地草稿图文卡片：状态徽标、图文操作菜单，以及图文内按篇数分档的文章区。
 * 复用 @components/ui 的 item 槽位、badge 与 dropdown-menu，图文与文章的展示口径取 wechat/utils，
 * 封面图复用 components/Image（缺失或加载失败自带占位）。
 * 关键约束：图文没有标题，卡片只展示文章标题、篇数与时间，用户靠封面与文章辨认；
 * 这里是本地草稿，正文与封面都只落在本地目录；必须先「上传到永久素材」进入素材库，
 * 再由素材库发起群发，因此卡片不提供群发入口，避免本地草稿被直接推送；
 * 上传入口只在标题行外露一处，不在菜单里重复提供；已群发的图文禁用——覆盖素材库内容会让已发布文章与草稿脱节；
 * 文章区固定以第一篇为主图（2.35:1），默认只展示首篇，其余文章收在子列表（1:1 缩略图）里，两处都不显示序号；
 * 有其余文章时列表下方显示展开/收起按钮，无更多文章时按钮不渲染；收起状态保留 DOM 以做平滑动画；
 * 文章行点击直接打开图文目录里的 md 文件，正文只在编辑器里维护；
 * 封面图（首篇主图与子列表缩略图）点击即打开封面弹窗，选图与裁剪的结果落到图文目录 images/；
 * 标题、摘要与留言开关在工作流面板的上传分区逐篇设置，卡片只展示这些结果并负责调序与删除；
 * 删除会连同图文目录里的 md 一起删掉（宿主优先移入回收站），第一篇删掉后其余文章按序号顺延顶上；
 * 文章数达到上限时，菜单里的添加与导入同时禁用，避免用户点了才被宿主拒绝。
 */
'use client'

import { cn } from 'cn'
import { Item, ItemGroup } from '@components/ui/item'
import type { WechatArticleSummary, WechatNewsSummary } from '@shared/types/wechat'
import { readArticleCoverUri } from '@shared/utils/wechat'
import { CollapseToggleButton } from '@webview/components/CollapseToggleButton'
import { WechatNewsArticleFeature } from './WechatNewsArticleFeature'
import { WechatNewsArticleRow } from './WechatNewsArticleRow'
import { WechatNewsCardHeader } from './WechatNewsCardHeader'
import type { ArticleDirection } from '../constants'
import type { JSX } from 'react'
import { useArticleExpansion } from '../hooks/useArticleExpansion'

export interface WechatNewsCardActions {
    addArticle: (news: WechatNewsSummary) => void
    importArticle: (news: WechatNewsSummary, sourceKind: 'note' | 'press') => void
    /** 打开正文文件：正文在图文目录的 md 里维护，卡片不承载编辑 */
    openArticle: (article: WechatArticleSummary) => void
    /** 文章设置：作者、摘要与留言开关，走 wechat/article/meta */
    openArticleSetting: (article: WechatArticleSummary) => void
    /** 点击封面图：结果由页面保存到图文目录 images/ */
    pickCover: (article: WechatArticleSummary) => void
    /** 顺序号即素材库图文里的排列顺序 */
    moveArticle: (article: WechatArticleSummary, direction: ArticleDirection) => void
    removeArticle: (news: WechatNewsSummary, article: WechatArticleSummary) => void
    removeNews: (news: WechatNewsSummary) => void
    /** 把本地草稿渲染成图文并写入公众号草稿箱 */
    uploadNews: (news: WechatNewsSummary) => void
}

interface WechatNewsCardProps {
    news: WechatNewsSummary
    /** 文章封面在 Webview 里的地址：键为文章里的 coverPath，缺失时该篇显示占位图 */
    covers: Record<string, string>
    /** 写操作进行中：菜单项整体禁用，避免并发写导致序号错乱 */
    isBusy: boolean
    actions: WechatNewsCardActions
}

/**
 * 本地草稿图文的其余文章列表：默认折叠，仅展开后显示子文章行与收起按钮。
 * 复用约定：槽位取 @components/ui 的 item，封面取 components/Image，行元信息取 wechat/utils；
 * 调序方向取 constants 的共享类型，封面 URI 由调用方统一解析后传入。
 * 关键约束：展开态与当时篇数同存，篇数变化后立即重置，避免删后加回沿用旧展开态；
 * 收起时保留 DOM 做平滑动画，但以 inert 与 aria-hidden 阻断隐藏内容的交互与朗读；
 * 写操作进行中封面与标题均禁用，避免打开已被移动或删除的正文文件。
 */
interface WechatNewsRestArticleListProps {
    news: WechatNewsSummary
    articles: WechatArticleSummary[]
    isBusy: boolean
    /** 封面 URI 的解析口径与首篇一致：缺失或转换失败时由 Image 渲染占位 */
    getCoverUri: (article: WechatArticleSummary) => string | undefined
    onOpenArticle: (article: WechatArticleSummary) => void
    onOpenArticleSetting: (article: WechatArticleSummary) => void
    onPickCover: (article: WechatArticleSummary) => void
    onMoveArticle: (article: WechatArticleSummary, direction: ArticleDirection) => void
    onRemoveArticle: (news: WechatNewsSummary, article: WechatArticleSummary) => void
}

function WechatNewsRestArticleList({
    news,
    articles,
    isBusy,
    getCoverUri,
    onOpenArticle,
    onOpenArticleSetting,
    onPickCover,
    onMoveArticle,
    onRemoveArticle,
}: WechatNewsRestArticleListProps): JSX.Element {
    const { isExpanded, toggle, containerId } = useArticleExpansion(articles.length)

    return (
        <>
            <div
                id={containerId}
                aria-hidden={isExpanded ? undefined : true}
                inert={!isExpanded}
                className={cn(
                    'grid transition-all duration-300 ease-in-out motion-reduce:transition-none',
                    isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                )}
            >
                <div className="min-h-0 overflow-hidden">
                    <ItemGroup>
                        {articles.map((article, index) => (
                            <WechatNewsArticleRow
                                key={article.id}
                                news={news}
                                article={article}
                                coverUri={getCoverUri(article)}
                                isBusy={isBusy}
                                isFirst={false}
                                isLast={index === articles.length - 1}
                                onOpenArticle={onOpenArticle}
                                onOpenArticleSetting={onOpenArticleSetting}
                                onPickCover={onPickCover}
                                onMoveArticle={onMoveArticle}
                                onRemoveArticle={onRemoveArticle}
                            />
                        ))}
                    </ItemGroup>
                </div>
            </div>
            <CollapseToggleButton
                variant="outline"
                size="sm"
                className="min-h-9 w-full shrink-0 justify-center gap-1.5 rounded-lg border-dashed bg-muted/30 text-xs hover:border-solid hover:bg-accent hover:text-accent-foreground active:bg-accent/80 sm:w-auto sm:self-start"
                isExpanded={isExpanded}
                expandedLabel="收起"
                collapsedLabel="展开全部"
                controlsId={containerId}
                onClick={toggle}
            />
        </>
    )
}

export function WechatNewsCard({
    news,
    covers,
    isBusy,
    actions: {
        addArticle,
        importArticle,
        openArticle,
        openArticleSetting,
        pickCover,
        moveArticle,
        removeArticle,
        removeNews,
        uploadNews,
    },
}: WechatNewsCardProps): JSX.Element {
    const [firstArticle] = news.articles
    const restArticles = news.articles.slice(1)
    /** 取某篇文章的封面地址：封面路径缺失或转换失败时交给 Image 渲染占位 */
    const coverOf = (article: WechatArticleSummary): string | undefined =>
        readArticleCoverUri(covers, article.coverPath)

    return (
        <Item variant="outline" className="flex-col items-stretch gap-2 p-3">
            <WechatNewsCardHeader
                news={news}
                isBusy={isBusy}
                onAddArticle={addArticle}
                onImport={importArticle}
                onRemoveNews={removeNews}
                onUploadNews={uploadNews}
            />

            {firstArticle === undefined ? (
                <p className="rounded-lg border border-dashed px-2 py-3 text-center text-xs text-muted-foreground">
                    这篇图文还没有文章：添加文章会直接新建 md 文档，也可以从笔记或作品导入。
                </p>
            ) : (
                <WechatNewsArticleFeature
                    news={news}
                    article={firstArticle}
                    coverUri={coverOf(firstArticle)}
                    isBusy={isBusy}
                    onOpenArticle={openArticle}
                    onOpenArticleSetting={openArticleSetting}
                    onPickCover={pickCover}
                    onMoveArticle={moveArticle}
                    onRemoveArticle={removeArticle}
                />
            )}

            {restArticles.length > 0 && (
                <WechatNewsRestArticleList
                    news={news}
                    articles={restArticles}
                    isBusy={isBusy}
                    getCoverUri={coverOf}
                    onOpenArticle={openArticle}
                    onOpenArticleSetting={openArticleSetting}
                    onPickCover={pickCover}
                    onMoveArticle={moveArticle}
                    onRemoveArticle={removeArticle}
                />
            )}

            {news.errorHint !== undefined && news.errorHint.length > 0 && (
                <p className="text-xs text-destructive">{news.errorHint}</p>
            )}
        </Item>
    )
}
