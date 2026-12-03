/**
 * 宿主侧 Markdown 元数据：在共享元数据之上补内容 hash。
 * 复用约定：标题、标签与字数取 core/meta，hash 用 node:crypto 计算；本文件只由宿主侧引用，
 * 不进入 Webview 构建图。
 * 关键约束：hash 只取前 16 位十六进制，用于跳过无实质变更的重写，不用于安全校验。
 */
import { createHash } from 'node:crypto'
import { parseMarkdownMeta, type FileMeta as MarkdownMeta } from '../core/meta'

export interface FileMeta extends MarkdownMeta {
    hash: string
}

/** 计算 16 位十六进制内容 hash，用于跳过无实质变更的重写 */
export function contentHash(content: string): string {
    return createHash('sha256').update(content).digest('hex').slice(0, 16)
}

/** 解析 Markdown 文件内容为索引元数据；title 为空时回退到传入的文件名 */
export function parseFileMeta(content: string, fileName: string): FileMeta {
    return { ...parseMarkdownMeta(content, fileName), hash: contentHash(content) }
}
