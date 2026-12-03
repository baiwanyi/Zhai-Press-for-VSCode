/**
 * 作品文档分节与字段读取：标题切块、键值行、标题承载字段与段落兜底。
 * 复用约定：只服务作品解析器内部，所有领域解析共用同一套切块与字段口径。
 * 关键约束：同名标题按出现顺序保留；代码围栏内不切标题；首次出现的字段优先。
 */

import type { DocumentSection } from './pressDocument.types'

const HEADING_PATTERNS: Readonly<Record<number, RegExp>> = {
    1: /^#\s+(.+)$/m,
    2: /^##\s+(.+)$/,
    3: /^###\s+(.+)$/,
    4: /^####\s+(.+)$/,
    5: /^#####\s+(.+)$/,
    6: /^######\s+(.+)$/,
}

function splitSections(text: string, level: 1 | 2 | 3 | 4 | 5 | 6): DocumentSection[] {
    const pattern = HEADING_PATTERNS[level]
    if (pattern === undefined) {
        return []
    }
    const sections: DocumentSection[] = []
    let current: DocumentSection | null = null
    let isInFence = false
    for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (/^\s*(?:```|~~~)/u.test(trimmed)) {
            isInFence = !isInFence
            if (current !== null) {
                current.content += `${line}\n`
            }
            continue
        }
        if (isInFence) {
            if (current !== null) {
                current.content += `${line}\n`
            }
            continue
        }
        const heading = pattern.exec(trimmed)
        if (heading?.[1] !== undefined) {
            current = { title: heading[1].trim(), content: '' }
            sections.push(current)
            continue
        }
        if (current !== null) {
            current.content += `${line}\n`
        }
    }
    return sections
}

function readKeyValues(text: string): Map<string, string> {
    const values = new Map<string, string>()
    for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim()
        if (!/^[-*]\s+/u.test(trimmed)) {
            continue
        }
        for (const segment of trimmed.replace(/^[-*]\s+/u, '').split(/[｜|]/u)) {
            const matched = /^([^：:]{1,16})[：:]\s*(.+)$/u.exec(segment.trim())
            if (matched?.[1] === undefined || matched[2] === undefined) {
                continue
            }
            const key = matched[1].trim()
            const value = matched[2].trim()
            if (key.length > 0 && value.length > 0 && !values.has(key)) {
                values.set(key, value)
            }
        }
    }
    return values
}

function readHeadingFields(text: string): Map<string, string> {
    const values = new Map<string, string>()
    const setValue = (title: string, content: string): void => {
        const paragraphs = readParagraphs(content)
        // 段落之间保留空行：条目描述是多段正文，单换行会在往返后把两段粘成一段
        const value = paragraphs.length > 0 ? paragraphs.join('\n\n') : readPlainLines(content)
        if (value.length > 0 && !values.has(title)) {
            values.set(title, value)
        }
    }
    for (const section of splitSections(text, 3)) {
        const fields = splitSections(section.content, 4)
        if (fields.length === 0) {
            setValue(section.title, section.content)
            continue
        }
        const firstFieldLine = section.content.split(/\r?\n/u).findIndex((line) => /^####[ \t]+/u.test(line))
        if (firstFieldLine > 0) {
            setValue(section.title, section.content.split(/\r?\n/u).slice(0, firstFieldLine).join('\n'))
        }
        for (const field of fields) {
            setValue(field.title, field.content)
        }
    }
    return values
}

function readFirst(values: ReadonlyMap<string, string>, keys: readonly string[]): string | undefined {
    for (const key of keys) {
        const value = values.get(key)
        if (value !== undefined) {
            return value
        }
    }
    return undefined
}

function readParagraphs(text: string): string[] {
    return text
        .split(/\n\s*\n/)
        .map((paragraph) => paragraph.trim())
        .filter(
            (paragraph) =>
                paragraph.length > 0 &&
                !paragraph.startsWith('#') &&
                !paragraph.startsWith('>') &&
                !paragraph.startsWith('|') &&
                !/^[-*]\s+/u.test(paragraph),
        )
        .map((paragraph) => paragraph.replace(/\s*\n\s*/g, ''))
}

function readFirstParagraph(text: string): string {
    return readParagraphs(text)[0] ?? ''
}

function readPlainLines(text: string): string {
    return text
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#') && !line.startsWith('>'))
        .map((line) => line.replace(/^[-*]\s+/u, ''))
        .join('；')
}

function cutBeforeHeading(text: string, level: number): string {
    const pattern = new RegExp(`^#{${String(level)}}\\s+`, 'u')
    const lines = text.split(/\r?\n/u)
    const index = lines.findIndex((line) => pattern.test(line.trim()))
    return (index === -1 ? lines : lines.slice(0, index)).join('\n')
}

function readSectionBody(text: string): string {
    const paragraphs = readParagraphs(text)
    return paragraphs.length > 0 ? paragraphs.join('\n\n') : readPlainLines(text)
}

function readListItems(text: string): string[] {
    return text
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => /^[-*]\s+/u.test(line))
        .map((line) => line.replace(/^[-*]\s+/u, '').trim())
        .filter((line) => line.length > 0)
}

export {
    HEADING_PATTERNS,
    splitSections,
    readKeyValues,
    readHeadingFields,
    readFirst,
    readParagraphs,
    readFirstParagraph,
    readPlainLines,
    cutBeforeHeading,
    readSectionBody,
    readListItems,
}
