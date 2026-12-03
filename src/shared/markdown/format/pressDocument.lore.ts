/**
 * 设定条目解析：势力 / 地点 / 物品块的标识、关联人物与描述。
 */

import { isMediaId } from '@shared/types/mediaPath'
import { isPressLoreId } from '@shared/types/press'
import type { LoreEntry, LoreKind } from '@webview/workflow/press/types'
import { readHeadingFields, readParagraphs, splitSections } from './pressDocument.sections'
import { buildStableId } from './pressDocument.stableId'
import { toList } from './pressDocument.values'

const KEY_VALUE_LINE_PATTERN = /^\s*[-*]\s+[^：:]{1,16}[：:]/u

function parseLoreEntries(text: string, kind: LoreKind, characterIndex: Map<string, string>): LoreEntry[] {
    const entries: LoreEntry[] = []
    const usedIds = new Set<string>()
    for (const section of splitSections(text, 2)) {
        const name = section.title.trim()
        if (name.length === 0) {
            continue
        }
        const headingValues = readHeadingFields(section.content)
        const values = readHeadingFields(section.content)
        const rawId = values.get('id')
        let id = rawId !== undefined && isPressLoreId(rawId) ? rawId : buildStableId(name)
        let salt = 1
        while (usedIds.has(id) && salt <= 100) {
            // 重名条目换个散列盐重新取号，与人物卡同一口径——拼后缀会破坏标识规范
            id = buildStableId(`${name}#${String(salt)}`)
            salt += 1
        }
        if (usedIds.has(id)) {
            throw new Error(`设定条目标识冲突：${name}`)
        }
        usedIds.add(id)
        // 旧格式的描述散落在块内正文，新格式独占「### 描述」段：前者需剔除键值行后再取段落
        const body = section.content
            .split(/\r?\n/u)
            .filter((line) => !KEY_VALUE_LINE_PATTERN.test(line))
            .join('\n')
        const coverId = values.get('封面') ?? ''
        entries.push({
            id,
            kind,
            name,
            description: headingValues.get('描述') ?? readParagraphs(body).join('\n\n'),
            memberIds: toList(values.get('关联人物') ?? values.get('人物'))
                .map((member) => characterIndex.get(member))
                .filter((memberId): memberId is string => memberId !== undefined),
            coverImageId: isMediaId(coverId) ? coverId : null,
        })
    }
    return entries
}

export { parseLoreEntries }
