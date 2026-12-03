/**
 * 卷纲解析：卷序、卷名归一、卷纲块与章节内容合并。
 */

import type { OutlineVolume } from '@webview/workflow/press/types'
import { parseVolumeChapters } from './pressDocument.chapters'
import { readListItems, readParagraphs, readSectionBody, splitSections } from './pressDocument.sections'
import { toNumber } from './pressDocument.values'
import type { DocumentSection } from './pressDocument.types'

function parseChineseNumber(value: string): number | null {
    const digits: Readonly<Record<string, number>> = {
        一: 1,
        二: 2,
        三: 3,
        四: 4,
        五: 5,
        六: 6,
        七: 7,
        八: 8,
        九: 9,
    }
    const text = value.trim()
    if (text.length === 0) {
        return null
    }
    const single = digits[text]
    if (single !== undefined) {
        return single
    }
    const hundredIndex = text.indexOf('百')
    if (hundredIndex >= 0) {
        const hundreds = hundredIndex === 0 ? 1 : digits[text.slice(0, hundredIndex)]
        const rest = text.slice(hundredIndex + 1).replace(/^零/u, '')
        const ones = rest.length === 0 ? 0 : parseChineseNumber(rest)
        if (hundreds === undefined || ones === null) {
            return null
        }
        return hundreds * 100 + ones
    }
    if (text === '十') {
        return 10
    }
    const tenIndex = text.indexOf('十')
    if (tenIndex === -1) {
        return null
    }
    const tens = tenIndex === 0 ? 1 : digits[text.slice(0, tenIndex)]
    const ones = tenIndex === text.length - 1 ? 0 : digits[text.slice(tenIndex + 1)]
    if (tens === undefined || ones === undefined) {
        return null
    }
    return tens * 10 + ones
}

function readVolumeOrder(title: string, index: number): number {
    const raw = /第\s*([0-9]+|[一二三四五六七八九十百]+)\s*卷/u.exec(title)?.[1]
    if (raw === undefined) {
        return index + 1
    }
    const arabic = Number.parseInt(raw, 10)
    if (!Number.isNaN(arabic)) {
        return arabic
    }
    return parseChineseNumber(raw) ?? index + 1
}

const VOLUME_OUTLINE_SECTION = '卷纲'
const CHAPTER_CONTENT_SECTION = '章节内容'

/** 卷名归一：剥离「第N卷」前缀，使卷纲与章节内容按同一卷名配对 */
const VOLUME_NAME_PREFIX_PATTERN = /^第\s*(?:[0-9]+|[一二三四五六七八九十百]+)\s*卷\s*/u

/** 卷内固定小节标题（四级） */
const VOLUME_SECTION_EXPECTED = '预计章节数'
const VOLUME_SECTION_CORE = '核心事件'
const VOLUME_SECTION_PLOT = '主要情节'
const VOLUME_SECTION_TURNING = '关键转折'
const VOLUME_SECTION_RESULT = '卷末结果'

function readLevelTwoSection(text: string, keyword: string): string {
    return splitSections(text, 2).find((section) => section.title.includes(keyword))?.content ?? ''
}

function parseVolumeOutline(block: DocumentSection, order: number): Omit<OutlineVolume, 'chapters'> {
    const subsections = splitSections(block.content, 4)
    const readSubsection = (keyword: string): string =>
        subsections.find((item) => item.title.includes(keyword))?.content ?? ''
    const expected = toNumber(readParagraphs(readSubsection(VOLUME_SECTION_EXPECTED))[0] ?? '')
    return {
        id: `vol-${String(order)}`,
        name: block.title.trim(),
        expectedChapters: expected ?? 0,
        coreEvent: readSectionBody(readSubsection(VOLUME_SECTION_CORE)),
        mainPlot: readListItems(readSubsection(VOLUME_SECTION_PLOT)),
        turningPoints: readListItems(readSubsection(VOLUME_SECTION_TURNING)),
        result: readSectionBody(readSubsection(VOLUME_SECTION_RESULT)),
    }
}

function parseVolumes(text: string, characterIds: Map<string, string>): OutlineVolume[] {
    const outlineBlocks = splitSections(readLevelTwoSection(text, VOLUME_OUTLINE_SECTION), 3).filter(
        (section) => section.title.trim().length > 0,
    )
    const chapterBlocks = splitSections(readLevelTwoSection(text, CHAPTER_CONTENT_SECTION), 3).filter(
        (section) => section.title.trim().length > 0,
    )
    /** 卷纲侧解析结果：volumes 与 orders 平行，orders 用于生成章 id */
    const volumes: OutlineVolume[] = []
    const orders: number[] = []
    /** 卷名 → 卷纲侧的位置列表：章节区按同名顺序逐个消费，同名卷不会共用同一份章节 */
    const positionsByName = new Map<string, number[]>()
    outlineBlocks.forEach((block, index) => {
        const order = readVolumeOrder(block.title, index)
        const name = block.title.trim().replace(VOLUME_NAME_PREFIX_PATTERN, '')
        const position = volumes.length
        volumes.push({ ...parseVolumeOutline(block, order), chapters: [] })
        orders.push(order)
        const bucket = positionsByName.get(name)
        if (bucket === undefined) {
            positionsByName.set(name, [position])
            return
        }
        bucket.push(position)
    })

    const consumed = new Set<number>()
    chapterBlocks.forEach((block) => {
        const name = block.title.trim().replace(VOLUME_NAME_PREFIX_PATTERN, '')
        const candidates = positionsByName.get(name) ?? []
        const target = candidates.find((position) => !consumed.has(position))
        if (target !== undefined) {
            consumed.add(target)
            const volume = volumes[target]
            const order = orders[target]
            if (volume !== undefined && order !== undefined) {
                volumes[target] = {
                    ...volume,
                    chapters: parseVolumeChapters(block.content, order, characterIds),
                }
            }
            return
        }
        // 只有章节、卷纲里没有同名卷：按出现顺序追加一卷，卷序接在已有卷之后
        const order = readVolumeOrder(block.title, volumes.length)
        volumes.push({
            id: `vol-${String(order)}`,
            name,
            expectedChapters: 0,
            coreEvent: '',
            mainPlot: [],
            turningPoints: [],
            result: '',
            chapters: parseVolumeChapters(block.content, order, characterIds),
        })
        orders.push(order)
    })

    return volumes
}

export { parseVolumes, readVolumeOrder }
