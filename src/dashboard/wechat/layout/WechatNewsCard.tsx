/**
 * 本地草稿图文卡片：状态徽标、图文操作菜单，以及图文内按篇数分档的文章区。
 * 复用 @components/ui 的 item 槽位、badge 与 dropdown-menu，图文与文章的展示口径取 wechat/utils，
 * 封面图复用 components/Image（缺失或加载失败自带占位）。
 * 关键约束：图文标题不在卡片上展示（新建即默认命名，用户靠封面与文章辨认），只作为无障碍标签保留；
 * 这里是本地草稿，正文与封面都只落在本地目录；必须先上传到公众号素材库（草稿箱），
 * 再由素材库发起群发，因此卡片不提供群发入口，上传后的推送动作交给公众号后台；
 * 文章区固定以第一篇为主图（2.35:1），第 2 篇起进子列表（1:1 缩略图），两处都不显示序号；
 * 文章行点击直接打开图文目录里的 md 文件，正文只在编辑器里维护；
 * 封面图（首篇主图与子列表缩略图）点击即打开封面弹窗，选图与裁剪的结果落到图文目录 images/；
 * 标题、摘要与留言开关在工作流面板的上传分区逐篇设置，卡片只展示这些结果并负责调序与删除；
 * 删除会连同图文目录里的 md 一起删掉（宿主优先移入回收站），第一篇删掉后其余文章按序号顺延顶上；
 * 文章数达到上限时，菜单里的添加与导入同时禁用，避免用户点了才被宿主拒绝。
 */
import { MoreHorizontal } from 'lucide-react'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import {
    Item,
    ItemActions,
    ItemContent,
    ItemDescription,
    ItemGroup,
    ItemHeader,
    ItemMedia,
    ItemTitle,
} from '@components/ui/item'
import { WECHAT_NEWS_ARTICLE_LIMIT, type WechatArticleSummary, type WechatNewsSummary } from '@shared/types/wechat'
import { Badge } from '@webview/blocks/Badge'
import { Button } from '@webview/components/Button'
import { Image } from '@webview/components/Image'
import { WechatNewsArticleFeature } from './WechatNewsArticleFeature'
import { WechatNewsArticleMenu } from './WechatNewsArticleMenu'
import type { ArticleDirection } from '../constants'
import type { JSX } from 'react'
import { formatArticleMeta, formatNewsMeta, WECHAT_NEWS_STATUS_LABELS, WECHAT_NEWS_STATUS_VARIANTS } from '../utils'

interface WechatNewsCardProps {
    news: WechatNewsSummary
    /** 文章封面在 Webview 里的地址：键为文章里的 coverPath，缺失时该篇显示占位图 */
    covers: Record<string, string>
    /** 写操作进行中：菜单项整体禁用，避免并发写导致序号错乱 */
    isBusy: boolean
    onAddArticle: (news: WechatNewsSummary) => void
    onImport: (news: WechatNewsSummary, sourceKind: 'note' | 'press') => void
    /** 打开正文文件：卡片不再承载正文编辑 */
    onOpenArticle: (article: WechatArticleSummary) => void
    /** 文章设置：作者、摘要与留言开关，走 wechat/article/meta */
    onOpenArticleSetting: (article: WechatArticleSummary) => void
    /** 点击封面图：打开选图与裁剪弹窗，结果由页面保存到图文目录 images/ */
    onPickCover: (article: WechatArticleSummary) => void
    /** 上移 / 下移一篇：顺序号即素材库图文里的排列顺序 */
    onMoveArticle: (article: WechatArticleSummary, direction: ArticleDirection) => void
    onRemoveArticle: (news: WechatNewsSummary, article: WechatArticleSummary) => void
    onRemoveNews: (news: WechatNewsSummary) => void
    /** 上传到素材库：把本地草稿渲染成图文并写入公众号草稿箱 */
    onUploadNews: (news: WechatNewsSummary) => void
    /** 打开公众号后台：上传后到素材库里预览与群发，宿主用 VS Code 内置浏览器打开 */
    onOpenBackend: () => void
}

