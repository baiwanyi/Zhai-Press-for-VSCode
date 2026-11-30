/**
 * 公众号升级清理单元测试：验证历史 AppSecret 只清一次、只清本模块前缀、失败不写标记。
 * 复用约定：用内存 Memento 与 SecretStorage 桩，不依赖 VSCode 宿主。
 * 关键约束：其它模块的密钥必须原样保留；任何失败都不能让迁移标记提前落盘。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import type { Memento, SecretStorage } from 'vscode'
import { cleanupLegacyWechatSecrets } from '../src/modules/wechat/upgrade'

const LEGACY_KEY = 'zhai.wechat.appSecret.acc-1'
const OTHER_LEGACY_KEY = 'zhai.wechat.appSecret.acc-2'
const UNRELATED_KEY = 'unsplashAccessKey'
const MIGRATION_KEY = 'zhai.wechat.legacySecretCleanupVersion'

function createMemento(initial: Record<string, unknown> = {}): { state: Memento; entries: Map<string, unknown> } {
    const entries = new Map<string, unknown>(Object.entries(initial))
    const state: Memento = {
        keys: (): readonly string[] => [...entries.keys()],
        get<T>(key: string, defaultValue?: T): T | undefined {
            const value = entries.get(key)
            return (value ?? defaultValue) as T | undefined
        },
        update<T>(key: string, value: T): Thenable<void> {
            entries.set(key, value)
            return Promise.resolve()
        },
    }
    return { state, entries }
}

function createSecrets(keys: readonly string[], failOn?: string): { secrets: SecretStorage; deleted: string[] } {
    const store = new Map<string, string>(keys.map((key) => [key, 'secret-value']))
    const deleted: string[] = []
    const secrets: SecretStorage = {
        get: (key: string): Thenable<string | undefined> => Promise.resolve(store.get(key)),
        store: (key: string, value: string): Thenable<void> => {
            store.set(key, value)
            return Promise.resolve()
        },
        delete: (key: string): Thenable<void> => {
            if (key === failOn) {
                return Promise.reject(new Error('delete failed'))
            }
            deleted.push(key)
            store.delete(key)
            return Promise.resolve()
        },
        onDidChange: (): { dispose(): void } => ({ dispose: () => undefined }),
        keys: (): Thenable<string[]> => Promise.resolve([...store.keys()]),
    }
    return { secrets, deleted }
}

describe('公众号历史密钥清理', () => {
    beforeEach(() => {
        // 无模块级状态，留空只为结构统一
    })

    it('删除本模块前缀的键并保留其它模块密钥', async () => {
        const { state, entries } = createMemento()
        const { secrets, deleted } = createSecrets([LEGACY_KEY, OTHER_LEGACY_KEY, UNRELATED_KEY])
        const didRun = await cleanupLegacyWechatSecrets({ secrets, state, version: '0.1.0' })
        expect(didRun).toBe(true)
        expect(deleted.sort()).toEqual([LEGACY_KEY, OTHER_LEGACY_KEY].sort())
        expect(await secrets.get(UNRELATED_KEY)).toBe('secret-value')
        expect(entries.get(MIGRATION_KEY)).toBe('0.1.0')
    })

    it('已迁移过时不再执行', async () => {
        const { state } = createMemento({ [MIGRATION_KEY]: '0.0.9' })
        const { secrets, deleted } = createSecrets([LEGACY_KEY])
        const didRun = await cleanupLegacyWechatSecrets({ secrets, state, version: '0.1.0' })
        expect(didRun).toBe(false)
        expect(deleted).toEqual([])
    })

    it('删除失败时不写迁移标记，下次可重试', async () => {
        const { state, entries } = createMemento()
        const { secrets, deleted } = createSecrets([LEGACY_KEY, OTHER_LEGACY_KEY], OTHER_LEGACY_KEY)
        const didRun = await cleanupLegacyWechatSecrets({ secrets, state, version: '0.1.0' })
        expect(didRun).toBe(false)
        expect(deleted).toEqual([LEGACY_KEY])
        expect(entries.has(MIGRATION_KEY)).toBe(false)
    })

    it('没有历史键时仍写迁移标记', async () => {
        const { state, entries } = createMemento()
        const { secrets, deleted } = createSecrets([UNRELATED_KEY])
        const didRun = await cleanupLegacyWechatSecrets({ secrets, state, version: '0.1.0' })
        expect(didRun).toBe(true)
        expect(deleted).toEqual([])
        expect(entries.get(MIGRATION_KEY)).toBe('0.1.0')
    })
})
