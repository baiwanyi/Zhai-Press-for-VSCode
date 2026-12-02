/**
 * 公众号图文页的弹窗组：文章设置、封面裁剪与图文/文章删除确认。
 * 复用约定：目标状态与提交动作全部由 useWechatContentDialogs 提供，
 * 本组件只做渲染与「关闭即清空目标」的适配（closeWhenHidden）。
 * 关键约束：不在此处发请求、不持有状态，弹窗开合完全受控于父层；
 * 本地图文不发起群发，因此这里没有群发确认弹窗——上传素材库后的推送在公众号后台完成；
 * 关闭适配必须走 closeWhenHidden——直接把 open 布尔接到 setter 上会让打开动作清掉目标。
 */
import type { WechatArticleSummary } from '@shared/types/wechat'
import { AlertDialog } from '@webview/components/AlertDialog'
import { WechatArticleMetaDialog } from './WechatArticleMetaDialog'
import { WechatCoverDialog } from './WechatCoverDialog'
import type { WechatContentDialogsState } from '../hooks/useWechatContentDialogs'
import type { JSX } from 'react'
import { closeWhenHidden, readNewsTitle } from '../utils'

interface WechatPostDialogsProps {
    content: WechatContentDialogsState
    defaultAuthor: string
    /** 图文写操作进行中：禁用各弹窗的提交 */
    isBusy: boolean
    coverUriOf: (article: WechatArticleSummary) => string | undefined
    onReadCoverSource: (path: string) => Promise<string | null>
}

export function WechatPostDialogs({
    content,
    defaultAuthor,
    isBusy,
    coverUriOf,
    onReadCoverSource,
}: WechatPostDialogsProps): JSX.Element {
    const { meta, cover, articleRemove, newsRemove } = content

    return (
        <>
            {meta.target !== null && (
                <WechatArticleMetaDialog
                    key={meta.target.id}
                    article={meta.target}
                    defaultAuthor={defaultAuthor}
                    isSubmitting={isBusy}
                    onOpenChange={closeWhenHidden(meta.close)}
                    onSubmit={meta.submit}
                />
            )}

            {cover.target !== null && (
                <WechatCoverDialog
                    key={cover.target.id}
                    article={cover.target}
                    coverUri={coverUriOf(cover.target)}
                    isSubmitting={isBusy}
                    onOpenChange={closeWhenHidden(cover.close)}
                    onReadImage={onReadCoverSource}
                    onSubmit={cover.submit}
                />
            )}

            <AlertDialog
                open={newsRemove.target !== null}
                title="删除图文"
                description={
                    newsRemove.target === null
                        ? ''
                        : `将删除「${readNewsTitle(newsRemove.target)}」及其中的 ${String(newsRemove.target.articleCount)} 篇文章，删除后无法恢复。`
                }
                confirmLabel="删除"
                isDestructive
                isSubmitting={isBusy}
                onOpenChange={closeWhenHidden(newsRemove.close)}
                onConfirm={newsRemove.confirm}
            />

            <AlertDialog
                open={articleRemove.target !== null}
                title="删除文章"
                description={
                    articleRemove.target === null
                        ? ''
                        : `将删除「${articleRemove.target.title}」及图文目录内的 Markdown 文档（优先移入系统回收站，回收站不可用时永久删除），删除后其余文章自动顺延序号。`
                }
                confirmLabel="删除"
                isDestructive
                isSubmitting={isBusy}
                onOpenChange={closeWhenHidden(articleRemove.close)}
                onConfirm={articleRemove.confirm}
            />
        </>
    )
}
