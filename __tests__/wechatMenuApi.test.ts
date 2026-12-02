/**
 * 菜单平台接口单元测试：锁定 menu.get 返回体解析路径与错误归一。
 * 复用约定：注入一个假的中转传输接管网络，直接调用 openapi 的 fetchWechatMenu，不触网；
 * 关键约束：官方返回体顶层是 menu.button，误读顶层 button 会让平台已有菜单永远读成空数组；
 * 沿用旧断言以外的行为不变——只是网络层由 fetch 换成了中转传输。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { ProxyClientError } from '../src/modules/cloudbase/deviceAuth/proxySession'
import { configureWechatProxy } from '../src/modules/wechat/client'
import { fetchWechatMenu } from '../src/modules/wechat/openapi'

/** 注入一个返回固定 data 的中转传输 */
function stubTransport(data: Record<string, unknown> | null): void {
    configureWechatProxy({ invoke: () => Promise.resolve({ data }) })
}

/** 注入一个抛指定上游错误码的中转传输 */
function stubTransportError(errcode: number): void {
    configureWechatProxy({
        invoke: () =>
            Promise.reject(
                new ProxyClientError('UPSTREAM_UNAVAILABLE', '菜单尚未配置', 200, false, undefined, errcode),
            ),
    })
}

describe('fetchWechatMenu', () => {
    afterEach(() => {
        // 还原为空传输：后续用例若忘记注入会得到「尚未配置」而不是上一个用例的数据
        configureWechatProxy({ invoke: () => Promise.resolve({ data: null }) })
    })

    it('从 menu.button 解析平台菜单', async () => {
        stubTransport({
            menu: {
                button: [{ type: 'view', name: '官网', url: 'https://example.com', sub_button: [] }],
            },
        })
        const outcome = await fetchWechatMenu('zhai-main')
        expect(outcome.ok).toBe(true)
        if (!outcome.ok) {
            return
        }
        expect(outcome.data).toHaveLength(1)
        expect(outcome.data[0]?.name).toBe('官网')
        expect(outcome.data[0]?.type).toBe('view')
    })

    it('菜单不存在（46003）按空菜单返回', async () => {
        stubTransportError(46003)
        const outcome = await fetchWechatMenu('zhai-main')
        expect(outcome.ok).toBe(true)
        if (!outcome.ok) {
            return
        }
        expect(outcome.data).toEqual([])
    })

    it('其它错误码原样透传为失败结果', async () => {
        stubTransportError(48001)
        const outcome = await fetchWechatMenu('zhai-main')
        expect(outcome.ok).toBe(false)
        if (outcome.ok) {
            return
        }
        expect(outcome.errorCode).toBe(48001)
        expect(outcome.message.length).toBeGreaterThan(0)
    })
})
