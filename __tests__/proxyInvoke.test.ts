/**
 * 统一调用入口单测：幂等键的派生载荷选取、非幂等动作强制、缺操作 ID 的拒绝、只读动作返回空键。
 * 关键约束：非幂等动作绝不能返回 null（否则云端 400 或产生重复实体）；
 * 发布类动作缺 operationKey 时必须直接拒绝，不得退化为随机键。
 */
import { describe, expect, it } from 'vitest'
import type { OperationIdStore } from '@modules/wechat/proxyIdempotency'
import { buildInvokeIdempotencyKey, resolveIdempotencyPayload } from '@modules/wechat/proxyInvoke'
import type { InvokeRequest } from '@modules/wechat/proxyInvoke'

/** 内存版操作 ID 存储 */
function createMemoryStore(): OperationIdStore {
    const entries = new Map<string, string>()
    return {
        read: (operationKey: string): Promise<string | null> => Promise.resolve(entries.get(operationKey) ?? null),
        write: (operationKey: string, operationId: string): Promise<void> => {
            entries.set(operationKey, operationId)
            return Promise.resolve()
        },
    }
}

describe('幂等键的派生载荷', () => {
    it('draft.add 只取 articles，忽略其它字段', () => {
        const payload = resolveIdempotencyPayload(
            {
                account: 'zhai-main',
                action: 'draft.add',
                body: { articles: [{ title: 'A' }], timestamp: 1 },
            },
            null,
        )
        expect(payload).toEqual({ articles: [{ title: 'A' }] })
    })

    it('tag.create 只取标签名', () => {
        const payload = resolveIdempotencyPayload(
            { account: 'zhai-main', action: 'tag.create', body: { tag: { name: '长篇' }, extra: 1 } },
            null,
        )
        expect(payload).toEqual({ name: '长篇' })
    })

    it('comment.reply.add 取留言标识与回复内容', () => {
        const payload = resolveIdempotencyPayload(
            {
                account: 'zhai-main',
                action: 'comment.reply.add',
                body: { msg_data_id: '100', user_comment_id: '200', content: '谢谢' },
            },
            null,
        )
        expect(payload).toEqual({ msgDataId: '100', userCommentId: '200', content: '谢谢' })
    })

    it('material.add_material 取上传类型与文件摘要', () => {
        const payload = resolveIdempotencyPayload(
            {
                account: 'zhai-main',
                action: 'material.add_material',
                query: { type: 'image' },
                file: { name: 'a.png', mime: 'image/png', dataBase64: 'AAAA' },
            },
            null,
        )
        expect(payload).toEqual({ type: 'image', fileDigest: 'image/png:4:AAAA:AAAA' })
    })

    it('freepublish.submit 取 media_id 与操作 ID', () => {
        const payload = resolveIdempotencyPayload(
            { account: 'zhai-main', action: 'freepublish.submit', body: { media_id: 'MEDIA' } },
            'op-fixed',
        )
        expect(payload).toEqual({ mediaId: 'MEDIA', operationId: 'op-fixed' })
    })
})

describe('buildInvokeIdempotencyKey', () => {
    it('只读动作返回 null', async () => {
        const request: InvokeRequest = { account: 'zhai-main', action: 'menu.get' }
        await expect(buildInvokeIdempotencyKey(request, undefined)).resolves.toBeNull()
    })

    it('覆盖类写动作返回 null（天然幂等，无需键）', async () => {
        const request: InvokeRequest = { account: 'zhai-main', action: 'draft.update', body: { media_id: 'M' } }
        await expect(buildInvokeIdempotencyKey(request, undefined)).resolves.toBeNull()
    })

    it('6 个非幂等动作都能派生出 64 位键', async () => {
        const requests: readonly InvokeRequest[] = [
            { account: 'zhai-main', action: 'draft.add', body: { articles: [] } },
            { account: 'zhai-main', action: 'tag.create', body: { tag: { name: 'A' } } },
            { account: 'zhai-main', action: 'qrcode.create', body: { scene_str: 'x' } },
            {
                account: 'zhai-main',
                action: 'comment.reply.add',
                body: { msg_data_id: '1', user_comment_id: '2', content: 'c' },
            },
            {
                account: 'zhai-main',
                action: 'material.add_material',
                query: { type: 'image' },
                file: { name: 'a.png', mime: 'image/png', dataBase64: 'AAAA' },
            },
            {
                account: 'zhai-main',
                action: 'freepublish.submit',
                body: { media_id: 'M' },
                operationKey: 'freepublish:M',
            },
        ]
        for (const request of requests) {
            const key = await buildInvokeIdempotencyKey(request, createMemoryStore())
            expect(key, request.action).not.toBeNull()
            expect(key, request.action).toHaveLength(64)
        }
    })

    it('发布类动作缺少 operationKey 时直接拒绝', async () => {
        const request: InvokeRequest = { account: 'zhai-main', action: 'freepublish.submit', body: { media_id: 'M' } }
        await expect(buildInvokeIdempotencyKey(request, createMemoryStore())).rejects.toMatchObject({
            code: 'IDEMPOTENCY_KEY_REQUIRED',
        })
    })

    it('发布类动作缺少操作 ID 存储时同样拒绝', async () => {
        const request: InvokeRequest = {
            account: 'zhai-main',
            action: 'freepublish.submit',
            body: { media_id: 'M' },
            operationKey: 'freepublish:M',
        }
        await expect(buildInvokeIdempotencyKey(request, undefined)).rejects.toMatchObject({
            code: 'IDEMPOTENCY_KEY_REQUIRED',
        })
    })

    it('同一操作重试拿到同一个键', async () => {
        const store = createMemoryStore()
        const request: InvokeRequest = {
            account: 'zhai-main',
            action: 'freepublish.submit',
            body: { media_id: 'M' },
            operationKey: 'freepublish:M',
        }
        const first = await buildInvokeIdempotencyKey(request, store)
        const second = await buildInvokeIdempotencyKey(request, store)
        expect(second).toBe(first)
    })

    it('内容变化产生新键', async () => {
        const store = createMemoryStore()
        const first = await buildInvokeIdempotencyKey(
            { account: 'zhai-main', action: 'draft.add', body: { articles: [{ title: 'A' }] } },
            store,
        )
        const second = await buildInvokeIdempotencyKey(
            { account: 'zhai-main', action: 'draft.add', body: { articles: [{ title: 'B' }] } },
            store,
        )
        expect(second).not.toBe(first)
    })
})
