/**
 * Markdown 文本规整：折叠连续空白并截断，供宿主与 Webview 的展示字段共用。
 * 复用约定：零依赖纯函数，调用方保留自己的上限常量与薄包装；
 * 非字符串一律返回空串，由调用方判定字段是否合法，本函数不兜底默认值。
 * 关键约束：按 Unicode 字符截断，UTF-8 字节上限另走 readUtf8ByteLength。
 */
export function readNormalizedText(value: unknown, maxLength: number): string {
    if (typeof value !== 'string') {
        return ''
    }
    return value.replace(/\s+/g, ' ').trim().slice(0, maxLength)
}

/** UTF-8 字节数：按字节设限时不能按字符数近似 */
export function readUtf8ByteLength(value: string): number {
    return new TextEncoder().encode(value).length
}
