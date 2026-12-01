/**
 * 存储根相关的 HTML meta 名：宿主写进 webview 文档，前端按此读取基址与文件系统根。
 * 复用约定：单一来源，资源解析与展示折算都从此引用，不在各自模块重复字面量。
 */

/** 存储根基址的 meta 名：webview 侧按此读取 */
export const STORAGE_BASE_META = 'zhai-storage-base'

/** 存储根文件系统路径的 meta 名：展示层据此把绝对路径裁回相对路径 */
export const STORAGE_ROOT_META = 'zhai-storage-root'
