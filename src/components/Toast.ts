/**
 * 全局提示工具：统一收口 sonner 的全部提示状态，页面不各自直接引用 sonner。
 * 复用约定：各状态函数原样转发 sonner toast，保留 id / duration / action 等全部选项；
 * 异常提示经 @shared/utils/errorText 的 toErrorText 归一口径，避免内联三元在各页面散落。
 * 关键约束：本文件顶层依赖 sonner（React/DOM），扩展宿主 Node 侧不得引用；
 * 纯文案归一函数留在 shared 侧保持零前端依赖。
 */
import { toast } from 'sonner'
import { toErrorText } from '@shared/utils/errorText'
import type { ReactNode } from 'react'
import type { ExternalToast } from 'sonner'

/** 提示标题：字符串或可渲染节点 */
type ToastMessage = ReactNode

/** 异步提示配置：复制 sonner 的 PromiseData 形状，避免把第三方类型漏给调用方 */
interface ToastPromiseData<Data> {
    readonly loading?: string | ReactNode
    readonly success?: string | ReactNode | ((data: Data) => string | ReactNode)
    readonly error?: string | ReactNode
    readonly description?: string | ReactNode | ((data: Data) => string | ReactNode)
    readonly duration?: number
    readonly id?: string | number
}

/** 普通提示：无语义图标，用于中性通知 */
export function toastMessage(message: ToastMessage, options?: ExternalToast): void {
    toast(message, options)
}

/** 成功提示 */
export function toastSuccess(message: ToastMessage, options?: ExternalToast): void {
    toast.success(message, options)
}

/** 信息提示 */
export function toastInfo(message: ToastMessage, options?: ExternalToast): void {
    toast.info(message, options)
}

/** 警告提示 */
export function toastWarning(message: ToastMessage, options?: ExternalToast): void {
    toast.warning(message, options)
}

/** 加载提示：常配 id 与后续成功/失败提示复用同一条，返回提示 id */
export function toastLoading(message: ToastMessage, options?: ExternalToast): string | number {
    return toast.loading(message, options)
}

/** 关闭指定提示；不传 id 时由 sonner 决定关闭当前提示 */
export function toastDismiss(id?: string | number): void {
    toast.dismiss(id)
}

/** 异常提示：文案口径与 toErrorText 一致 */
export function toastError(cause: unknown, options?: ExternalToast): void {
    toast.error(toErrorText(cause), options)
}

/** 直接错误文案提示：调用方已有可展示文案时使用 */
export function toastFailure(message: ToastMessage, options?: ExternalToast): void {
    toast.error(message, options)
}

/** 异步流程提示：加载 → 成功 / 失败自动切换，返回 sonner 原生句柄（可 unwrap） */
export function toastPromise<Data>(
    promise: Promise<Data>,
    data: ToastPromiseData<Data>,
): ReturnType<typeof toast.promise<Data>> {
    return toast.promise(promise, data)
}
