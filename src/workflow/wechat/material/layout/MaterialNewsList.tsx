/**
 * 素材页图文分段：已进入永久素材的图文列表，以及打开、二维码与群发三个动作。
 * 复用约定：列表条目取 @components/ui/item，徽标取 blocks/Badge，状态文案与元信息取仪表盘 wechat/utils，
 * 动作图标取 lucide；回调由页面注入，本组件不持有请求状态。
 * 关键约束：群发只在素材库发起——本地草稿必须先上传到永久素材，列表里不存在「直接推送」的入口；
 * 未群发的图文没有公开地址，二维码按钮置灰并说明原因，避免点了才被宿主拒绝；
 * 已群发的图文不再提供群发（平台不允许重复群发），但保留打开与二维码；
 * 群发进行中用 publishingId 只禁用那一行，长列表里其余图文仍可浏览；
 * 搜索在页面完成，本组件靠 totalCount 与 keyword 区分「无素材」和「筛选没命中」。
 */
import { ExternalLink, QrCode, Send } from 'lucide-react'
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@components/ui/item'
import { Skeleton } from '@components/ui/skeleton'
import type { WechatNewsSummary } from '@shared/types/wechat'
import { isNewsPublished } from '@shared/utils/wechat'
import { Badge } from '@webview/blocks/Badge'
import { Empty } from '@webview/blocks/Empty'
import { Button } from '@webview/components/Button'
import { formatNewsMeta, readNewsTitle, type WechatListStatus } from '@webview/dashboard/wechat/utils'
import type { JSX } from 'react'
import { readMaterialNewsBadge } from '../utils'

/** 骨架占位 key：固定三条，够覆盖首屏 */
const SKELETON_KEYS = ['n0', 'n1', 'n2'] as const

interface MaterialNewsListProps {
    /** 已按关键词过滤的图文 */
    news: WechatNewsSummary[]
    /** 过滤前的总数：用于区分「没有素材」与「筛选没命中」 */
    totalCount: number
    /** 当前筛选关键词：无匹配时回显给用户 */
    keyword: string
    status: WechatListStatus
    error: string | null
    /** 正在群发的图文 id */
    publishingId: string | null
    onOpen: (news: WechatNewsSummary) => void
    onQrcode: (news: WechatNewsSummary) => void
    onPublish: (news: WechatNewsSummary) => void
    onRetry: () => void
}

export function MaterialNewsList({
    news,
    totalCount,
    keyword,
    status,
    error,
    publishingId,
    onOpen,
    onQrcode,
    onPublish,
    onRetry,
}: MaterialNewsListProps): JSX.Element {
    if (status === 'loading') {
        return (
            <div className="flex w-full flex-col gap-2">
                {SKELETON_KEYS.map((key) => (
                    <Skeleton key={key} className="h-16 w-full rounded-xl" />
                ))}
            </div>
        )
    }
    if (status === 'error') {
        return (
            <Empty title="图文素材加载失败" description={error ?? '请稍后重试'}>
                <Button variant="outline" onClick={onRetry}>
                    重试
                </Button>
            </Empty>
        )
    }
    if (totalCount === 0) {
        return (
            <Empty
                icon={Send}
                title="素材库还没有图文"
                description="到仪表盘的公众号图文页打开一份图文，用「上传到永久素材」把它送进素材库；上传成功的图文会出现在这里。"
            />
        )
    }
    if (news.length === 0) {
        return <p className="text-xs text-muted-foreground">{`没有匹配「${keyword}」的图文`}</p>
    }

    return (
        <div className="flex w-full flex-col gap-2">
            {news.map((item) => {
                const badge = readMaterialNewsBadge(item)
                const title = readNewsTitle(item)
                const isPublished = isNewsPublished(item)
                const isPublishing = publishingId === item.id
                return (
                    <Item key={item.id} variant="outline">
                        <ItemContent className="min-w-0">
                            <ItemTitle className="w-full">
                                <span className="block min-w-0 flex-1 truncate">{title}</span>
                            </ItemTitle>
                            <ItemDescription className="truncate text-xs">{formatNewsMeta(item)}</ItemDescription>
                        </ItemContent>
                        <ItemActions className="shrink-0">
                            <Badge variant={badge.variant}>{badge.label}</Badge>
                            <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`在内置浏览器预览《${title}》`}
                                tooltip="在内置浏览器预览"
                                disabled={isPublishing}
                                onClick={() => onOpen(item)}
                            >
                                <ExternalLink />
                            </Button>
                            <Button
                                size="icon"
                                variant="ghost"
                                aria-label={`《${title}》的二维码`}
                                tooltip={isPublished ? '二维码访问' : '群发成功后才有可扫码的文章地址'}
                                disabled={!isPublished || isPublishing}
                                onClick={() => onQrcode(item)}
                            >
                                <QrCode />
                            </Button>
                            <Button
                                size="icon"
                                variant="primary"
                                aria-label={`群发《${title}》`}
                                tooltip={isPublished ? '这篇图文已群发过，不能重复群发' : '群发（推送）'}
                                disabled={isPublished || isPublishing}
                                isLoading={isPublishing}
                                onClick={() => onPublish(item)}
                            >
                                <Send />
                            </Button>
                        </ItemActions>
                    </Item>
                )
            })}
        </div>
    )
}
