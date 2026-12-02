/**
 * 错误文案归一：零依赖纯函数，宿主 Node 侧与 Webview 均可引用。
 * 复用约定：只做「异常对象 / 详情串 → 可展示文案」的收窄，不依赖 sonner、React 或 DOM；
 * 界面提示出口由 @webview/components/Toast 单独承担，避免把前端环境拖进扩展进程。
 * 关键约束：诊断文案保留 code 前缀，用户提示文案只用 message，不把英文原因码塞进提示条。
 */

interface CodedError {
    code: string
    message: string
}

/** 结构化读取 code：不依赖具体错误类 */
function readCodedError(cause: unknown): CodedError | null {
    if (!(cause instanceof Error) || !('code' in cause)) {
        return null
    }
    const code: unknown = (cause as { code?: unknown }).code
    return typeof code === 'string' && code.length > 0 ? { code, message: cause.message } : null
}

/** 错误文案归一：Error 取 message，其余形态兜底转字符串 */
export function toErrorText(cause: unknown): string {
    return cause instanceof Error ? cause.message : String(cause)
}

/**
 * 界面错误详情兜底：null 与空白串都视为「未给详情」，返回可展示文案。
 * 与 toErrorText 的分工：toErrorText 归一异常对象，本函数归一「即将渲染到界面」的详情串。
 */
export function toErrorDetail(error: string | null, fallback = '宿主未返回错误详情'): string {
    return error === null || error.trim() === '' ? fallback : error
}

/** 用户提示文案：只有带 code 的宿主业务错误用其 message，其余一律用调用方兜底 */
export function toHostErrorText(cause: unknown, fallback: string): string {
    const coded = readCodedError(cause)
    return coded === null ? fallback : coded.message
}

/** 诊断文案：带 code 时输出「code：message」，普通 Error 取 message，其余兜底 */
export function describeError(cause: unknown, fallback: string): string {
    const coded = readCodedError(cause)
    if (coded !== null) {
        return `${coded.code}：${coded.message}`
    }
    return cause instanceof Error ? cause.message : fallback
}
