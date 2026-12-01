/**
 * 界面错误提示出口：sonner toast。
 * 复用约定：纯文案归一函数在 errorText.ts（零依赖，宿主与 Webview 共用），本文件只承担前端提示。
 * 关键约束：本文件顶层 import sonner（依赖 React 与 DOM），只能在前端 webview 引用；
 * 扩展宿主 Node 侧直接引用 errorText.ts，不要引用本文件。
 */
import { toast } from 'sonner'
import { toErrorText } from './errorText'

/** 统一错误提示：文案口径与 toErrorText 一致，避免内联三元在各页面散落 */
export function toastError(cause: unknown): void {
    toast.error(toErrorText(cause))
}
