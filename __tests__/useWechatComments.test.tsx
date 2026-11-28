// @vitest-environment jsdom
/**
 * 留言数据 Loading 收尾用例：覆盖无可查看图文时骨架屏必须退出，以及有图文时正常加载留言。
 * 复用约定：bridge 以替身接管，按方法名分别回投图文与留言列表，和 useWechatFansDetailRace 同一手法。
 * 关键约束：图文为空 / 仅草稿 / 未群发或群发后无文章时，选中与留言 effect 都会提前返回，
 * loadNews 必须自行把 status 收尾为 ready，否则界面永久停在骨架屏。
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WechatNewsSummary, WechatCommentSummary } from '../src/shared/types/wechat'

/** request 替身：批次与留言分别由用例设定，避免互相干扰 */
const { requestMock } = vi.hoisted(() => ({
    requestMock: vi.fn((method: string): Promise<unknown> => {
        if (method === 'wechat/issues') {
            return Promise.resolve([])
        }
        return Promise.resolve({ comments: [], total: 0 })
    }),
}))

vi.mock('@shared/utils/bridge', () => ({ request: requestMock }))

const { useWechatComments } = await import('../src/workflow/wechat/hooks/useWechatComments')

/** 构造图文：默认已上传素材库且群发过，带一篇文章 */
function createNews(overrides: Partial<WechatNewsSummary> = {}): WechatNewsSummary {
    return {
        id: 'iss-1',
        title: '图文',
        status: 'uploaded',
        articleCount: 1,
        articles: [{ sortIndex: 1, title: '文章', needOpenComment: true }],
        updatedAt: '2026-01-01T00:00:00.000Z',
        publishedAt: '2026-01-01T00:00:00.000Z',
        ...overrides,
    } as WechatNewsSummary
}

/** 构造一条留言 */
function comment(id: number): WechatCommentSummary {
    return {
        id,
        openid: `openid-${String(id)}`,
        createdAt: '2026-01-01T00:00:00.000Z',
        content: `留言 ${String(id)}`,
        isElected: false,
    }
}

beforeEach(() => {
    vi.clearAllMocks()
    requestMock.mockImplementation((method: string): Promise<unknown> => {
        if (method === 'wechat/issues') {
            return Promise.resolve([])
        }
        return Promise.resolve({ comments: [], total: 0 })
    })
})

/** 断言：无论批次为何，status 都必须离开 loading */
async function expectReady(): Promise<void> {
    const { result } = renderHook(() => useWechatComments('acc-1'))
    await waitFor(() => {
        expect(result.current.status).toBe('ready')
    })
    expect(result.current.status).not.toBe('loading')
}

describe('useWechatComments Loading 收尾', () => {
    it('批次列表为空时退出 loading', async () => {
        requestMock.mockImplementation((method: string): Promise<unknown> =>
            method === 'wechat/issues' ? Promise.resolve([]) : Promise.resolve({ comments: [], total: 0 }),
        )
        await expectReady()
    })

    it('只有草稿图文时退出 loading', async () => {
        requestMock.mockImplementation((method: string): Promise<unknown> =>
            method === 'wechat/issues'
                ? Promise.resolve([createNews({ status: 'draft', publishedAt: undefined })])
                : Promise.resolve({ comments: [], total: 0 }),
        )
        await expectReady()
    })

    it('已群发但没有文章时退出 loading', async () => {
        requestMock.mockImplementation((method: string): Promise<unknown> =>
            method === 'wechat/issues'
                ? Promise.resolve([createNews({ articles: [] })])
                : Promise.resolve({ comments: [], total: 0 }),
        )
        await expectReady()
    })

    it('有可查看图文时选中首篇并加载留言', async () => {
        requestMock.mockImplementation((method: string): Promise<unknown> => {
            if (method === 'wechat/issues') {
                return Promise.resolve([createNews()])
            }
            return Promise.resolve({ comments: [comment(1)], total: 1 })
        })

        const { result } = renderHook(() => useWechatComments('acc-1'))
        await waitFor(() => {
            expect(result.current.status).toBe('ready')
            expect(result.current.comments).toHaveLength(1)
        })
        expect(result.current.selectedNewsId).toBe('iss-1')
        expect(result.current.selectedSortIndex).toBe(1)
    })

    it('刷新后当前图文被删除时自动选中仍存在的图文', async () => {
        let news = [createNews({ id: 'iss-old' }), createNews({ id: 'iss-new' })]
        requestMock.mockImplementation((method: string): Promise<unknown> => {
            if (method === 'wechat/issues') {
                return Promise.resolve(news)
            }
            return Promise.resolve({ comments: [], total: 0 })
        })

        const { result } = renderHook(() => useWechatComments('acc-1'))
        await waitFor(() => {
            expect(result.current.selectedNewsId).toBe('iss-old')
        })

        news = [createNews({ id: 'iss-new' })]
        await act(async () => {
            await result.current.reload()
        })
        await waitFor(() => {
            expect(result.current.selectedNewsId).toBe('iss-new')
        })
        expect(result.current.status).not.toBe('error')
    })
})
