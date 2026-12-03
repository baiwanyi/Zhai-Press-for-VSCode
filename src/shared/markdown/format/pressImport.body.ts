/**
 * 作品导入正文转义：把行首 Markdown 块级语法转成全角，避免正文被渲染成结构。
 * 复用约定：控制字符过滤取自 pressImport.text，不修改其他正文排版。
 * 关键约束：每个非空行独立成段；转义计数只来自实际替换行，供调用方生成 warning。
 */
import { stripControlChars } from './pressImport.text'

/** 行首块级符号的全角等价：转义后 Markdown 不再把该行识别为结构 */
const FULLWIDTH_SYMBOLS: Readonly<Record<string, string>> = {
    '#': '＃',
    '-': '－',
    '*': '＊',
    '+': '＋',
    '>': '＞',
    '|': '｜',
    _: '＿',
    '`': '｀',
    '~': '～',
    '=': '＝',
    '<': '＜',
    '[': '［',
}

/** 有序列表标记：数字 + 点或右括号 + 空白，点与括号须换成全角才能破坏语法 */
const ORDERED_LIST_PATTERN = /^(\d{1,9})([.)])(?:\s|$)/u

/** 其余行首块级语法：无序列表、分隔线、代码围栏、引用、表格、Setext 下划线、HTML 块与链接定义 */
const BLOCK_START_PATTERNS: readonly RegExp[] = [
    /^[-*+](?:\s|$)/u,
    /^([-*_])\1{2,}$/u,
    /^(?:`{3,}|~{3,})/u,
    /^>/u,
    /^\|/u,
    /^={2,}$/u,
    /^<[a-zA-Z/!]/u,
    /^\[[^\]]+\]:\s/u,
]

/** 把行首字符换成全角等价：只用于块级符号，转换后 Markdown 不再识别为结构 */
function escapeLeadingSymbol(line: string): string {
    const first = line.slice(0, 1)
    const replacement = FULLWIDTH_SYMBOLS[first]
    return replacement === undefined ? line : `${replacement}${line.slice(1)}`
}

/**
 * 破坏正文行首的 Markdown 块级语法：命中则返回转义后的行，未命中返回 null。
 * 只替换触发字符（标题井号、有序列表的点或括号、其余符号的首字符），其余排版原样保留。
 */
function escapeBlockSyntax(line: string): string | null {
    if (line.startsWith('#')) {
        return `＃${line.slice(1)}`
    }
    const ordered = ORDERED_LIST_PATTERN.exec(line)
    if (ordered !== null) {
        const digits = ordered[1] ?? ''
        const marker = (ordered[2] ?? '.') === ')' ? '）' : '．'
        return `${digits}${marker}${line.slice(digits.length + 1)}`
    }
    if (BLOCK_START_PATTERNS.some((pattern) => pattern.test(line))) {
        return escapeLeadingSymbol(line)
    }
    return null
}

/** 把正文行转为段落文本：每个非空行独立成段，行首块级符号转全角避免被渲染成结构 */
export function buildBody(lines: string[], escapeCounter: { count: number }): string {
    const paragraphs: string[] = []
    for (const line of lines) {
        const trimmed = stripControlChars(line).trim()
        if (trimmed.length === 0) {
            continue
        }
        const escaped = escapeBlockSyntax(trimmed)
        if (escaped !== null) {
            escapeCounter.count += 1
            paragraphs.push(escaped)
            continue
        }
        paragraphs.push(trimmed)
    }
    return paragraphs.join('\n\n')
}
