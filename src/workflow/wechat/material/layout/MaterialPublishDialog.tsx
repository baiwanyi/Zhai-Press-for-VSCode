/**
 * 群发确认弹窗：展示图文规模、剩余群发额度与不可撤销提示，确认后由数据层提交群发。
 * 复用约定：骨架取 components/Dialog（确认按钮由它承担加载态），额度说明直接取宿主返回的 reason，
 * 阶段播报用 Alert + Spinner，与仪表盘的上传进度同一外观。
 * 关键约束：群发不可撤销，确认前必须让用户看到额度与「立即推送给全部关注者」；
 * 额度为 0 时禁用确认并把恢复时间写在说明里，不靠点了之后被宿主拒绝；
 * 额度读取失败（quota 为 null）不阻塞展示，但会说明原因——此时仍允许尝试，平台侧还有一道校验。
 */
import { Send } from 'lucide-react'
import { Spinner } from '@components/ui/spinner'
import type { WechatNewsSummary, WechatPublishProgress, WechatPublishQuotaResult } from '@shared/types/wechat'
import { Alert } from '@webview/components/Alert'
import { Dialog } from '@webview/components/Dialog'
import { readNewsTitle } from '@webview/dashboard/wechat/utils'
import type { JSX } from 'react'

interface MaterialPublishDialogProps {
    /** 目标图文：首篇文章标题与篇数用于确认信息 */
    news: WechatNewsSummary
    /** 当前账号的群发额度：null 表示仍在读取 */
    quota: WechatPublishQuotaResult | null
    isPublishing: boolean
    /** 宿主播报的当前阶段：群发进行中展示「正在做什么」 */
    progress: WechatPublishProgress | null
    onOpenChange: (open: boolean) => void
    /** 确认群发：成功与否由调用方决定是否关闭弹窗 */
    onConfirm: () => Promise<void>
}

export function MaterialPublishDialog({
    news,
    quota,
    isPublishing,
    progress,
    onOpenChange,
    onConfirm,
}: MaterialPublishDialogProps): JSX.Element {
    const isExhausted = quota !== null && quota.remaining <= 0

    return (
        <Dialog
            open
            title="群发到公众号"
            description="群发后订阅者会收到推送，且不可撤销。"
            confirmLabel="确认群发"
            confirmType="primary"
            isLoading={isPublishing}
            isDisabled={isExhausted}
            onOpenChange={onOpenChange}
            onConfirm={onConfirm}
        >
            <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1 rounded-lg border p-3">
                    <p className="truncate text-sm">{readNewsTitle(news)}</p>
                    <p className="text-xs text-muted-foreground">{`${String(news.articleCount)} 篇文章`}</p>
                </div>

                <div className="flex flex-col gap-1 rounded-lg bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">群发额度</p>
                    {quota === null ? (
                        <p className="text-xs text-muted-foreground">正在读取群发额度…</p>
                    ) : (
                        <>
                            <p className="font-heading text-lg">
                                {String(quota.remaining)}
                                <span className="ml-1 text-xs text-muted-foreground">{`/ ${String(quota.limit)} 次`}</span>
                            </p>
                            <p className="text-xs text-muted-foreground">{quota.reason}</p>
                        </>
                    )}
                </div>

                <p className="text-xs text-muted-foreground">
                    群发会立即推送给全部关注者：订阅号每天 1 次、服务号每月 4 次；同一篇图文只能群发一次。
                </p>

                {progress === null ? null : (
                    <Alert
                        title={progress.message}
                        icon={<Spinner className="size-3" aria-hidden />}
                        className="shrink-0"
                    />
                )}

                {isExhausted ? <p className="text-xs text-destructive">当前额度已用完，恢复后再来群发。</p> : null}

                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Send className="size-3" aria-hidden />
                    群发成功后可在列表里打开文章或扫码预览。
                </p>
            </div>
        </Dialog>
    )
}