export function WechatNewsCard({
    news,
    covers,
    isBusy,
    onAddArticle,
    onImport,
    onOpenArticle,
    onOpenArticleSetting,
    onPickCover,
    onMoveArticle,
    onRemoveArticle,
    onRemoveNews,
    onUploadNews,
    onOpenBackend,
}: WechatNewsCardProps): JSX.Element {
    const isFull = news.articleCount >= WECHAT_NEWS_ARTICLE_LIMIT
    /** 素材库入口只在已经上传过的图文上开放：没有 media_id 时后台也找不到这份图文 */
    const canOpenBackend = news.status === 'uploaded'
    const [firstArticle] = news.articles
    const restArticles = news.articles.slice(1)
    /** 取某篇文章的封面地址：封面路径缺失或转换失败时交给 Image 渲染占位 */
    const coverOf = (article: WechatArticleSummary): string | undefined => {
        const coverPath = article.coverPath
        return coverPath === undefined ? undefined : covers[coverPath]
    }

    return (
        <Item variant="outline" className="flex-col items-stretch gap-2 p-3">
            <ItemHeader>
                <div className="flex min-w-0 items-center gap-2">
                    <Badge variant={WECHAT_NEWS_STATUS_VARIANTS[news.status]}>
                        {WECHAT_NEWS_STATUS_LABELS[news.status]}
                    </Badge>
                    <div className="min-w-0 truncate text-xs">{formatNewsMeta(news)}</div>
                </div>
                <ItemActions className="shrink-0 gap-1">
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`${news.title} 的操作`}
                                tooltip="图文操作"
                                disabled={isBusy}
                            >
                                <MoreHorizontal />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem disabled={isBusy || isFull} onSelect={() => onAddArticle(news)}>
                                添加文章
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={isBusy || isFull} onSelect={() => onImport(news, 'note')}>
                                从笔记导入
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={isBusy || isFull} onSelect={() => onImport(news, 'press')}>
                                从作品导入
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                disabled={isBusy || news.articleCount === 0}
                                onSelect={() => onUploadNews(news)}
                            >
                                {news.status === 'uploaded' ? '更新素材库图文' : '上传到素材库'}
                            </DropdownMenuItem>
                            <DropdownMenuItem disabled={isBusy || !canOpenBackend} onSelect={onOpenBackend}>
                                到素材库群发
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                variant="destructive"
                                disabled={isBusy}
                                onSelect={() => onRemoveNews(news)}
                            >
                                删除图文
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </ItemActions>
            </ItemHeader>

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
                    onOpenArticle={onOpenArticle}
                    onOpenArticleSetting={onOpenArticleSetting}
                    onPickCover={onPickCover}
                    onMoveArticle={onMoveArticle}
                    onRemoveArticle={onRemoveArticle}
                />
            )}

            {restArticles.length > 0 && (
                <ItemGroup>
                    {restArticles.map((article, index) => (
                        <Item key={article.id} variant="muted">
                            <ItemMedia variant="image">
                                <button
                                    type="button"
                                    className="block size-full cursor-pointer focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed"
                                    aria-label={`设置《${article.title}》的封面`}
                                    title="点击更换封面"
                                    disabled={isBusy}
                                    onClick={() => onPickCover(article)}
                                >
                                    <Image src={coverOf(article)} alt={article.title} aspect="square" />
                                </button>
                            </ItemMedia>
                            <ItemContent className="min-w-0">
                                <ItemTitle className="w-full">
                                    <button
                                        type="button"
                                        className="block min-w-0 flex-1 truncate text-left"
                                        onClick={() => onOpenArticle(article)}
                                    >
                                        {article.title}
                                    </button>
                                </ItemTitle>
                                <ItemDescription className="truncate text-xs">
                                    {formatArticleMeta(article)}
                                </ItemDescription>
                            </ItemContent>
                            <ItemActions className="shrink-0 gap-1">
                                <WechatNewsArticleMenu
                                    news={news}
                                    article={article}
                                    isFirst={false}
                                    isLast={index === restArticles.length - 1}
                                    isBusy={isBusy}
                                    onOpenArticle={onOpenArticle}
                                    onOpenArticleSetting={onOpenArticleSetting}
                                    onMoveArticle={onMoveArticle}
                                    onRemoveArticle={onRemoveArticle}
                                />
                            </ItemActions>
                        </Item>
                    ))}
                </ItemGroup>
            )}

            {news.errorHint !== undefined && news.errorHint.length > 0 && (
                <p className="text-xs text-destructive">{news.errorHint}</p>
            )}
        </Item>
    )
}
