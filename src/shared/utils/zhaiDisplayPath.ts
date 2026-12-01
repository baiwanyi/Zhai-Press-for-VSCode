/**
 * @zhai\ 展示路径：把存储根下的绝对路径折算成可粘贴回输入框的展示形式。
 * 复用约定：展示路径恒用反斜杠，资源引用恒用正斜杠，两套写法不可互相喂入；
 * 存储根由调用方传入或从宿主注入的 meta 读取，本模块不自行解析文档内容。
 * 关键约束：绝对路径不在存储根下时原样返回，不在展示层猜测文件归属。
 */
import { STORAGE_ROOT_META } from '@shared/constants/storageMeta'

/** 展示前缀：悬浮提示里的完整路径写作 `@zhai\{存储根相对路径}` */
const ZHAI_DISPLAY_PREFIX = '@zhai\\'

/** 分隔符归一：比较与裁切都走正斜杠，避免同一路径出现两种写法 */
function toForwardSlashes(value: string): string {
    return value.replace(/[\\/]+/gu, '/')
}

/** 展示路径折算：把存储根下的绝对路径裁成相对路径，再统一成 `@zhai\` 反斜杠形式 */
export function formatZhaiDisplayPath(displayPath: string, storageRoot: string): string {
    const trimmed = displayPath.trim()
    if (trimmed.length === 0) {
        return trimmed
    }
    const target = toForwardSlashes(trimmed)
    const root = toForwardSlashes(storageRoot.trim()).replace(/\/+$/u, '')
    if (root.length > 0 && target.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
        return `${ZHAI_DISPLAY_PREFIX}${target.slice(root.length + 1).replace(/\//gu, '\\')}`
    }
    if (/^(?:[a-zA-Z]:\/|\/)/u.test(target)) {
        return trimmed
    }
    return `${ZHAI_DISPLAY_PREFIX}${target.replace(/\//gu, '\\')}`
}

/** 读取宿主注入的存储根文件系统路径：非 webview 环境或未注入时返回空串 */
export function readStorageRootPath(): string {
    if (typeof document === 'undefined') {
        return ''
    }
    const meta = document.querySelector(`meta[name="${STORAGE_ROOT_META}"]`)
    return meta?.getAttribute('content') ?? ''
}

/** 展示路径：取宿主注入的存储根后折算，供引用徽章与输入区芯片直接调用 */
export function toZhaiDisplayPath(displayPath: string): string {
    return formatZhaiDisplayPath(displayPath, readStorageRootPath())
}

/** 把正文里位于存储根下的绝对路径改写成 `@zhai\` 形式，其余文本原样保留 */
export function replaceStorageRootPaths(text: string, storageRoot: string): string {
    if (storageRoot.trim().length === 0) {
        return text
    }
    return text.replace(/[a-zA-Z]:[\\/][^\s<>"'`，。；、！？（）【】「」『』]+/gu, (token) =>
        formatZhaiDisplayPath(token, storageRoot),
    )
}
