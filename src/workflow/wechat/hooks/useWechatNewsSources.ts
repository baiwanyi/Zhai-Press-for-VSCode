/**
 * 图文素材数据：当前账号已群发且拿到 articleId 的图文，作为菜单「图文」内容的选择来源。
 * 复用约定：列表读 wechat/issues（与推送管理共用一份数据），错误文案由本层收窄、展示交给调用方；
 * 关键约束：只读，不触发任何平台写操作；只有群发完成且带 articleId 的图文才能被菜单下发，
 * 未群发或未取到 articleId 的图文会被过滤，避免出现选了却点不动的菜单。
 */
import { useCallback, useEffect, useState } from 'react'
import type { WechatNewsSummary, WechatNewsRequest } from '@shared/types/wechat'
import { WECHAT_METHODS } from '@shared/types/wechatMethods'
import { request } from '@shared/utils/bridge'
import { toErrorText } from '@shared/utils/error'

export interface WechatNewsSourcesState {
    news: WechatNewsSummary[]
    status: 'loading' | 'ready' | 'error'
    error: string | null
    reload: () => Promise<void>
}

export function useWechatNewsSources(accountId: string): WechatNewsSourcesState {
    const [news, setNews] = useState<WechatNewsSummary[]>([])
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
    const [error, setError] = useState<string | null>(null)

    const reload = useCallback(async (): Promise<void> => {
        const payload: WechatNewsRequest = { accountId }
        try {
            const result = await request<WechatNewsSummary[]>(WECHAT_METHODS.issues, payload)
            const usable = Array.isArray(result)
                ? result.filter((news) => news.articleCount > 0 && news.articleId !== undefined)
                : []
            setNews(usable)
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

    return { news, status, error, reload }
}
