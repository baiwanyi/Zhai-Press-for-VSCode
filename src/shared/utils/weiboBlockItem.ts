/**
 * 微博屏蔽名单的单项规则：零依赖叶子模块，供契约守卫与名单归一化共同引用。
 * 复用约定：条数与单条长度的上限、单项截断规则只在此定义，避免校验与归一化口径漂移。
 * 关键约束：名单项去首尾空白并截断到上限；空项由调用方按各自语义处理。
 */

/** 屏蔽名单条数上限：每条微博都要逐项比对，超大名单会拖慢滚动 */
export const WEIBO_BLOCK_LIST_MAX_ITEMS = 200

/** 单条名单长度上限：用户名与关键字都远短于此，超长项截断 */
export const WEIBO_BLOCK_LIST_ITEM_MAX_LENGTH = 200

/** 单项归一化：去首尾空白后截断到上限 */
export function normalizeWeiboBlockItem(raw: string): string {
    return raw.trim().slice(0, WEIBO_BLOCK_LIST_ITEM_MAX_LENGTH)
}
