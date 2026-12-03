/**
 * 文章封面地址：把图文内每篇文章的本地封面换成 Webview 可加载的 URI。
 * 复用约定：路径来自文章的 coverPath（用户指定或导入时带出），转换走宿主 wechat/cover/preview；
 * 结果按路径短时缓存，图文列表重拉后只对新增或过期路径发请求。
 * 关键约束：一张卡片最多渲染 8 篇文章的封面，宿主单次只接受 20 条，故按上限分批并发后合并；
 * 封面文件可能同名覆盖，缓存带 TTL；失败结果不缓存，下一次路径变化或重拉时立即重试；
 * 未指定封面或转换失败的文章不在结果里，卡片对该篇回落占位图而不是报错。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { WECHAT_COVER_PREVIEW_LIMIT } from '@shared/types/wechat'
import type { WechatCoverPreviewRequest, WechatCoverPreviewResult, WechatNewsSummary } from '@shared/types/wechat'
import { WECHAT_METHODS } from '@shared/types/wechatMethods'
import { request } from '@shared/utils/bridge'

/** 封面 URI 缓存有效期：列表频繁重拉但封面文件很少变化，短时缓存兼顾即时性与请求量 */
const COVER_URI_TTL_MS = 60_000

/** 封面 URI 缓存条目：记录写入时间，过期后重新请求 */
interface CoverUriEntry {
    uri: string
    cachedAt: number
}

/** 把待请求路径按宿主上限切成多批，避免超过 20 条被整体拒绝 */
function toChunks(paths: readonly string[]): string[][] {
    const chunks: string[][] = []
    for (let index = 0; index < paths.length; index += WECHAT_COVER_PREVIEW_LIMIT) {
        chunks.push(paths.slice(index, index + WECHAT_COVER_PREVIEW_LIMIT))
    }
    return chunks
}

export function useWechatNewsCovers(news: WechatNewsSummary[]): Record<string, string> {
    /** 收集全批次文章的封面路径并去重：顺序稳定，便于作为 effect 依赖 */
    const paths = useMemo(() => {
        const collected: string[] = []
        for (const item of news) {
            for (const article of item.articles) {
                const coverPath = article.coverPath
                if (coverPath !== undefined && coverPath.length > 0 && !collected.includes(coverPath)) {
                    collected.push(coverPath)
                }
            }
        }
        return collected
    }, [news])

    const [uris, setUris] = useState<Record<string, string>>({})
    const cacheRef = useRef<Record<string, CoverUriEntry>>({})

    useEffect(() => {
        const now = Date.now()
        const visibleUris = (): Record<string, string> => {
            const visible: Record<string, string> = {}
            for (const path of paths) {
                const entry = cacheRef.current[path]
                if (entry !== undefined && now - entry.cachedAt < COVER_URI_TTL_MS) {
                    visible[path] = entry.uri
                }
            }
            return visible
        }
        const missing = paths.filter((path) => {
            const entry = cacheRef.current[path]
            return entry === undefined || now - entry.cachedAt >= COVER_URI_TTL_MS
        })
        if (missing.length === 0) {
            setUris(visibleUris())
            return
        }
        let isActive = true
        void Promise.all(
            toChunks(missing).map((chunk) => {
                const payload: WechatCoverPreviewRequest = { paths: chunk }
                return request<WechatCoverPreviewResult>(WECHAT_METHODS.coverPreview, payload)
                    .then((result) => result.uris)
                    .catch((): Record<string, string> => ({}))
            }),
        ).then((results) => {
            // 组件已卸载或路径已变化时丢弃迟到结果，避免覆盖新一轮数据
            if (!isActive) {
                return
            }
            const cachedAt = Date.now()
            for (const result of results) {
                for (const [path, uri] of Object.entries(result)) {
                    cacheRef.current[path] = { uri, cachedAt }
                }
            }
            setUris(visibleUris())
        })
        return (): void => {
            isActive = false
        }
    }, [paths])

    return uris
}
