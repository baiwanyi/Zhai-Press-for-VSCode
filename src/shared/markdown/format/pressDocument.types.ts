/**
 * 作品工作台解析结果类型：解析器与调用方共享的结果契约。
 */
import type {
    CharacterCard,
    LoreEntry,
    OutlinePlan,
    OutlineVolume,
    ProjectSetting,
} from '@webview/workflow/press/types'

export interface DocumentSection {
    title: string
    content: string
}

/** 解析结果：解析器自身不感知数据来源，调用方只在解析成功后用它替换界面工作区 */
export interface ParsedWorkspace {
    setting: ProjectSetting
    characters: CharacterCard[]
    lore: LoreEntry[]
    volumes: OutlineVolume[]
    plan: OutlinePlan
}
