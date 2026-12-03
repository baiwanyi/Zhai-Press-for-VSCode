/**
 * Markdown 元数据：标题、标签与字数共用同一套口径。
 * 复用约定：标题取共享标题策略，标签取「### 题材」段，字数去代码块、Markdown 标记与空白；
 * 宿主专属的内容 hash 不放进本层，避免把 node:crypto 带进 Webview 可达图。
 * 关键约束：标签拆项按顿号、逗号、分号与斜杠，段落终点是一级到六级标题。
 */
import { splitFrontmatter } from './frontmatter'
import { parseTitle } from './heading'

export interface FileMeta {
    title: string
    wordCount: number
    tags: string[]
}

/** 题材字段标题：作品文档正文以三级标题承载该字段 */
const GENRES_HEADING_PATTERN = /^###[ \t]+题材[ \t]*$/mu

/**
 * 解析正文里的标签：取「### 题材」段首个非空行，按常见分隔符拆项。
 * 段落终点是一级到六级标题，避免把后续字段读进来。
 */
export function parseBodyTags(body: string): string[] {
    const matched = GENRES_HEADING_PATTERN.exec(body)
    if (matched === null) {
        return []
    }
    const rest = body.slice(matched.index + matched[0].length)
    const section = /^#{1,6}[ \t]+/mu.exec(rest)
    const content = section === null ? rest : rest.slice(0, section.index)
    const line =
        content
            .split(/\r?\n/u)
            .find((item) => item.trim().length > 0)
            ?.trim() ?? ''
    if (line.length === 0) {
        return []
    }
    return line
        .split(/[、,，;；/]/u)
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
}

/** 统计字数：去除 Markdown 标记与空白后的字符数（中英文统一近似值） */
export function countWords(body: string): number {
    return body
        .replace(/```[\s\S]*?```/g, '')
        .replace(/[#>*`~\-[\]()!|]/g, '')
        .replace(/\s/g, '').length
}

/** 解析 Markdown 元数据：先剥 frontmatter，hash 由宿主侧在完整原文上补齐 */
export function parseMarkdownMeta(content: string, fileName: string): FileMeta {
    const body = splitFrontmatter(content).body
    const title = parseTitle(body)
    return {
        title: title.length > 0 ? title : fileName,
        wordCount: countWords(body),
        tags: parseBodyTags(body),
    }
}
