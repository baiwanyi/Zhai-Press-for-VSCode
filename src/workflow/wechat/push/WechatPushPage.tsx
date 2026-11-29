/**
 * 推送管理页：把当前账号的图文按「未上传 / 已上传 / 额度」三段呈现，并承载文章的元信息设置。
 * 复用约定：数据取 hooks/useWechatPushOverview（图文 + 额度 + 文章元信息写入），状态徽标文案与变体取仪表盘同一套常量，
 * 外壳取 components/AppPage，分段切换取 SegmentedRail，文章设置弹窗取同目录的 WechatArticleSettingDialog。
 * 关键约束：上传与群发不在本页也不在仪表盘发起——本地图文在仪表盘上传到素材库后，由素材库群发；
 * 本页只做状态呈现与元信息设置，避免同一动作两处入口；
 * 图文行可展开文章列表，标题、作者、摘要、封面与留言在这里逐篇设置，正文去图文目录的 md 文件里改；
 * 未上传包含草稿与上传失败，已上传统指内容已进素材库（含群发过的），两段合起来覆盖全部状态；
 * 额度单独失败时列表照常可用，额度区显示失败原因而不是把整页变成错误页。
 */
import { ChevronDown, ChevronRight, Send } from 'lucide-react'
import { useState } from 'react'
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@components/ui/item'
import { Skeleton } from '@components/ui/skeleton'
import type { WechatAccountSummary, WechatArticleSummary, WechatNewsSummary } from '@shared/types/wechat'
import { Badge } from '@webview/blocks/Badge'
import { Empty } from '@webview/blocks/Empty'
import {
    AppContent,
    AppDescription,
    AppFooter,
    AppHeader,
    AppMenu,
    AppPage,
    AppTitle,
} from '@webview/components/AppPage'
import { Button } from '@webview/components/Button'
import { SegmentedRail } from '@webview/components/SegmentedRail'
import {
    formatArticleMeta,
    formatNewsMeta,
    WECHAT_NEWS_STATUS_LABELS,
    WECHAT_NEWS_STATUS_VARIANTS,
} from '@webview/dashboard/wechat/utils'
import { WechatArticleSettingDialog } from './WechatArticleSettingDialog'
import type { JSX } from 'react'
import { useWechatPushOverview } from '../hooks/useWechatPushOverview'

/** 三个分段：未上传与已上传互斥，额度单独成段 */
type PushTab = 'queue' | 'history' | 'quota'

const TAB_OPTIONS: readonly { value: PushTab; label: string }[] = [
    { value: 'queue', label: '未上传' },
    { value: 'history', label: '已上传' },
    { value: 'quota', label: '额度' },
]

/** 未上传包含草稿与上传失败；已上传统指内容已进素材库 */
const QUEUE_STATUSES = new Set(['draft', 'failed'])

/** 收窄分段值：非法值回落未上传 */
function readTab(value: string): PushTab {
    return value === 'history' ? 'history' : value === 'quota' ? 'quota' : 'queue'
}

interface WechatPushPageProps {
    /** 当前账号：由 WorkflowWechat 定位后下发，本页不再重复读取 */
    account: WechatAccountSummary
}

export function WechatPushPage({ account }: WechatPushPageProps): JSX.Element {
    const { news, tasks, quota, status, error, quotaError, reload, saveArticleMeta, pickCover } = useWechatPushOverview(
        account.id,
    )
    const [tab, setTab] = useState<PushTab>('queue')
    /** 展开的图文：一次只展开一个，避免长列表里同时挂出几十篇文章 */
    const [expandedId, setExpandedId] = useState<string | null>(null)
    /** 正在设置的文章：非 null 即打开弹窗，以文章 id 作 key 重建表单 */
    const [settingArticle, setSettingArticle] = useState<WechatArticleSummary | null>(null)

    const queue = news.filter((news) => QUEUE_STATUSES.has(news.status))
    const history = news.filter((news) => !QUEUE_STATUSES.has(news.status))

    const renderBody = (): JSX.Element => {
        if (status === 'loading') {
            return <PushSkeleton />
        }
        if (status === 'error') {
            return <Empty title="图文读取失败" description={error ?? '请稍后重试'} />
        }
        if (tab === 'quota') {
            return <QuotaPanel quota={quota} quotaError={quotaError} />
        }
        const list = tab === 'queue' ? queue : history
        if (list.length === 0) {
            return (
                <Empty
                    icon={Send}
                    title={tab === 'queue' ? '没有待上传的图文' : '还没有上传记录'}
                    description={
                        tab === 'queue'
                            ? '到仪表盘的图文页新建图文、添加文章，回到这里设置标题与封面后再上传到素材库。'
                            : '上传成功或失败重试过的图文会留在这里，便于回看时间与失败原因。'
                    }
                />
            )
        }
        return (
            <div className="flex w-full flex-col gap-2">
                {list.map((news) => (
                    <NewsRow
                        key={news.id}
                        news={news}
                        isExpanded={expandedId === news.id}
                        onToggle={() => setExpandedId((previous) => (previous === news.id ? null : news.id))}
                        onSetting={setSettingArticle}
                    />
                ))}
            </div>
        )
    }

    return (
        <AppPage>
            <AppHeader align="start">
                <AppTitle>推送管理</AppTitle>
                <AppDescription>{`${account.name} · ${String(news.length)} 篇图文`}</AppDescription>
                <AppMenu>
                    <SegmentedRail
                        items={TAB_OPTIONS}
                        value={tab}
                        onChange={(value) => setTab(readTab(value))}
                        label="推送管理分段"
                        variant="outline"
                        size="sm"
                    />
                </AppMenu>
            </AppHeader>
            <AppContent isScrollable>
                {/* 进行中任务：切回本页仍能看到「现在在跑什么」，完成后由重拉清理 */}
                {tasks.length > 0 && (
                    <div className="mb-2 flex shrink-0 flex-col gap-1 rounded-md bg-muted/40 px-2 py-1">
                        {tasks.map((task) => (
                            <span key={task.issueId} className="truncate text-xs text-muted-foreground">
                                {task.message}
                            </span>
                        ))}
                    </div>
                )}
                {renderBody()}
            </AppContent>
            <AppFooter>
                <Button variant="outline" onClick={() => void reload()}>
                    刷新
                </Button>
            </AppFooter>

            {settingArticle !== null && (
                <WechatArticleSettingDialog
                    key={settingArticle.id}
                    article={settingArticle}
                    defaultAuthor={account.defaultAuthor ?? ''}
                    onOpenChange={(open) => {
                        if (!open) {
                            setSettingArticle(null)
                        }
                    }}
                    onSubmit={saveArticleMeta}
                    onPickCover={pickCover}
                />
            )}
        </AppPage>
    )
}

