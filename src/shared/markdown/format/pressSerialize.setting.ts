/**
 * 作品设定序列化：基本信息、世界观、金手指与 README 元信息。
 * 复用约定：字段拼装取 pressSerialize.primitives，键名与工作台解析器一致。
 * 关键约束：README 标题必须压成单行，字段顺序跟随表单便于人工阅读与 diff。
 */
import type { PressApplyMeta } from '@shared/types/press'
import type { ProjectSetting } from '@webview/workflow/press/types'
import { PRESS_BASIC_FIELDS, PRESS_GOLDEN_FINGER_FIELDS, PRESS_WORLD_FIELDS } from './pressContracts'
import { buildFields, toSingleLine } from './pressSerialize.primitives'

/** 基本信息段落正文：标题即字段名，顺序跟随表单，便于人工阅读与 diff */
export function serializeBasicSection(setting: ProjectSetting): string {
    return buildFields([
        [PRESS_BASIC_FIELDS.penName, setting.penName],
        [PRESS_BASIC_FIELDS.chapterWordGoal, String(setting.chapterWordGoal)],
        [PRESS_BASIC_FIELDS.period, setting.period],
        [PRESS_BASIC_FIELDS.place, setting.place],
        [PRESS_BASIC_FIELDS.ending, setting.ending],
        [PRESS_BASIC_FIELDS.perspective, setting.perspective],
        [PRESS_BASIC_FIELDS.narrative, setting.narrative],
        [PRESS_BASIC_FIELDS.tone, setting.tone],
        [PRESS_BASIC_FIELDS.references, setting.references],
        [PRESS_BASIC_FIELDS.banned, setting.banned.join('、')],
        [PRESS_BASIC_FIELDS.summary, setting.summary],
        [PRESS_BASIC_FIELDS.logline, setting.logline],
        [PRESS_BASIC_FIELDS.opening, setting.opening],
        [PRESS_BASIC_FIELDS.conflict, setting.conflict],
        [PRESS_BASIC_FIELDS.theme, setting.theme],
        [PRESS_BASIC_FIELDS.arc, setting.arc],
        [PRESS_BASIC_FIELDS.extra, setting.extra],
    ])
}

/** 世界观段落正文：标题与 document.ts 的读取键一一对应 */
export function serializeWorldSection(setting: ProjectSetting): string {
    return buildFields([
        [PRESS_WORLD_FIELDS.worldview, setting.worldview],
        [PRESS_WORLD_FIELDS.geography, setting.geography],
        [PRESS_WORLD_FIELDS.era, setting.era],
        [PRESS_WORLD_FIELDS.factions, setting.factions],
        [PRESS_WORLD_FIELDS.powerSystem, setting.powerSystem],
        [PRESS_WORLD_FIELDS.concepts, setting.concepts],
        [PRESS_WORLD_FIELDS.taboo, setting.taboo],
    ])
}

/** 金手指段落正文：标题与 document.ts 的读取键一一对应，抬头「# 金手指」已限定语境故省去前缀 */
export function serializeGoldenFingerSection(setting: ProjectSetting): string {
    return buildFields([
        [PRESS_GOLDEN_FINGER_FIELDS.type, setting.goldenFingerType],
        [PRESS_GOLDEN_FINGER_FIELDS.ability, setting.goldenFingerAbility],
        [PRESS_GOLDEN_FINGER_FIELDS.cost, setting.goldenFingerCost],
        [PRESS_GOLDEN_FINGER_FIELDS.limit, setting.goldenFingerLimit],
        [PRESS_GOLDEN_FINGER_FIELDS.upgrade, setting.goldenFingerUpgrade],
    ])
}

/** README 的四个元信息字段：由 writer 写进一级标题与「作品设定」段 */
export function serializeReadmeMeta(setting: ProjectSetting): PressApplyMeta {
    return {
        // 作品名用 textarea 编辑，写入一级标题时必须是单行
        title: toSingleLine(setting.title),
        audience: setting.audience,
        genres: setting.genres,
        wordGoal: setting.wordGoal,
    }
}
