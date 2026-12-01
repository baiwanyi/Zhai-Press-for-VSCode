/**
 * 素材库图文数据：当前账号已进永久素材的图文列表，以及打开、二维码与群发动作。
 * 复用约定：列表读 wechat/material/news/list，群发读 wechat/material/news/publish，
 * 打开与二维码分别读同名方法；阶段播报订阅 state 通道的 wechat 频道（与仪表盘同一份载荷）；
 * 额度读 wechat/publishQuota——群发确认弹窗据此展示剩余次数。
 * 关键约束：群发失败也要重拉（宿主已把失败原因写进图文），否则界面停在旧状态；
 * 进行中的图文用 publishingId 单点标记，只禁用那一行而不是冻结整页；
 * 打开与二维码的失败只提示、不改列表状态——它们是查询类动作，不该把列表打成错误页。
 */
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { isWechatPublishProgress } from '@shared/types/wechat'
import type {
    WechatMaterialNewsActionRequest,
    WechatMaterialNewsListRequest,
    WechatMaterialNewsOpenResult,
    WechatMaterialNewsQrcodeResult,
    WechatNewsSummary,
    WechatPublishProgress,
    WechatPublishQuotaRequest,
    WechatPublishQuotaResult,
    WechatPublishResult,
} from '@shared/types/wechat'
import { WECHAT_METHODS } from '@shared/types/wechatMethods'
import { request } from '@shared/utils/bridge'
import { toastError } from '@shared/utils/error'
import { toErrorText } from '@shared/utils/errorText'
import { useWechatStateEvent } from '@webview/dashboard/wechat/hooks/useWechatStateEvent'
import type { WechatListStatus } from '@webview/dashboard/wechat/utils'

export interface WechatMaterialNewsState {
    news: WechatNewsSummary[]
    status: WechatListStatus
    error: string | null
    /** 当前推送阶段：宿主播报，动作结束后清空 */
    publishProgress: WechatPublishProgress | null
    /** 正在群发的图文 id：只禁用该行，避免整页冻结 */
    publishingId: string | null
    reload: () => Promise<void>
    /** 群发：不可撤销，调用方负责二次确认 */
    publish: (newsId: string) => Promise<boolean>
    /** 内置浏览器打开：返回实际打开的是文章还是公众号后台 */
    open: (newsId: string) => Promise<WechatMaterialNewsOpenResult | null>
    /** 取图文二维码：未群发的图文由宿主拒绝并给出原因 */
    loadQrcode: (newsId: string) => Promise<WechatMaterialNewsQrcodeResult | null>
    /** 查询群发额度：确认弹窗打开时拉取 */
    loadQuota: () => Promise<WechatPublishQuotaResult | null>
}

export function useWechatMaterialNews(accountId: string): WechatMaterialNewsState {
    const [news, setNews] = useState<WechatNewsSummary[]>([])
    const [status, setStatus] = useState<WechatListStatus>('loading')
    const [error, setError] = useState<string | null>(null)
    const [publishProgress, setPublishProgress] = useState<WechatPublishProgress | null>(null)
    const [publishingId, setPublishingId] = useState<string | null>(null)

    const handlePublishProgress = useCallback((progress: WechatPublishProgress): void => {
        setPublishProgress(progress)
    }, [])
    useWechatStateEvent(isWechatPublishProgress, handlePublishProgress)

    const reload = useCallback(async (): Promise<void> => {
        const payload: WechatMaterialNewsListRequest = { accountId }
        try {
            const next = await request<WechatNewsSummary[]>(WECHAT_METHODS.materialNewsList, payload)
            setNews(Array.isArray(next) ? next : [])
            setStatus('ready')
            setError(null)
        } catch (cause) {
            setStatus('error')
            setError(toErrorText(cause))
        }
    }, [accountId])

    useEffect(() => {
        void reload()
    }, [reload])

    /**
     * 群发：宿主会先校验归属、额度与是否已群发，再提交平台。
     * 关键约束：素材渲染与图片补传都在宿主完成，超时放宽到 180s；
     * 无论成功失败都重拉列表——失败原因与群发时间都落在图文记录上。
     */
    const publish = useCallback(
        async (newsId: string): Promise<boolean> => {
            const payload: WechatMaterialNewsActionRequest = { accountId, newsId }
            setPublishingId(newsId)
            try {
                const result = await request<WechatPublishResult>(WECHAT_METHODS.materialNewsPublish, payload, 180_000)
                await reload()
                if (result.news.publishedAt !== undefined) {
                    toast.success('群发已完成，可打开文章或在手机扫码查看')
                } else {
                    toast.info('已提交群发，平台仍在处理，稍后可在公众号后台确认')
                }
                return true
            } catch (cause) {
                await reload()
                toastError(cause)
                return false
            } finally {
                setPublishingId(null)
                setPublishProgress(null)
            }
        },
        [accountId, reload],
    )

    /** 内置浏览器打开：已群发跳文章永久链接，未群发跳公众号后台，提示据 target 区分 */
    const open = useCallback(
        async (newsId: string): Promise<WechatMaterialNewsOpenResult | null> => {
            const payload: WechatMaterialNewsActionRequest = { accountId, newsId }
            try {
                const result = await request<WechatMaterialNewsOpenResult>(
                    WECHAT_METHODS.materialNewsOpen,
                    payload,
                    30_000,
                )
                if (result.target === 'backend') {
                    toast.info('这篇图文还没群发，已在公众号后台打开，可到草稿箱查看')
                }
                return result
            } catch (cause) {
                toastError(cause)
                return null
            }
        },
        [accountId],
    )

    /**
     * 取二维码：宿主把文章链接渲染成内联图片。
     * 关键约束：未群发的图文没有公开地址，宿主直接拒绝，这里只把原因提示出来。
     */
    const loadQrcode = useCallback(
        async (newsId: string): Promise<WechatMaterialNewsQrcodeResult | null> => {
            const payload: WechatMaterialNewsActionRequest = { accountId, newsId }
            try {
                return await request<WechatMaterialNewsQrcodeResult>(WECHAT_METHODS.materialNewsQrcode, payload, 30_000)
            } catch (cause) {
                toastError(cause)
                return null
            }
        },
        [accountId],
    )

    /** 查询群发额度：失败只提示不影响继续操作 */
    const loadQuota = useCallback(async (): Promise<WechatPublishQuotaResult | null> => {
        const payload: WechatPublishQuotaRequest = { accountId }
        try {
            return await request<WechatPublishQuotaResult>(WECHAT_METHODS.publishQuota, payload)
        } catch (cause) {
            toastError(cause)
            return null
        }
    }, [accountId])

    return { news, status, error, publishProgress, publishingId, reload, publish, open, loadQrcode, loadQuota }
}
