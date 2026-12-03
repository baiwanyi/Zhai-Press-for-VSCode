/**
 * Markdown frontmatter 边界识别：把文档开头的 `---` 元数据块与正文切开，供编辑器快照、校对取正文与落盘清洗共用。
 * 复用约定：只做文本切分，不解析 YAML——本项目的文档不写 frontmatter 字段，元数据内容对调用方不可见；
 * 返回的 offset 即正文起点，调用方据此换算块偏移、检查区间与正文起点。
 * 关键约束：首行必须恰好是 `---`（允许 CRLF），闭合行必须是独立的 `---`（允许行尾空白），
 * `---abc` 这类内容不算闭合；走到文末仍无闭合行时按「无 frontmatter」处理，避免把正文开头的分隔线当成元信息整段跳过。
 */

/** 元数据块边界：首行与闭合行都用这三个连字符 */
const FENCE = '---'

/** frontmatter 切分结果 */
export interface FrontmatterSplit {
    /** 元数据块原文，含首尾 `---` 与其后的换行；无 frontmatter 时为空串 */
    frontmatter: string
    /** 正文原文；无 frontmatter 时去掉 BOM */
    body: string
    /** 正文在全文中的起始偏移；BOM 算在 frontmatter 与 offset 内 */
    offset: number
}

/** 无 frontmatter 的切分结果：正文去掉 BOM，offset 保留 BOM 长度 */
function withoutFrontmatter(text: string, bomLength: number): FrontmatterSplit {
    return { frontmatter: '', body: text.slice(bomLength), offset: bomLength }
}

/**
 * 拆分 frontmatter 与正文。
 * 逐行扫描而非单个正则：空元数据块（`---` 紧接 `---`）、CRLF 与行尾空白都在同一套判定里，
 * 编辑器、校对与落盘清洗不会再各认一套口径。
 */
export function splitFrontmatter(text: string): FrontmatterSplit {
    const bomLength = text.startsWith('\uFEFF') ? 1 : 0
    const source = text.slice(bomLength)
    if (!source.startsWith(`${FENCE}\n`) && !source.startsWith(`${FENCE}\r\n`)) {
        return withoutFrontmatter(text, bomLength)
    }
    let cursor = source.indexOf('\n') + 1
    while (cursor < source.length) {
        const lineEnd = source.indexOf('\n', cursor)
        const raw = lineEnd < 0 ? source.slice(cursor) : source.slice(cursor, lineEnd)
        if (raw.replace(/\r$/u, '').trimEnd() === FENCE) {
            const end = lineEnd < 0 ? source.length : lineEnd + 1
            const offset = bomLength + end
            return { frontmatter: text.slice(0, offset), body: source.slice(end), offset }
        }
        if (lineEnd < 0) {
            break
        }
        cursor = lineEnd + 1
    }
    return withoutFrontmatter(text, bomLength)
}
