/**
 * 文本规整：把不可信字符串折叠连续空白并截断到上限，供各契约模块的展示字段共用。
 * 复用约定：零依赖纯函数，宿主与 Webview 均可引用；各字段只保留自己的上限常量与薄包装。
 * 关键约束：非字符串一律返回空串，由调用方判定该字段是否合法，本函数不兜底成默认值。
 */

/** 折叠连续空白（含换行）为单个空格，去首尾空白后截断到上限 */
export function readNormalizedText(value: unknown, maxLength: number): string {
    if (typeof value !== 'string') {
        return ''
    }
    return value.replace(/\s+/g, ' ').trim().slice(0, maxLength)
}

/** UTF-8 字节数：按字节设限时不能用字符数近似 */
export function readUtf8ByteLength(value: string): number {
    return new TextEncoder().encode(value).length
}
