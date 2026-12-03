/**
 * VS Code Markdown 预览图片插件公共入口：保留原有导入路径，实际实现按缓存、类型、地址解析与插件拆分。
 */
export { MAX_INLINE_BYTES } from './zhaiImagePreview.inlineCache'
export { resolvePreviewSrc } from './zhaiImagePreview.src'
export { zhaiImagePathPlugin } from './zhaiImagePreview.plugin'
export type { MarkdownItLike } from './zhaiImagePreview.types'
