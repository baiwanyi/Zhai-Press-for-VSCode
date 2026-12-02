/**
 * 宿主操作反馈订阅：把宿主经 state 广播下发的 toast 载荷转成 sonner 提示。
 * 复用约定：两个 Webview 根各挂一次，页面内不再各自订阅宿主反馈，避免同一条提示重复弹出；
 * 级别到提示函数的映射走 @webview/components/Toast 的具名导出，不直接引用 sonner。
 * 关键约束：只处理 channel 为 toast 的广播，载荷经 isToastPayload 收窄后再展示。
 */
import { useEffect } from 'react'
import { isToastPayload } from '@shared/types/messages'
import { onState } from '@shared/utils/bridge'
import { toastError, toastInfo, toastSuccess, toastWarning } from '@webview/components/Toast'

/** 宿主反馈级别到提示函数的映射 */
const TOAST_BY_LEVEL = {
    success: toastSuccess,
    info: toastInfo,
    warning: toastWarning,
    error: toastError,
} as const

export function useHostToast(): void {
    useEffect(
        () =>
            onState((message) => {
                if (message.channel !== 'toast' || !isToastPayload(message.payload)) {
                    return
                }
                const { level, message: text } = message.payload
                TOAST_BY_LEVEL[level](text)
            }),
        [],
    )
}
