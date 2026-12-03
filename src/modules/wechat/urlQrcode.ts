/**
 * 文章链接二维码：把已群发文章的永久链接渲染成内联图片，供素材库扫码在手机上打开。
 * 复用约定：编码交给 qrcode（成熟实现），输出与关注二维码同口径的 data URI，
 * 由 Webview 直接作为 img 源，绕开 CSP 对微信图片域名的限制。
 * 关键约束：内容只接受 http/https 且长度受限——调用方必须传库内的 article_url，不接受前端任意字符串；
 * 同一地址的结果在进程内缓存，重复扫码预览不重复编码。
 */
import { toDataURL } from 'qrcode'

/** 二维码承载地址的长度上限：文章永久链接远短于此，超长视为异常输入 */
const MAX_URL_LENGTH = 512

/** 渲染边长（像素）：与关注二维码的展示尺寸对齐，再小会影响手机端识别 */
const RENDER_WIDTH = 320

/** 地址 → data URI：仅缓存成功结果，失败可直接重试；容量有限，超出按写入顺序淘汰最早的 */
const CACHE = new Map<string, string>()
const CACHE_LIMIT = 128

/**
 * 把地址渲染成二维码 data URI。
 * 关键约束：非法协议与超长地址直接拒绝；编码失败抛给调用方统一提示，不返回占位图。
 */
export async function renderUrlQrcode(rawUrl: string): Promise<string> {
    let parsed: URL
    try {
        parsed = new URL(rawUrl)
    } catch {
        throw new Error('二维码内容不是合法地址')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('二维码内容只支持 http/https 地址')
    }
    if (rawUrl.length > MAX_URL_LENGTH) {
        throw new Error('二维码内容过长，无法生成')
    }
    const cached = CACHE.get(rawUrl)
    if (cached !== undefined) {
        return cached
    }
    const dataUrl = await toDataURL(rawUrl, {
        type: 'image/png',
        errorCorrectionLevel: 'M',
        margin: 1,
        width: RENDER_WIDTH,
    })
    if (!CACHE.has(rawUrl) && CACHE.size >= CACHE_LIMIT) {
        const oldest = CACHE.keys().next()
        if (!oldest.done) {
            CACHE.delete(oldest.value)
        }
    }
    CACHE.set(rawUrl, dataUrl)
    return dataUrl
}
