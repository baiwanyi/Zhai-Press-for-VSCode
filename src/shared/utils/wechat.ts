/**
 * 公众号图文的共享判定：封面 URI 解析与群发状态判定。
 * 复用约定：仅依赖 shared/types/wechat 的类型，供仪表盘与工作流两侧共同使用；
 * 封面查找只认传入映射的自有属性，缺失时由调用方回落占位图。
 * 关键约束：是否群发只看 publishedAt 是否存在且非空，本地状态机不描述群发；
 * 本模块只做纯推导，不请求宿主也不修改入参。
 */
import type { WechatNewsSummary } from '@shared/types/wechat'

export function readArticleCoverUri(covers: Record<string, string>, coverPath: string | undefined): string | undefined {
    return coverPath === undefined || !Object.hasOwn(covers, coverPath) ? undefined : covers[coverPath]
}

export function isNewsPublished(
    news: Pick<WechatNewsSummary, 'publishedAt'>,
): news is Pick<WechatNewsSummary, 'publishedAt'> & { publishedAt: string } {
    return news.publishedAt !== undefined && news.publishedAt.length > 0
}
