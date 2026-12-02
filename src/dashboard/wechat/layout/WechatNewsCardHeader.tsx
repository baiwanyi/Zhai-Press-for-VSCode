/**
 * 本地草稿图文卡片的头部：状态徽标、元信息，以及上传与图文操作入口。
 * 复用约定：槽位取 @components/ui 的 item，徽标取 blocks/Badge，按钮取 components/Button，菜单取 ui/dropdown-menu；
 * 状态文案与元信息取 wechat/utils，上传禁用口径取 shared/utils/wechat 的群发判定。
 * 关键约束：已群发的图文不能覆盖素材库内容；写操作在途同时禁用文章增删改入口；
 * 文章数达到上限时添加与导入一并禁用，避免用户点了才被宿主拒绝。
 */
import { CloudUpload, MoreHorizontal } from 'lucide-react'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import { ItemActions, ItemHeader } from '@components/ui/item'
import { WECHAT_NEWS_ARTICLE_LIMIT, type WechatNewsSummary } from '@shared/types/wechat'
import { isNewsPublished } from '@shared/utils/wechat'
import { Badge } from '@webview/blocks/Badge'
import { Button } from '@webview/components/Button'
import type { JSX } from 'react'
import { formatNewsMeta, readNewsTitle, WECHAT_NEWS_STATUS_LABELS, WECHAT_NEWS_STATUS_VARIANTS } from '../utils'

interface WechatNewsCardHeaderProps {
    news: WechatNewsSummary
    isBusy: boolean
    onAddArticle: (news: WechatNewsSummary) => void
    onImport: (news: WechatNewsSummary, sourceKind: 'note' | 'press') => void
    onRemoveNews: (news: WechatNewsSummary) => void
    onUploadNews: (news: WechatNewsSummary) => void
}

export function WechatNewsCardHeader({
    news,
    isBusy,
    onAddArticle,
    onImport,
    onRemoveNews,
    onUploadNews,
}: WechatNewsCardHeaderProps): JSX.Element {
    const isFull = news.articleCount >= WECHAT_NEWS_ARTICLE_LIMIT
    /** 已群发的图文不能覆盖素材库内容：平台侧已有同名内容，覆盖会让已发布文章与草稿脱节 */
    const isPublished = isNewsPublished(news)
    /** 上传入口的禁用条件：写操作在途、没有文章、或已经群发过 */
    const isUploadDisabled = isBusy || news.articleCount === 0 || isPublished
    /** 图标按钮的无障碍标签与提示：没有文字后由它承担动作说明 */
    const uploadLabel = news.status === 'uploaded' ? '更新永久素材' : '上传到永久素材'
    /** 文章增删改的共同禁用条件：写操作在途或篇数已满 */
    const shouldDisableArticleActions = isBusy || isFull

    return (
        <ItemHeader>
            <div className="flex min-w-0 items-center gap-2">
                <Badge variant={WECHAT_NEWS_STATUS_VARIANTS[news.status]}>
                    {WECHAT_NEWS_STATUS_LABELS[news.status]}
                </Badge>
                <div className="min-w-0 truncate text-xs">{formatNewsMeta(news)}</div>
            </div>
            <ItemActions className="shrink-0 gap-1">
                {/* 主操作直接外露：列表里最常用的动作就是把本地草稿送进素材库 */}
                <Button
                    size="icon"
                    variant="secondary"
                    aria-label={uploadLabel}
                    tooltip={isPublished ? '已群发，不可更新' : `${uploadLabel}`}
                    disabled={isUploadDisabled}
                    onClick={() => onUploadNews(news)}
                >
                    <CloudUpload className="size-3.5" />
                </Button>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`${readNewsTitle(news) || '这篇图文'} 的操作`}
                            tooltip="图文操作"
                            disabled={isBusy}
                        >
                            <MoreHorizontal />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem disabled={shouldDisableArticleActions} onSelect={() => onAddArticle(news)}>
                            添加文章
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={shouldDisableArticleActions}
                            onSelect={() => onImport(news, 'note')}
                        >
                            从笔记导入
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            disabled={shouldDisableArticleActions}
                            onSelect={() => onImport(news, 'press')}
                        >
                            从作品导入
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" disabled={isBusy} onSelect={() => onRemoveNews(news)}>
                            删除图文
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </ItemActions>
        </ItemHeader>
    )
}
