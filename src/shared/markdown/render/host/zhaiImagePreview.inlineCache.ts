/**
 * Markdown 预览图片内联缓存：按文件元数据判定是否重读，超出上限按 FIFO 淘汰。
 * 复用约定：只处理 node:fs 能读取的本地图片，MIME 白名单之外的扩展名返回 null。
 * 关键约束：缓存单例按绝对路径索引，mtime/ctime/inode/size 任一变化即重新读取；
 * 更新已有 key 时不淘汰最旧项，避免缓存刷新误伤无关图片。
 */
import * as fs from 'node:fs'

/** 单文件内联上限：覆盖 2K 级出图，再大 base64 会让预览明显卡顿，改走相对路径兜底 */
export const MAX_INLINE_BYTES = 8 * 1024 * 1024

/** 内联缓存条目上限：一屏预览通常十几张图，留两倍余量，超出按写入顺序淘汰最早的 */
const MAX_INLINE_CACHE = 32

/** 内联缓存总字节上限：base64 会放大三分之一，按原始文件体积限制总占用，超出按 FIFO 淘汰 */
const MAX_INLINE_CACHE_BYTES = 16 * 1024 * 1024

/** 扩展名 → MIME：不在表内的扩展名不内联，避免浏览器拿到不认识的 data URI */
const MIME_TYPES: Readonly<Record<string, string>> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
    avif: 'image/avif',
    svg: 'image/svg+xml',
}

/** 内联缓存：mtime、创建时间、inode 与体积任一变化即视为换过文件，重新读取 */
interface InlineCacheEntry {
    mtimeMs: number
    ctimeMs: number
    ino: number
    size: number
    dataUri: string
}

const inlineCache = new Map<string, InlineCacheEntry>()
let cachedBytes = 0

/**
 * 把图片读成 data URI：预览 webview 只放行白名单内的资源，data URI 不受该限制。
 * 返回 null 表示不适合内联（扩展名未知、超过上限、读取失败），由调用方降级。
 */
export function toInlineDataUri(absolutePath: string, ext: string): string | null {
    const mime = MIME_TYPES[ext]
    if (mime === undefined) {
        return null
    }
    try {
        const stat = fs.statSync(absolutePath)
        if (!stat.isFile() || stat.size > MAX_INLINE_BYTES) {
            return null
        }
        const cached = inlineCache.get(absolutePath)
        if (
            cached !== undefined &&
            cached.mtimeMs === stat.mtimeMs &&
            cached.ctimeMs === stat.ctimeMs &&
            cached.ino === stat.ino &&
            cached.size === stat.size
        ) {
            return cached.dataUri
        }
        const dataUri = `data:${mime};base64,${fs.readFileSync(absolutePath).toString('base64')}`
        const evictOldest = (): void => {
            const oldest = inlineCache.keys().next()
            if (!oldest.done) {
                const removed = inlineCache.get(oldest.value)
                inlineCache.delete(oldest.value)
                if (removed !== undefined) {
                    cachedBytes -= removed.size
                }
            }
        }
        const previous = inlineCache.get(absolutePath)
        if (previous !== undefined) {
            cachedBytes -= previous.size
        }
        while (
            inlineCache.size >= MAX_INLINE_CACHE ||
            cachedBytes + stat.size > MAX_INLINE_CACHE_BYTES
        ) {
            evictOldest()
        }
        inlineCache.set(absolutePath, {
            mtimeMs: stat.mtimeMs,
            ctimeMs: stat.ctimeMs,
            ino: stat.ino,
            size: stat.size,
            dataUri,
        })
        cachedBytes += stat.size
        return dataUri
    } catch {
        // 文件不存在或不可读：交给相对路径 / file:// 兜底，不让整篇预览渲染失败
        return null
    }
}
