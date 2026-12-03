/**
 * Markdown 标题策略：一级标题优先，缺失时统一取正文前 20 字。
 * 复用约定：无 h1 时复用共享文本规整折叠空白后截断，供索引、笔记、作品、公众号与素材标签共用；
 * 只读显式一级标题的场景另用 parseHeadingTitle，供文件重命名等不能按摘要猜标题的调用方。
 * 关键约束：正文全为空白时返回空串，由调用方按自身口径回退文件名或库内标题。
 */
import { readNormalizedText } from './text'

/** 无一级标题时取正文前 20 字作为标题 */
const TITLE_FALLBACK_LENGTH = 20

/** 提取正文首个一级标题；没有一级标题时返回空串，供只认显式标题的调用方使用 */
export function parseHeadingTitle(body: string): string {
    const heading = /^\uFEFF?#[ \t]+(.+)$/mu.exec(body)
    return heading?.[1]?.trim() ?? ''
}

/**
 * 提取标题：优先正文首个一级标题，没有一级标题时取正文前 20 字。
 * 关键约束：摘要折叠空白后按字符数截断；正文全为空白时返回空串，
 * 由调用方按自身口径回退文件名或库内标题。
 */
export function parseTitle(body: string): string {
    const source = body.replace(/^\uFEFF/u, '')
    const title = parseHeadingTitle(source)
    return title.length > 0 ? title : readNormalizedText(source, TITLE_FALLBACK_LENGTH)
}
