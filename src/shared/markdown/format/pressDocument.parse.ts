/**
 * 作品工作台解析编排：汇总设定、人物、条目、卷章与大纲计划。
 */
import type { PressSettingSectionFiles, PressWorkspaceFiles } from '@shared/types/press'
import { buildCharacterIndex, parseCharacters } from './pressDocument.characters'
import { parseLoreEntries } from './pressDocument.lore'
import { parseOutlinePlan } from './pressDocument.plan'
import { parseSetting } from './pressDocument.setting'
import { parseVolumes } from './pressDocument.volumes'
import type { ParsedWorkspace } from './pressDocument.types'

/**
 * 解析整部作品：四份主文档与设定页的两份分组文档原文进来，一份可直接渲染的工作区出去。
 * 关键约束：任何单份文档为空都继续解析其余文档，保证缺文件时页面仍能显示已有内容；
 * 设定分组文档只服务设定页，缺失时世界观与金手指回落到旧的 设定.md。
 */
export function parseProjectWorkspace(
    files: PressWorkspaceFiles,
    settingSections: PressSettingSectionFiles,
    fallbackTitle: string,
): ParsedWorkspace {
    const characters = parseCharacters(files.characters)
    const characterIndex = buildCharacterIndex(characters)
    return {
        setting: parseSetting(files.readme, files.outline, settingSections, fallbackTitle),
        characters,
        // 三份条目文档各按自己的分类解析，顺序固定为势力 → 地点 → 物品
        lore: [
            ...parseLoreEntries(settingSections.faction, 'faction', characterIndex),
            ...parseLoreEntries(settingSections.place, 'place', characterIndex),
            ...parseLoreEntries(settingSections.item, 'item', characterIndex),
        ],
        volumes: parseVolumes(files.outline, characterIndex),
        plan: parseOutlinePlan(files.outline, characterIndex),
    }
}
