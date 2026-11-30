/**
 * 幂等键派生与操作 ID 持久化：让「同一次业务操作的重试」带上同一个键。
 * 复用约定：与云端共用同一份派生规则 `sha256(canonicalJson({ action, account, payload }))`，
 * 两端读取同一份 `__tests__/vectors/idempotency.json` 校验，避免各自内联副本漂移。
 * 关键约束：键必须稳定派生，**禁止随机生成**——随机键让每次重试都是新键，去重完全失效；
 * 无业务主键的操作（发布、群发）必须用发起前生成并落地的操作 ID，而不是当场新生成。
 */
import { createHash } from 'node:crypto'

/** 操作 ID 的持久化接口：由调用方用本地操作记录实现，保证重启后仍能取回 */
export interface OperationIdStore {
    /** 读取已持久化的操作 ID，不存在返回 null */
    read(operationKey: string): Promise<string | null>
    /** 写入操作 ID */
    write(operationKey: string, operationId: string): Promise<void>
}

/** 操作 ID 生成器：默认用 16 字节随机串 */
export type OperationIdGenerator = () => string

/** 默认操作 ID 生成器 */
export function createOperationId(): string {
    return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * 规范化 JSON：对象键按字典序排列、无多余空白。
 * 数组保持原序（顺序是业务语义的一部分），只对对象键排序。
 */
export function canonicalJson(value: unknown): string {
    return JSON.stringify(sortValue(value))
}

/** 递归排序对象键 */
function sortValue(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map((item: unknown) => sortValue(item))
    }
    if (value === null || typeof value !== 'object') {
        return value
    }
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) => {
        if (left < right) {
            return -1
        }
        return left > right ? 1 : 0
    })
    const sorted: Record<string, unknown> = {}
    for (const [key, item] of entries) {
        sorted[key] = sortValue(item)
    }
    return sorted
}

/**
 * 派生幂等键。
 * 把 action 与 account 一并纳入摘要：同一设备在不同动作上使用相同键值不会互相干扰，
 * 云端再按 `sha256(clientId:action:key)` 二次隔离。
 */
export function deriveIdempotencyKey(action: string, account: string, payload: unknown): string {
    return createHash('sha256').update(canonicalJson({ action, account, payload }), 'utf8').digest('hex')
}

/**
 * 取或创建操作 ID：同一次业务操作在重试时必须拿到同一个值。
 * @param operationKey 业务侧稳定标识，如 `freepublish:${mediaId}`
 */
export async function resolveOperationId(
    store: OperationIdStore,
    operationKey: string,
    generate: OperationIdGenerator = createOperationId,
): Promise<string> {
    const existing = await store.read(operationKey)
    if (existing !== null && existing.length > 0) {
        return existing
    }
    const created = generate()
    await store.write(operationKey, created)
    return created
}
