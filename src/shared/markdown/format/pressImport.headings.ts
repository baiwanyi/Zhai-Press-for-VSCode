/**
 * 作品导入标题识别：卷标记、章节标记、可信度判断。
 * 复用约定：字符类、空白归一与中文数字解析取自 pressImport.text。
 * 关键约束：弱格式标题需章号前进，数字顿号需严格连续；引用式开头不切章，避免正文被误判为标题。
 */
import { NUMBER_CHARS, readNumberValue } from './pressImport.text'

/** 卷标记：第N卷 / 第N部 / 卷N，兼容「卷一 风起」这类省略「第」的写法 */
const VOLUME_MARK_PATTERN = new RegExp(`^(?:第\\s*[${NUMBER_CHARS}]+\\s*[卷部]|卷\\s*[${NUMBER_CHARS}]+)`, 'u')

/** 编号章节标记：第N章/回/节/话、Chapter N，捕获组为章号原文 */
const NUMBERED_CHAPTER_PATTERN = new RegExp(`^(?:第\\s*([${NUMBER_CHARS}]+)\\s*[章回节话]|Chapter\\s*(\\d+))`, 'iu')

/** 任意位置的编号章节标记：用于拆开「卷名与章名写在同一行」的标题 */
const CHAPTER_MARK_ANYWHERE_PATTERN = new RegExp(`第\\s*[${NUMBER_CHARS}]+\\s*[章回节话]`, 'u')

/** 无编号的特殊章节名：标号之后须为行尾或分隔符，避免命中以「序言」开头的正文句 */
const SPECIAL_CHAPTER_PATTERN =
    /^(?:楔子|序章|序言|序幕|引子|引言|尾声|终章|尾章|后记|番外(?:篇)?|外传)(?=$|[\s:：、.．·-])/u

/** 数字顿号标题：1、标题 / 001. 标题 */
const NUMBERED_LIST_PATTERN = /^(\d{1,4})\s*[、．.](?=\s*\S)/u

/** 标号与标题之间的分隔符：紧跟分隔符即视为强格式，不再要求序号连续 */
const LEADING_SEPARATOR_PATTERN = /^[\s:：、.．·-]+/u

/** 卷名尾部需要剥掉的分隔符 */
const TRAILING_SEPARATOR_PATTERN = /[\s:：、.．·-]+$/u

/** 标题行长度上限：超过即视为正文句子 */
const MAX_HEADING_LENGTH = 60

/** 弱格式标题的最大长度：无分隔符时收紧判定，避免把正文句子当标题 */
const MAX_WEAK_HEADING_LENGTH = 30

/** 句末标点：出现即可判定为正文句子而非标题 */
const PROSE_PUNCTUATION_PATTERN = /[。；]/u

/** 引用式开头：紧跟标号即为「第三章的内容」这类正文引用，不是标题 */
const REFERENCE_PREFIX_PATTERN = /^(?:的|内容|情节|开头|结尾|标题|大纲)/u

/** 章节标号的格式强度：决定是否需要序号连续性校验才认作新章节 */
export type MarkStrength = 'strong' | 'weak' | 'list'

/** 行首标题的识别结果：卷名与章节标题可能同时出现（「第一卷 风起 第一章 少年」） */
export interface Heading {
    /** 卷可读名（已剥离卷标号），null 表示本行不是卷标记 */
    volumeName: string | null
    /** 章节标题（保留标号原文），null 表示本行不是章节标记 */
    chapterTitle: string | null
    /** 章节号：无编号的特殊章节名为 null，用于卷内序号连续性校验 */
    chapterNumber: number | null
    /** 格式强度：weak 为标号后直接接文字，list 为数字顿号，两者与正文同形，需序号校验 */
    strength: MarkStrength
}

/** 是否像正文句子：过长或含句末标点 */
function looksLikeProse(line: string): boolean {
    return line.length > MAX_HEADING_LENGTH || PROSE_PUNCTUATION_PATTERN.test(line)
}

/** 读取行首的章节标记：命中返回章号与格式强度，未命中返回 null */
function readChapterMark(text: string): { number: number | null; strength: MarkStrength } | null {
    const numbered = NUMBERED_CHAPTER_PATTERN.exec(text)
    if (numbered !== null) {
        const raw = numbered[1] ?? numbered[2] ?? ''
        const tail = text.slice(numbered[0].length)
        // 「第三章的内容」是对既有章节的引用，直接排除，避免正文被反复切段
        if (REFERENCE_PREFIX_PATTERN.test(tail.trim())) {
            return null
        }
        // 标号后紧跟分隔符说明标题与标号已分离，可放心切章；直接接文字则待序号校验
        const isSeparated = tail.length === 0 || LEADING_SEPARATOR_PATTERN.test(tail)
        return { number: readNumberValue(raw), strength: isSeparated ? 'strong' : 'weak' }
    }
    if (SPECIAL_CHAPTER_PATTERN.test(text)) {
        return { number: null, strength: 'strong' }
    }
    const listed = NUMBERED_LIST_PATTERN.exec(text)
    if (listed !== null) {
        // 「1、标题」与正文物件列表同形，须严格连续才认作章节
        return { number: readNumberValue(listed[1] ?? ''), strength: 'list' }
    }
    return null
}

/** 拆解一行标题：同时给出卷名与章节标题，便于处理同一行既分卷又分章的导出文本 */
export function readHeading(line: string): Heading | null {
    if (line.length === 0 || looksLikeProse(line)) {
        return null
    }
    const volumeMatch = VOLUME_MARK_PATTERN.exec(line)
    if (volumeMatch !== null) {
        const afterVolume = line.slice(volumeMatch[0].length).replace(LEADING_SEPARATOR_PATTERN, '')
        const markIndex = afterVolume.search(CHAPTER_MARK_ANYWHERE_PATTERN)
        if (markIndex < 0) {
            // 「第一卷的结尾」是对卷的引用而非卷标题，按正文处理
            if (REFERENCE_PREFIX_PATTERN.test(afterVolume)) {
                return null
            }
            return {
                volumeName: afterVolume.replace(TRAILING_SEPARATOR_PATTERN, '').trim(),
                chapterTitle: null,
                chapterNumber: null,
                strength: 'strong',
            }
        }
        const chapterTitle = afterVolume.slice(markIndex).trim()
        const mark = readChapterMark(chapterTitle)
        return {
            volumeName: afterVolume.slice(0, markIndex).trim(),
            // 章部分是引用而非标题时只认卷，本行不再切段
            chapterTitle: mark === null ? null : chapterTitle,
            chapterNumber: mark?.number ?? null,
            strength: mark?.strength ?? 'strong',
        }
    }
    const mark = readChapterMark(line)
    if (mark === null) {
        return null
    }
    return { volumeName: null, chapterTitle: line, chapterNumber: mark.number, strength: mark.strength }
}

/**
 * 弱格式标题的可信度：强格式与无编号标题始终可信，避免误杀章节号重排或跳号的正常文本；
 * 标号直接接文字的按「章号向前推进」放行，数字顿号与正文物件列表同形，要求严格连续。
 */
export function isReliableChapter(heading: Heading, lastChapterNumber: number): boolean {
    if (heading.chapterNumber === null || heading.strength === 'strong') {
        return true
    }
    if (heading.strength === 'list') {
        return heading.chapterNumber === lastChapterNumber + 1
    }
    return (
        heading.chapterNumber > lastChapterNumber &&
        heading.chapterTitle !== null &&
        heading.chapterTitle.length <= MAX_WEAK_HEADING_LENGTH
    )
}
