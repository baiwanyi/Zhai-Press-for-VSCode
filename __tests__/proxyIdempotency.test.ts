/**
 * 幂等键派生单测：规范化、稳定性、内容敏感性与操作 ID 持久化。
 * 关键约束：与云端共用 `__tests__/vectors/idempotency.json`，不再各自内联副本；
 * 操作 ID 一旦落库，重试时必须复用同一个值，否则发布类操作会被重复执行。
 */
import { describe, expect, it } from 'vitest'
import {
    canonicalJson,
    createOperationId,
    deriveIdempotencyKey,
    resolveOperationId,
} from '@modules/wechat/proxyIdempotency'
import type { OperationIdStore } from '@modules/wechat/proxyIdempotency'
import vectors from './vectors/idempotency.json'

/** 内存版操作 ID 存储，模拟插件的本地操作记录 */
function createMemoryStore(): OperationIdStore & { readonly entries: Map<string, string> } {
    const entries = new Map<string, string>()
    return {
        entries,
        read: (operationKey: string): Promise<string | null> => Promise.resolve(entries.get(operationKey) ?? null),
        write: (operationKey: string, operationId: string): Promise<void> => {
            entries.set(operationKey, operationId)
            return Promise.resolve()
        },
    }
}

/** 与云端共用的 12 组向量，来源为同一份 JSON */
const VECTORS: readonly { action: string; account: string; payload: unknown }[] = vectors

describe('canonicalJson', () => {
    it('键序不同但语义相同得到同一串', () => {
        const left = canonicalJson({ b: 1, a: 2, c: { z: 3, y: 4 } })
        const right = canonicalJson({ a: 2, c: { y: 4, z: 3 }, b: 1 })
        expect(left).toBe(right)
        expect(left).toBe('{"a":2,"b":1,"c":{"y":4,"z":3}}')
    })

    it('数组顺序不参与排序', () => {
        expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]))
    })
})

describe('deriveIdempotencyKey', () => {
    it('12 组向量派生出互不相同的键', () => {
        const keys = VECTORS.map((vector) => deriveIdempotencyKey(vector.action, vector.account, vector.payload))
        expect(new Set(keys).size).toBe(VECTORS.length)
        for (const key of keys) {
            expect(key).toHaveLength(64)
        }
    })

    it('同一输入重复派生结果稳定', () => {
        for (const vector of VECTORS) {
            const first = deriveIdempotencyKey(vector.action, vector.account, vector.payload)
            const second = deriveIdempotencyKey(vector.action, vector.account, vector.payload)
            expect(first, vector.action).toBe(second)
        }
    })

    it('键序变化不改变键值', () => {
        const left = deriveIdempotencyKey('tag.create', 'zhai-main', { b: 2, a: 1 })
        const right = deriveIdempotencyKey('tag.create', 'zhai-main', { a: 1, b: 2 })
        expect(left).toBe(right)
    })

    it('内容变化改变键值', () => {
        const left = deriveIdempotencyKey('tag.create', 'zhai-main', { tag: { name: 'A' } })
        const right = deriveIdempotencyKey('tag.create', 'zhai-main', { tag: { name: 'A ' } })
        expect(left).not.toBe(right)
    })

    it('动作不同导致键值不同（同 payload 不串号）', () => {
        const payload = { media_id: 'MEDIA' }
        expect(deriveIdempotencyKey('draft.add', 'zhai-main', payload)).not.toBe(
            deriveIdempotencyKey('freepublish.submit', 'zhai-main', payload),
        )
    })
})

describe('resolveOperationId', () => {
    it('首次调用生成并落库', async () => {
        const store = createMemoryStore()
        const operationId = await resolveOperationId(store, 'freepublish:MEDIA', () => 'op-fixed')
        expect(operationId).toBe('op-fixed')
        expect(store.entries.get('freepublish:MEDIA')).toBe('op-fixed')
    })

    it('重试时复用同一个操作 ID', async () => {
        const store = createMemoryStore()
        const first = await resolveOperationId(store, 'freepublish:MEDIA', () => 'op-first')
        const second = await resolveOperationId(store, 'freepublish:MEDIA', () => 'op-second')
        expect(second).toBe(first)
    })

    it('不同业务键对应不同操作 ID', async () => {
        const store = createMemoryStore()
        const first = await resolveOperationId(store, 'freepublish:A', () => 'op-a')
        const second = await resolveOperationId(store, 'freepublish:B', () => 'op-b')
        expect(first).not.toBe(second)
    })

    it('默认生成器产出非空标识', () => {
        expect(createOperationId().length).toBeGreaterThan(8)
        expect(createOperationId()).not.toBe(createOperationId())
    })
})
