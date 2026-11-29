/**
 * 素材管理页的单元测试：覆盖分段收窄、体积格式化、图文徽标与二维码渲染的输入约束。
 * 纯函数与本地编码测试，不读库、不联网；素材上传与群发依赖微信接口，留待联调时人工验证。
 * 断言只针对「输入非法必须拒绝」与「合法输入给出确定形态」，不锁定具体码点内容。
 */
import { describe, expect, it } from 'vitest'
import type { WechatNewsSummary } from '../src/shared/types/wechat'
import { renderUrlQrcode } from '../src/modules/wechat/urlQrcode'
import { formatMaterialSize, readMaterialNewsBadge, readMaterialTab } from '../src/workflow/wechat/material/utils'

/** 构造最小图文摘要：只填判定所需字段，其余给空值 */
function buildNews(publishedAt?: string): WechatNewsSummary {
    return {
        id: 'iss-1',
        accountId: 'wx1',
        title: '示例图文',
        status: 'uploaded',
        articleCount: 1,
        articles: [],
        updatedAt: '2026-11-01T00:00:00.000Z',
        ...(publishedAt === undefined ? {} : { publishedAt }),
    }
}

describe('readMaterialTab', () => {
    it('只把 news 认作图文段，其余值回落到图片段', () => {
        expect(readMaterialTab('news')).toBe('news')
        expect(readMaterialTab('image')).toBe('image')
        expect(readMaterialTab('')).toBe('image')
        expect(readMaterialTab('unknown')).toBe('image')
    })
})

describe('formatMaterialSize', () => {
    it('不足 1KB 时按 1KB 展示，不出现 0KB', () => {
        expect(formatMaterialSize(0)).toBe('1 KB')
        expect(formatMaterialSize(500)).toBe('1 KB')
    })

    it('1MB 以下按 KB，以上按 MB 保留一位小数', () => {
        expect(formatMaterialSize(2048)).toBe('2 KB')
        expect(formatMaterialSize(1024 * 1024 * 2)).toBe('2.0 MB')
    })
})

describe('readMaterialNewsBadge', () => {
    it('没有群发时间时显示已上传素材库', () => {
        expect(readMaterialNewsBadge(buildNews())).toEqual({ label: '已上传素材库', variant: 'secondary' })
    })

    it('有群发时间时显示已群发', () => {
        expect(readMaterialNewsBadge(buildNews('2026-11-02T00:00:00.000Z'))).toEqual({
            label: '已群发',
            variant: 'default',
        })
    })
})

describe('renderUrlQrcode', () => {
    it('拒绝非法地址与非 http 协议', async () => {
        await expect(renderUrlQrcode('not-a-url')).rejects.toThrow('不是合法地址')
        await expect(renderUrlQrcode('file:///tmp/a.png')).rejects.toThrow('只支持 http/https')
    })

    it('拒绝超长地址', async () => {
        await expect(renderUrlQrcode(`https://mp.weixin.qq.com/s/${'a'.repeat(600)}`)).rejects.toThrow('过长')
    })

    it('把文章链接渲染成可内联的 PNG data URI', async () => {
        const dataUrl = await renderUrlQrcode('https://mp.weixin.qq.com/s/abcdefg')
        expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true)
        expect(dataUrl.length).toBeGreaterThan(100)
    })
})
