/**
 * 本地草稿图文列表区块：按加载状态分派，加载中给骨架、失败给重试、无数据给引导、有数据给图文卡片。
 * 复用 @components/ui 的 skeleton、业务公共层的 Empty 与 wechat 的 WechatNewsCard。
 * 关键约束：列表收的是本地草稿图文，推送不在本区块发起——先上传素材库，再去素材库群发；
 * 筛选与排序由页面持有（结果经 props 传入），本组件不再二次过滤，避免两处口径；
 * 空态区分「列表为空」与「筛选后为空」：前者引导建图文，后者只提供清除筛选的入口；
 * 骨架条数与卡片同高，等待期间列表不塌陷。
 */
import { Send } from 'lucide-react'
import { ItemGroup } from '@components/ui/item'
import { Skeleton } from '@components/ui/skeleton'
import type { WechatArticleSummary, WechatNewsSummary } from '@shared/types/wechat'
import { Empty } from '@webview/blocks/Empty'
import { Button } from '@webview/components/Button'
import { WechatNewsCard } from './WechatNewsCard'
import type { WechatListStatus } from '../utils'
import type { JSX } from 'react'

/** 骨架占位 key：固定两条，够覆盖首屏 */
const SKELETON_KEYS = ['i0', 'i1'] as const

interface WechatNewsListProps {
    news: WechatNewsSummary[]
    status: WechatListStatus
    error: string | null
    isBusy: boolean
    /** 文章封面在 Webview 里的地址：键为文章里的封面路径 */
    covers: Record<string, string>
    /** 是否处于筛选态：筛选后为空时给出「清除筛选」而不是「新建图文」 */
    isFiltered: boolean
    onClearFilter: () => void
    onAdd: () => void
    onRetry: () => void
    onAddArticle: (news: WechatNewsSummary) => void
    onImport: (news: WechatNewsSummary, sourceKind: 'note' | 'press') => void
    /** 打开正文文件：正文在图文目录的 md 里维护，列表不承载编辑 */
    onOpenArticle: (article: WechatArticleSummary) => void
    /** 文章设置：作者、摘要与留言开关 */
    onOpenArticleSetting: (article: WechatArticleSummary) => void
    /** 点击封面图：打开选图与裁剪弹窗 */
    onPickCover: (article: WechatArticleSummary) => void
    /** 上移 / 下移一篇：顺序号即素材库图文里的排列顺序 */
    onMoveArticle: (article: WechatArticleSummary, direction: 'up' | 'down') => void
    onRemoveArticle: (news: WechatNewsSummary, article: WechatArticleSummary) => void
    onRemoveNews: (news: WechatNewsSummary) => void
    /** 上传到素材库：本地草稿渲染成图文写入公众号草稿箱 */
    onUploadNews: (news: WechatNewsSummary) => void
    onOpenBackend: () => void
}

export function WechatNewsList({
    news,
    status,
    error,
    isBusy,
    covers,
    isFiltered,
    onClearFilter,
    onAdd,
    onRetry,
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
}: WechatNewsListProps): JSX.Element {
    if (status === 'loading') {
        return <NewsSkeleton />
    }

    if (status === 'error') {
        return (
            <Empty title="图文列表加载失败" description={error ?? '请稍后重试'}>
                <Button variant="outline" onClick={onRetry}>
                    重试
                </Button>
            </Empty>
        )
    }

    if (news.length === 0) {
        if (isFiltered) {
            return (
                <Empty title="没有符合筛选的图文" description="换个状态看看，或清除筛选回到全部图文。">
                    <Button variant="outline" onClick={onClearFilter}>
                        清除筛选
                    </Button>
                </Empty>
            )
        }
        return (
            <Empty
                title="还没有草稿图文"
                description="一篇图文可放 1~8 篇文章，正文写成本地 md 文档。上传到公众号素材库后，再到素材库里群发。"
                icon={Send}
            >
                <Button disabled={isBusy} onClick={onAdd}>
                    新建图文
                </Button>
            </Empty>
        )
    }

    return (
        <ItemGroup className="gap-3">
            {news.map((news) => (
                <WechatNewsCard
                    key={news.id}
                    news={news}
                    covers={covers}
                    isBusy={isBusy}
                    onAddArticle={onAddArticle}
                    onImport={onImport}
                    onOpenArticle={onOpenArticle}
                    onOpenArticleSetting={onOpenArticleSetting}
                    onPickCover={onPickCover}
                    onMoveArticle={onMoveArticle}
                    onRemoveArticle={onRemoveArticle}
                    onRemoveNews={onRemoveNews}
                    onUploadNews={onUploadNews}
                    onOpenBackend={onOpenBackend}
                />
            ))}
        </ItemGroup>
    )
}

/** 加载骨架：与图文卡片同高 */
function NewsSkeleton(): JSX.Element {
    return (
        <div className="flex w-full flex-col gap-2">
            {SKELETON_KEYS.map((key) => (
                <Skeleton key={key} className="h-32 w-full rounded-xl" />
            ))}
        </div>
    )
}
