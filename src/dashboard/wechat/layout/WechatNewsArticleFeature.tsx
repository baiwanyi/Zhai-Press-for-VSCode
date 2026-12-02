/**
 * 本地草稿图文的首篇卡片：2.35:1 主图位与文章标题、元信息及行内菜单，封面点击即换图与裁剪。
 * 复用约定：槽位取 @components/ui 的 item，封面取 components/Image，文案口径取 wechat/utils；
 * 菜单取 layout/WechatNewsArticleMenu，调序方向取 constants 的共享类型。
 * 关键约束：首篇不能再上移，仅图文只有一篇时才是最后一篇；写操作进行中封面与菜单均禁用；
 * 这里展示的是尚未上传素材库的本地草稿，卡片本身不承担推送动作。
 */
import type { WechatArticleSummary, WechatNewsSummary } from '@shared/types/wechat'
import { WechatNewsArticleRow } from './WechatNewsArticleRow'
import type { ArticleDirection } from '../constants'
import type { JSX } from 'react'

interface WechatNewsArticleFeatureProps {
    news: WechatNewsSummary
    article: WechatArticleSummary
    coverUri?: string
    isBusy: boolean
    onOpenArticle: (article: WechatArticleSummary) => void
    onOpenArticleSetting: (article: WechatArticleSummary) => void
    onPickCover: (article: WechatArticleSummary) => void
    onMoveArticle: (article: WechatArticleSummary, direction: ArticleDirection) => void
    onRemoveArticle: (news: WechatNewsSummary, article: WechatArticleSummary) => void
}

export function WechatNewsArticleFeature({
    news,
    article,
    coverUri,
    isBusy,
    onOpenArticle,
    onOpenArticleSetting,
    onPickCover,
    onMoveArticle,
    onRemoveArticle,
}: WechatNewsArticleFeatureProps): JSX.Element {
    return (
        <WechatNewsArticleRow
            news={news}
            article={article}
            coverUri={coverUri}
            isBusy={isBusy}
            isFirst
            isLast={news.articles.length === 1}
            className="gap-2"
            onOpenArticle={onOpenArticle}
            onOpenArticleSetting={onOpenArticleSetting}
            onPickCover={onPickCover}
            onMoveArticle={onMoveArticle}
            onRemoveArticle={onRemoveArticle}
        />
    )
}
