/**
 * 公众号模块的一次性升级清理：中转版本不再需要本地 AppSecret，升级时删除历史残留。
 * 复用约定：用 globalState 的版本标记保证「每个用户只清一次」，跨工作区共享；
 * 清理失败不写标记，下次激活会重试，避免半途失败留下永久残留。
 * 关键约束：只删本模块自己的 `zhai.wechat.appSecret.` 前缀键，不得触碰其它模块密钥；
 * 键枚举失败或删除失败都只记日志，不阻断激活。
 */
import { logger } from '@modules/common/logger'
import type * as vscode from 'vscode'

/** 历史 AppSecret 键前缀，与 credentials.ts 的 SECRET_KEY_PREFIX 保持一致 */
const LEGACY_SECRET_PREFIX = 'zhai.wechat.appSecret.'

/** 迁移完成的标记键：值为清理时的扩展版本 */
const MIGRATION_KEY = 'zhai.wechat.legacySecretCleanupVersion'

export interface WechatUpgradeDeps {
    readonly secrets: vscode.SecretStorage
    readonly state: vscode.Memento
    /** 当前扩展版本，仅用于标记与日志，不参与「是否已迁移」判定 */
    readonly version: string
}

/**
 * 清理历史 AppSecret 残留。返回是否实际执行了清理（已迁移过返回 false）。
 * 使用 Promise.all 并行删除：键数量随账号数增长，串行会拉长激活时间。
 */
export async function cleanupLegacyWechatSecrets(deps: WechatUpgradeDeps): Promise<boolean> {
    if (deps.state.get<string>(MIGRATION_KEY) !== undefined) {
        return false
    }

    let keys: readonly string[]
    try {
        keys = await deps.secrets.keys()
    } catch (error) {
        logger.warn(`读取 SecretStorage 键列表失败，跳过本次公众号密钥清理：${describeError(error)}`)
        return false
    }

    const legacyKeys = keys.filter((key) => key.startsWith(LEGACY_SECRET_PREFIX))
    const results = await Promise.allSettled(legacyKeys.map((key) => deps.secrets.delete(key)))
    const failed = results.filter((result) => result.status === 'rejected')
    if (failed.length > 0) {
        logger.warn(`公众号历史密钥清理失败 ${String(failed.length)}/${String(legacyKeys.length)} 项，下次激活重试`)
        return false
    }

    await deps.state.update(MIGRATION_KEY, deps.version)
    logger.info(`公众号历史 AppSecret 清理完成：${String(legacyKeys.length)} 项（扩展版本 ${deps.version}）`)
    return true
}

function describeError(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}
