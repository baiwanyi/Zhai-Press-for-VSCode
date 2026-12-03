/**
 * 作品导入编排：按卷标记与章节标记切分文本，生成可落盘的章节列表与告警。
 * 复用约定：文本归一化、标题识别、片段命名与正文转义分别取自同目录的内部模块。
 * 关键约束：前导内容超过阈值才保留为「前言」；无卷标记时全部章节归入默认卷；全程不抛错，异常以 warnings 回报。
 */
import { countWords } from '@shared/markdown/core/meta'
import { buildBody } from './pressImport.body'
import { isReliableChapter, readHeading } from './pressImport.headings'
import { sanitizeSegment, toOrderPrefix } from './pressImport.segment'
import { normalizeHeadingLine } from './pressImport.text'

/** 前导内容保留阈值：书名页、目录等短内容丢弃，超过该长度才作为「前言」保留 */
const PREAMBLE_KEEP_THRESHOLD = 200

/** 全文没有卷标记时的兜底卷名：与作品骨架「章节一律在卷下」保持一致 */
const FALLBACK_VOLUME_NAME = '默认卷'

/** 单个章节的解析结果 */
export interface ParsedChapter {
    /** 全局序号，从 1 开始，决定文件名前缀与排序 */
    order: number
    /** 卷目录名（含两位序号前缀）：解析结果总带卷，无卷标记时归入默认卷 */
    volumeDir: string
    /** 章节标题：标题行归一化后的写法，用于一级标题 */
    title: string
    /** 正文段落：段落之间以空行分隔 */
    body: string
    /** 正文字符数：与索引库口径一致 */
    charCount: number
}

/** 整本小说的解析结果 */
export interface ParsedNovel {
    chapters: ParsedChapter[]
    /** 出现过的卷目录名，按原文顺序去重 */
    volumeDirs: string[]
    /** 全书正文字符数（含被丢弃的前导内容，便于核对是否有内容丢失） */
    totalChars: number
    /** 解析告警：前导内容丢弃、标题转义等，逐条展示给用户 */
    warnings: string[]
}

/** 累积中的章节：正文行先缓存，遇到下一个标记再成型 */
interface DraftChapter {
    title: string
    volumeDir: string
    lines: string[]
}

/** 把累积章节成型为解析结果 */
function finalizeChapter(draft: DraftChapter, order: number, escapeCounter: { count: number }): ParsedChapter {
    const body = buildBody(draft.lines, escapeCounter)
    return {
        order,
        volumeDir: draft.volumeDir,
        title: draft.title,
        body,
        charCount: countWords(body),
    }
}

/**
 * 解析整本小说：卷标记改变后续章节的落点，章节标记切段，其余行归入当前章正文。
 * 首个章节标记之前的内容视为前导（书名页、目录），超过阈值才保留为「前言」，
 * 否则丢弃并把字数计入 warnings，保证用户能看出丢了多少内容。
 */
export function parseNovel(text: string): ParsedNovel {
    const warnings: string[] = []
    const escapeCounter = { count: 0 }
    const chapters: ParsedChapter[] = []
    const volumeDirs: string[] = []
    const preambleLines: string[] = []
    let current: DraftChapter | null = null
    let currentVolumeDir = ''
    let volumeOrder = 0
    /** 当前卷内已出现的最新章号：弱格式标题的章号回退时按正文引用处理 */
    let lastChapterNumber = 0

    const flush = (): void => {
        if (current === null) {
            return
        }
        chapters.push(finalizeChapter(current, chapters.length + 1, escapeCounter))
        current = null
    }

    const applyVolume = (name: string): void => {
        flush()
        volumeOrder += 1
        lastChapterNumber = 0
        const cleaned = sanitizeSegment(name)
        const volumeName = cleaned.length > 0 ? cleaned : `卷${String(volumeOrder)}`
        currentVolumeDir = `${toOrderPrefix(volumeOrder)}-${volumeName}`
        if (!volumeDirs.includes(currentVolumeDir)) {
            volumeDirs.push(currentVolumeDir)
        }
    }

    for (const rawLine of text.split(/\r?\n/u)) {
        const heading = readHeading(normalizeHeadingLine(rawLine))
        if (heading !== null && heading.volumeName !== null) {
            applyVolume(heading.volumeName)
            if (heading.chapterTitle === null) {
                continue
            }
        }
        if (heading !== null && heading.chapterTitle !== null && isReliableChapter(heading, lastChapterNumber)) {
            flush()
            current = { title: heading.chapterTitle, volumeDir: currentVolumeDir, lines: [] }
            if (heading.chapterNumber !== null) {
                lastChapterNumber = heading.chapterNumber
            }
            continue
        }
        if (current === null) {
            preambleLines.push(rawLine)
            continue
        }
        current.lines.push(rawLine)
    }
    flush()

    const preambleBody = buildBody(preambleLines, escapeCounter)
    const preambleChars = countWords(preambleBody)
    let totalChars = preambleChars
    for (const chapter of chapters) {
        totalChars += chapter.charCount
    }
    if (preambleChars > PREAMBLE_KEEP_THRESHOLD) {
        const preamble: ParsedChapter = {
            order: 1,
            // 前言不属于任何卷，落到首个卷下，避免在 Chapters 根目录出现散章
            volumeDir: volumeDirs[0] ?? currentVolumeDir,
            title: '前言',
            body: preambleBody,
            charCount: preambleChars,
        }
        chapters.unshift(preamble)
        // 前言占用序号 1，其余章节整体后移，保证文件名前缀连续
        chapters.forEach((chapter, index) => {
            chapter.order = index + 1
        })
        warnings.push(`首个章节标题之前有 ${String(preambleChars)} 字，已保留为「前言」`)
    } else if (preambleChars > 0) {
        warnings.push(`首个章节标题之前有 ${String(preambleChars)} 字（书名页或目录），已跳过`)
    }
    // 无卷标记的文本统一归入默认卷：作品骨架约定章节一律在卷下，避免根目录散章
    if (chapters.length > 0 && volumeDirs.length === 0) {
        const fallbackVolumeDir = `${toOrderPrefix(1)}-${FALLBACK_VOLUME_NAME}`
        for (const chapter of chapters) {
            chapter.volumeDir = fallbackVolumeDir
        }
        volumeDirs.push(fallbackVolumeDir)
        warnings.push(`未识别到卷标记，全部章节已归入「${FALLBACK_VOLUME_NAME}」`)
    }
    if (escapeCounter.count > 0) {
        warnings.push(
            `${String(escapeCounter.count)} 行以 Markdown 块级符号开头（# - * > | 等），已转全角，` +
                '避免被渲染成标题、列表、引用或表格',
        )
    }
    return { chapters, volumeDirs, totalChars, warnings }
}
