/**
 * 素材管理页展示口径：分段枚举、体积格式化与素材库图文的徽标语义。
 * 复用约定：分段值收窄在这里完成，页面只拿合法枚举；图文元信息仍取仪表盘 wechat/utils，
 * 素材页不另写一套时间与篇数口径。
 * 关键约束：素材库只认已上传的图文，徽标区分「已上传素材库」与「已群发」两种对外状态，
 * 是否群发只看 publishedAt——本地状态机不描述群发；体积异常时最小按 1KB 展示，避免出现「0KB」。
 */
import type { WechatNewsSummary } from '@shared/types/wechat'
import { isNewsPublished } from '@shared/utils/wechat'

/** 素材分段：图片与图文是两类完全不同的素材，操作入口也各自独立 */
export type MaterialTab = 'image' | 'news'

/** 收窄分段值：非法值回落到图片段，避免手改状态后页面空白 */
export function readMaterialTab(value: string): MaterialTab {
    return value === 'news' ? 'news' : 'image'
}

/** 体积展示：素材多为图片，按 KB / MB 两档即可 */
export function formatMaterialSize(bytes: number): string {
    if (bytes < 1024 * 1024) {
        return `${String(Math.max(Math.round(bytes / 1024), 1))} KB`
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** 素材库图文的徽标：已群发的用醒目档位，仅上传的用次级档位 */
export interface MaterialNewsBadge {
    label: string
    variant: 'secondary' | 'default'
}

/**
 * 读取图文徽标：群发时间存在即视为已群发。
 * 关键约束：与本地状态机同源——状态只描述「本地草稿 ↔ 素材库」，是否群发只看 publishedAt。
 */
export function readMaterialNewsBadge(news: WechatNewsSummary): MaterialNewsBadge {
    if (isNewsPublished(news)) {
        return { label: '已群发', variant: 'default' }
    }
    return { label: '已上传素材库', variant: 'secondary' }
}
