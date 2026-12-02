/**
 * 图文内文章行：首篇大图与其余篇缩略图共用封面、标题、元信息与行内菜单。
 * 复用约定：槽位取 @components/ui/item，封面取 components/Image，元信息取 wechat/utils；
 * 菜单取 layout/WechatNewsArticleMenu，调序方向取 constants 的共享类型。
 * 关键约束：首篇以 2.35:1 大图直出、不可上移，其余篇用 1:1 缩略图且写操作时禁用标题；
 * 两处封面点击都只在非写操作状态生效，避免打开已被移动或删除的正文文件。
 */
import { cn } from 'cn'
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from '@components/ui/item'
import type { WechatArticleSummary, WechatNewsSummary } from '@shared/types/wechat'
import { Image } from '@webview/components/Image'
import { WechatNewsArticleMenu } from './WechatNewsArticleMenu'
import type { ArticleDirection } from '../constants'
import type { JSX } from 'react'
import { formatArticleMeta } from '../utils'

interface WechatNewsArticleRowProps {
    news: WechatNewsSummary
    article: WechatArticleSummary
    coverUri?: string
    isBusy: boolean
    isFirst: boolean
    isLast: boolean
    className?: string
    onOpenArticle: (article: WechatArticleSummary) => void
    onOpenArticleSetting: (article: WechatArticleSummary) => void
    onPickCover: (article: WechatArticleSummary) => void
    onMoveArticle: (article: WechatArticleSummary, direction: ArticleDirection) => void
    onRemoveArticle: (news: WechatNewsSummary, article: WechatArticleSummary) => void
}

export function WechatNewsArticleRow({
    news,
    article,
    coverUri,
    isBusy,
    isFirst,
    isLast,
    className,
    onOpenArticle,
    onOpenArticleSetting,
    onPickCover,
    onMoveArticle,
    onRemoveArticle,
}: WechatNewsArticleRowProps): JSX.Element {
    const coverButton = (
        <button
            type="button"
            className={cn(
                'block cursor-pointer focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed',
                isFirst ? 'w-full rounded-lg' : 'size-full',
            )}
            aria-label={`设置《${article.title}》的封面`}
            title="点击更换封面"
            disabled={isBusy}
            onClick={() => onPickCover(article)}
        >
            <Image
                src={coverUri}
                alt={article.title}
                aspect={isFirst ? '2.35/1' : 'square'}
                className={isFirst ? 'h-auto w-full rounded-lg bg-muted/40' : undefined}
            />
        </button>
    )

    return (
        <Item variant="muted" className={className}>
            {isFirst ? coverButton : <ItemMedia variant="image">{coverButton}</ItemMedia>}
            <ItemContent className="min-w-0">
                <ItemTitle className="w-full">
                    <button
                        type="button"
                        className="block min-w-0 flex-1 truncate text-left disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isFirst ? undefined : isBusy}
                        onClick={() => onOpenArticle(article)}
                    >
                        {article.title}
                    </button>
                </ItemTitle>
                <ItemDescription className="truncate text-xs">{formatArticleMeta(article)}</ItemDescription>
            </ItemContent>
            <ItemActions className="shrink-0 gap-1">
                <WechatNewsArticleMenu
                    news={news}
                    article={article}
                    isFirst={isFirst}
                    isLast={isLast}
                    isBusy={isBusy}
                    onOpenArticle={onOpenArticle}
                    onOpenArticleSetting={onOpenArticleSetting}
                    onMoveArticle={onMoveArticle}
                    onRemoveArticle={onRemoveArticle}
                />
            </ItemActions>
        </Item>
    )
}
