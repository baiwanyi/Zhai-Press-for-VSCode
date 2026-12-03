/**
 * 章节解析：章头字段、计划梗概、节拍、场景与卷内章节块。
 */

import type {
    ChapterRevision,
    HookKind,
    OutlineBeat,
    OutlineChapter,
    OutlineScene,
    PacingKind,
} from '@webview/workflow/press/types'
import {
    cutBeforeHeading,
    readFirstParagraph,
    readKeyValues,
    readListItems,
    readSectionBody,
    splitSections,
} from './pressDocument.sections'
import { readLabel, readRange, toList, toNumber } from './pressDocument.values'

const PACING_KIND_LABELS: Readonly<Record<string, PacingKind>> = {
    tension: 'tension',
    setup: 'setup',
    payoff: 'payoff',
    sorrow: 'sorrow',
    breath: 'breath',
}

const REVISIONS: readonly ChapterRevision[] = ['normal', 'revise', 'discard']

const HOOKS: readonly HookKind[] = ['suspense', 'twist', 'emotion', 'none']

const MIN_TENSION = 1
const MAX_TENSION = 5

function parseBeats(value: string | undefined, chapterKey: string): OutlineBeat[] {
    if (value === undefined || value.length === 0) {
        return []
    }
    return value
        .split(/[①②③④⑤⑥⑦⑧⑨⑩]/u)
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .map((part, index) => ({
            id: `beat-${chapterKey}-${String(index + 1)}`,
            text: part.replace(/^\[[\s xX]?\]\s*/u, '').trim(),
            isDone: /^\[[xX]\]/u.test(part),
        }))
}

function readChapterHead(content: string): string {
    const lines = content.split(/\r?\n/u)
    const firstSubIndex = lines.findIndex((line) => /^#{5,}\s+/u.test(line.trim()))
    return (firstSubIndex === -1 ? lines : lines.slice(0, firstSubIndex)).join('\n')
}

function parseScenes(content: string, chapterKey: string): OutlineScene[] {
    return splitSections(content, 6)
        .filter((section) => section.title.trim().length > 0)
        .map((section, index) => {
            const values = readKeyValues(section.content)
            const order = toNumber(/场景\s*(\d+)/u.exec(section.title)?.[1]) ?? index + 1
            const name = section.title.replace(/^场景\s*\d+\s*/u, '').trim()
            return {
                id: `scene-${chapterKey}-${String(order)}`,
                order,
                title: name.length > 0 ? name : `场景${String(order)}`,
                desire: values.get('欲望') ?? '',
                obstacle: values.get('阻碍') ?? '',
                choice: values.get('选择') ?? '',
                result: values.get('结果') ?? '',
                emotion: values.get('情绪变化') ?? values.get('情绪') ?? '',
            }
        })
}

function parseBeatList(text: string, chapterKey: string): OutlineBeat[] {
    return readListItems(text)
        .map((item, index) => {
            const matched = /^\[([\s xX]?)\]\s*(.*)$/u.exec(item)
            return {
                id: `beat-${chapterKey}-${String(index + 1)}`,
                text: (matched?.[2] ?? item).trim(),
                isDone: matched?.[1]?.toLowerCase() === 'x',
            }
        })
        .filter((beat) => beat.text.length > 0)
}

function parseChapter(
    title: string,
    content: string,
    volumeOrder: number,
    fallbackOrder: number,
    characterIds: Map<string, string>,
): OutlineChapter {
    const head = readChapterHead(content)
    const values = readKeyValues(head)
    const subsections = splitSections(content, 5)
    // 五级小节的内容里会带着它后面的六级场景块，读取只取到六级标题之前
    const readSubsection = (keyword: string): string => {
        const section = subsections.find((item) => item.title.includes(keyword))
        return section === undefined ? '' : cutBeforeHeading(section.content, 6)
    }
    const headingOrder = toNumber(/第\s*(\d+)\s*章/u.exec(title)?.[1])
    const order = headingOrder ?? toNumber(values.get('序号')) ?? fallbackOrder
    const chapterKey = `${String(volumeOrder)}-${String(order)}`
    const [written] = readRange(values.get('字数'))
    const hookLabel = readLabel(values.get('钩子'), 'none')
    const characterNames = toList(values.get('人物') ?? values.get('出场人物'))
    const pacing = PACING_KIND_LABELS[readLabel(values.get('节奏'), 'setup')] ?? 'setup'
    const tension = toNumber(values.get('张力')) ?? MIN_TENSION
    const rawId = values.get('id')
    const id = rawId !== undefined && /^ch-\d+-\d+$/u.test(rawId) ? rawId : `ch-${chapterKey}`
    return {
        id,
        order,
        title: title.replace(/^第\s*\d+\s*章\s*/u, '').trim() || title,
        stage: values.get('阶段') ?? '',
        summary:
            readSectionBody(readSubsection('计划梗概')) ||
            values.get('梗概') ||
            values.get('本章介绍') ||
            readFirstParagraph(head),
        actualSummary: values.get('实际') ?? values.get('正文摘要') ?? '',
        beats:
            readSubsection('节拍').trim().length > 0
                ? parseBeatList(readSubsection('节拍'), chapterKey)
                : parseBeats(values.get('节拍'), chapterKey),
        scenes: parseScenes(content, chapterKey),
        pov: values.get('POV') ?? values.get('视角') ?? '',
        goal: values.get('目标') ?? '',
        obstacle: values.get('阻碍') ?? '',
        turn: values.get('转折') ?? '',
        result: values.get('结果') ?? '',
        emotion: values.get('情绪') ?? '',
        characterIds: characterNames
            .map((name) => characterIds.get(name))
            .filter((characterId): characterId is string => characterId !== undefined),
        location: values.get('地点') ?? '',
        wordCount: written ?? toNumber(values.get('已写')) ?? 0,
        revision: REVISIONS.find((item) => item === readLabel(values.get('修订'), 'normal')) ?? 'normal',
        hook: HOOKS.find((item) => item === hookLabel) ?? 'none',
        pacing,
        tension: Math.min(MAX_TENSION, Math.max(MIN_TENSION, tension)),
    }
}

function parseVolumeChapters(
    content: string,
    volumeOrder: number,
    characterIds: Map<string, string>,
): OutlineChapter[] {
    const usedIds = new Set<string>()
    return splitSections(content, 4)
        .filter((section) => section.title.trim().length > 0)
        .map((section, index) => {
            const chapter = parseChapter(section.title, section.content, volumeOrder, index + 1, characterIds)
            if (usedIds.has(chapter.id)) {
                throw new Error(`章节标识冲突：${chapter.id}`)
            }
            usedIds.add(chapter.id)
            return chapter
        })
}

export { parseChapter, parseVolumeChapters }
