/**
 * 大纲段落编排：支持一次产出全部段落，也支持只序列化本次变动的段落。
 * 关键约束：段落键必须与宿主 writer 的落点表、PressApplyRequest.outlineSections 完全一致。
 */
import type { CharacterCard, OutlinePlan, OutlineSectionKey, OutlineVolume } from '@webview/workflow/press/types'
import { serializeChapterSection, serializeVolumeOutlinesSection } from './pressSerialize.chapters'
import { serializeClueSection, serializeGrowthSection, serializeStructureSection } from './pressSerialize.plan'

/**
 * 单个大纲段落：只构造调用方请求的段落，避免保存一个字段时序列化整份大纲。
 * 关键约束：键名改动会直接导致回写落到错误段落；人物信息只在角色设定里维护。
 */
export function serializeOutlineSection(
    key: OutlineSectionKey,
    plan: OutlinePlan,
    volumes: readonly OutlineVolume[],
    characters: readonly CharacterCard[],
): string {
    switch (key) {
        case 'structure':
            return serializeStructureSection(plan)
        case 'volumeOutlines':
            return serializeVolumeOutlinesSection(volumes)
        case 'chapters':
            return serializeChapterSection(volumes, characters)
        case 'clues':
            return serializeClueSection(plan, characters)
        case 'growth':
            return serializeGrowthSection(plan)
    }
}

/**
 * 大纲的全部段落：一次性提交全部段落时使用；只改一段时应改用 serializeOutlineSection。
 */
export function serializeOutlineSections(
    plan: OutlinePlan,
    volumes: readonly OutlineVolume[],
    characters: readonly CharacterCard[],
): Record<OutlineSectionKey, string> {
    return {
        structure: serializeStructureSection(plan),
        volumeOutlines: serializeVolumeOutlinesSection(volumes),
        chapters: serializeChapterSection(volumes, characters),
        clues: serializeClueSection(plan, characters),
        growth: serializeGrowthSection(plan),
    }
}