interface NewsRowProps {
    news: WechatNewsSummary
    isExpanded: boolean
    onToggle: () => void
    /** 打开某篇文章的设置弹窗 */
    onSetting: (article: WechatArticleSummary) => void
}

/** 图文行：标题、状态徽标与元信息；展开后列出文章与设置入口 */
function NewsRow({ news, isExpanded, onToggle, onSetting }: NewsRowProps): JSX.Element {
    const isFailed = news.status === 'failed'
    return (
        <Item variant="outline" className="flex-col items-stretch gap-2">
            <div className="flex w-full items-start gap-2">
                <ItemContent className="min-w-0">
                    <ItemTitle className="w-full">
                        <button
                            type="button"
                            className="flex w-full min-w-0 items-center gap-1 text-left"
                            aria-expanded={isExpanded}
                            onClick={onToggle}
                        >
                            {isExpanded ? (
                                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                            ) : (
                                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                            )}
                            <span className="block min-w-0 flex-1 truncate">{news.title}</span>
                        </button>
                    </ItemTitle>
                    <ItemDescription className={isFailed ? 'line-clamp-2 text-xs' : 'truncate text-xs'}>
                        {isFailed && news.errorHint !== undefined ? news.errorHint : formatNewsMeta(news)}
                    </ItemDescription>
                </ItemContent>
                <ItemActions className="shrink-0">
                    <Badge variant={WECHAT_NEWS_STATUS_VARIANTS[news.status]}>
                        {WECHAT_NEWS_STATUS_LABELS[news.status]}
                    </Badge>
                </ItemActions>
            </div>

            {isExpanded &&
                (news.articles.length === 0 ? (
                    <p className="rounded-lg border border-dashed px-2 py-3 text-center text-xs text-muted-foreground">
                        图文里还没有文章，去仪表盘图文页添加或导入。
                    </p>
                ) : (
                    <ul className="flex flex-col">
                        {news.articles.map((article) => (
                            <li key={article.id} className="flex items-center gap-1">
                                <span className="w-4 shrink-0 text-center text-xs text-muted-foreground">
                                    {article.sortIndex}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm">{article.title}</span>
                                    <span className="block truncate text-xs text-muted-foreground">
                                        {formatArticleMeta(article)}
                                    </span>
                                </span>
                                <Button variant="ghost" size="sm" onClick={() => onSetting(article)}>
                                    设置
                                </Button>
                            </li>
                        ))}
                    </ul>
                ))}
        </Item>
    )
}

/** 额度面板：剩余次数为主信息，周期规则与恢复时间由宿主给出 */
function QuotaPanel({
    quota,
    quotaError,
}: {
    quota: ReturnType<typeof useWechatPushOverview>['quota']
    quotaError: string | null
}): JSX.Element {
    if (quota === null) {
        return <Empty title="额度读取失败" description={quotaError ?? '请稍后重试'} />
    }
    return (
        <div className="flex w-full flex-col gap-2 rounded-xl border p-3">
            <p className="text-xs text-muted-foreground">剩余可群发次数</p>
            <p className="font-heading text-2xl">
                {String(quota.remaining)}
                <span className="ml-1 text-sm text-muted-foreground">{`/ ${String(quota.limit)} 次`}</span>
            </p>
            <p className="text-xs text-muted-foreground">{quota.reason}</p>
            <p className="text-xs text-muted-foreground">{`本周期已用 ${String(quota.used)} 次`}</p>
        </div>
    )
}

/** 加载骨架：与图文行同高，等待期间不跳动 */
function PushSkeleton(): JSX.Element {
    return (
        <div className="flex w-full flex-col gap-2">
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
        </div>
    )
}
