/**
 * 公众号弹窗的 onOpenChange 适配：把 Radix 的开合回传收窄成「只在关闭时清空目标」。
 * 复用约定：各弹窗共用同一个适配函数，不重复定义账号与文章的展示口径。
 * 关键约束：打开动作不得清掉弹窗目标，否则弹窗会在打开瞬间被置空。
 */

/** 弹窗 onOpenChange 适配：只在关闭时清空目标，避免打开瞬间把目标清掉 */
export function closeWhenHidden(close: () => void): (open: boolean) => void {
    return (open) => {
        if (!open) {
            close()
        }
    }
}
