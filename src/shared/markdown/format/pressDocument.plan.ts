/**
 * 大纲计划解析：结构纲、伏笔线索与成长线。
 */

import { ACT_KIND_META, ACT_KIND_ORDER } from '@webview/workflow/press/constants'
import type {
    ActKind,
    ClueKind,
    ClueStatus,
    GrowthPoint,
    GrowthTrack,
    OutlineAct,
    OutlineChapterRef,
    OutlineClue,
    OutlinePlan,
} from '@webview/workflow/press/types'
import { readKeyValues, splitSections } from './pressDocument.sections'
import { readLabel } from './pressDocument.values'
import { readVolumeOrder } from './pressDocument.volumes'

const CLUE_STATUS_LABELS: Readonly<Record<string, ClueStatus>> = {
    planted: 'planted',
    'paid-off': 'paid-off',
    dropped: 'dropped',
}

/** 伏笔类型白名单：只接受类型允许的值 */
const CLUE_KINDS: readonly ClueKind[] = ['none', 'character', 'plot', 'item', 'setting']

const CHAPTER_REF_PATTERN = /(\d+)\s*[-－—/]\s*(\d+)/u

/** 读取章节引用：解析不到返回 null，不猜测卷章位置 */
function toChapterRef(value: string | undefined): OutlineChapterRef | null {
    if (value === undefined || value.trim().length === 0) {
        return null
    }
    const compact = CHAPTER_REF_PATTERN.exec(value)
    if (compact?.[1] !== undefined && compact[2] !== undefined) {
        return { volumeOrder: Number.parseInt(compact[1], 10), chapterOrder: Number.parseInt(compact[2], 10) }
    }
    const volume = /第\s*(\d+)\s*卷/u.exec(value)?.[1]
    const chapter = /第\s*(\d+)\s*章/u.exec(value)?.[1]
    if (volume === undefined || chapter === undefined) {
        return null
    }
    return { volumeOrder: Number.parseInt(volume, 10), chapterOrder: Number.parseInt(chapter, 10) }
}

function readActKind(value: string | undefined): ActKind {
    const label = value?.trim() ?? ''
    return ACT_KIND_ORDER.find((kind) => ACT_KIND_META[kind].label === label) ?? 'none'
}

function readActVolumeOrder(value: string | undefined): number | null {
    const text = value?.trim() ?? ''
    const matched = /^(?:第\s*)?(\d+)\s*(?:卷)?$/u.exec(text)
    if (matched?.[1] === undefined) {
        return null
    }
    const order = Number.parseInt(matched[1], 10)
    return order > 0 ? order : null
}

function parseStructureActs(content: string): OutlineAct[] {
    return splitSections(content, 3)
        .filter((section) => section.title.trim().length > 0)
        .map((section, index) => {
            const values = readKeyValues(section.content)
            return {
                id: values.get('id') ?? `act-${String(index + 1)}`,
                name: section.title.trim(),
                kind: readActKind(values.get('类型')),
                volumeOrder: readActVolumeOrder(values.get('卷位')),
                narrativeRole: values.get('叙事作用') ?? '',
                event: values.get('事件') ?? '',
                protagonistChange: values.get('主角变化') ?? '',
            }
        })
}

function parseClues(content: string, characterIndex: Map<string, string>): OutlineClue[] {
    return splitSections(content, 3)
        .filter((section) => section.title.trim().length > 0)
        .map((section, index) => {
            const values = readKeyValues(section.content)
            const status = CLUE_STATUS_LABELS[readLabel(values.get('状态'), 'planted')] ?? 'planted'
            const kind = CLUE_KINDS.find((item) => item === readLabel(values.get('类型'), 'none')) ?? 'none'
            return {
                id: values.get('id') ?? `clue-${String(index + 1)}`,
                name: section.title.trim(),
                kind,
                plant: toChapterRef(values.get('埋设章')),
                payoff: toChapterRef(values.get('回收章')),
                triggerId: characterIndex.get(values.get('触发者') ?? '') ?? '',
                status,
                note: values.get('备注') ?? '',
            }
        })
}

const GROWTH_TRACK_LABELS: Readonly<Record<string, GrowthTrack>> = {
    protagonist: 'protagonist',
    主角: 'protagonist',
    goldenFinger: 'goldenFinger',
    金手指: 'goldenFinger',
}

function parseGrowthPoints(content: string): GrowthPoint[] {
    const points: GrowthPoint[] = []
    splitSections(content, 3).forEach((block, blockIndex) => {
        const volumeOrder = readVolumeOrder(block.title, blockIndex)
        let index = 0
        for (const line of block.content.split(/\r?\n/u)) {
            const matched = /^[-*]\s*([^：:]{1,12})[：:]\s*(.+)$/u.exec(line.trim())
            if (matched?.[1] === undefined || matched[2] === undefined) {
                continue
            }
            const track = GROWTH_TRACK_LABELS[readLabel(matched[1], '')]
            if (track === undefined) {
                continue
            }
            const parts = matched[2].split(/[｜|]/u).map((part) => part.trim())
            const value = parts[0] ?? ''
            if (value.length === 0) {
                continue
            }
            const chapterMatched = /^第?\s*(\d+)\s*章?$/u.exec(parts[1] ?? '')
            index += 1
            points.push({
                id: `growth-${String(volumeOrder)}-${String(index)}`,
                volumeOrder,
                chapterOrder: chapterMatched?.[1] === undefined ? null : Number.parseInt(chapterMatched[1], 10),
                track,
                value,
                note: parts[2] ?? '',
            })
        }
    })
    return points
}

function parseOutlinePlan(text: string, characterIndex: Map<string, string>): OutlinePlan {
    const sections = splitSections(text, 2)
    const read = (keyword: string): string => sections.find((section) => section.title.includes(keyword))?.content ?? ''
    return {
        acts: parseStructureActs(read('结构纲')),
        clues: parseClues(read('伏笔线索'), characterIndex),
        growth: parseGrowthPoints(read('成长线')),
    }
}

export { parseOutlinePlan }
