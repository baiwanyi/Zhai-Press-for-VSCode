/**
 * 作品设定解析：README 基本信息、世界观与金手指分组文档。
 */

import { parseTitle } from '@shared/markdown/core/heading'
import type { PressSettingSectionFiles } from '@shared/types/press'
import { PERIOD_OPTIONS, PLACE_OPTIONS } from '@webview/workflow/press/setting/settingOptions'
import type { Audience, EndingKind, ProjectSetting } from '@webview/workflow/press/types'
import {
    PRESS_BASIC_FIELDS,
    PRESS_BASIC_SECTION_TITLE,
    PRESS_GOLDEN_FINGER_FIELDS,
    PRESS_META_FIELDS,
    PRESS_SETTING_SECTION_TITLE,
    PRESS_WORLD_FIELDS,
} from './pressContracts'
import {
    readFirst,
    readFirstParagraph,
    readHeadingFields,
    readKeyValues,
    readParagraphs,
    splitSections,
} from './pressDocument.sections'
import { toList, toNumber } from './pressDocument.values'

const ENDING_LABELS: readonly EndingKind[] = ['HE', 'BE', '开放', '真相', '喜忧参半']

/** 目标读者白名单：与 README「作品设定」段的取值一致 */
const AUDIENCE_LABELS: readonly Audience[] = ['男频', '女频']

const DEFAULT_CHAPTER_WORD_GOAL = 2500

function parseSetting(
    readme: string,
    outlineDoc: string,
    settingSections: PressSettingSectionFiles,
    fallbackTitle: string,
): ProjectSetting {
    const readmeBody = readme
    const readmeValues = readKeyValues(readmeBody)
    const worldValues = readKeyValues(settingSections.world)
    const powerValues = readKeyValues(settingSections.power)
    const readmeSections = splitSections(readmeBody, 2)
    const basicSection = readmeSections.find((section) => section.title.includes(PRESS_BASIC_SECTION_TITLE))
    const basicValues = basicSection === undefined ? null : readKeyValues(basicSection.content)
    const basicFields = basicSection === undefined ? new Map<string, string>() : readHeadingFields(basicSection.content)
    const worldSection = splitSections(settingSections.world, 2).find((section) =>
        section.title.includes(PRESS_SETTING_SECTION_TITLE),
    )
    const powerSection = splitSections(settingSections.power, 2).find((section) =>
        section.title.includes(PRESS_SETTING_SECTION_TITLE),
    )
    const worldFields = worldSection === undefined ? new Map<string, string>() : readHeadingFields(worldSection.content)
    const powerFields = powerSection === undefined ? new Map<string, string>() : readHeadingFields(powerSection.content)
    /** 基本信息：有「作品设定」段时只认该段（标题优先、键值兜底），否则只读 README 根级键值 */
    const readBasicValue = (keys: readonly string[]): string | undefined => {
        if (basicValues === null) {
            return readFirst(readmeValues, keys)
        }
        return readFirst(basicFields, keys) ?? readFirst(basicValues, keys)
    }
    const readWorldValue = (keys: readonly string[]): string | undefined =>
        readFirst(worldFields, keys) ?? readFirst(worldValues, keys)
    const readPowerValue = (keys: readonly string[]): string | undefined =>
        readFirst(powerFields, keys) ?? readFirst(powerValues, keys)
    const synopsisSections = readmeSections.filter((section) => section.title.includes('简介'))
    const synopsisParagraphs = synopsisSections.flatMap((section) => readParagraphs(section.content))
    const outlineMain = splitSections(outlineDoc, 2).find((section) => section.title.includes('主线'))
    const audienceText = readBasicValue([PRESS_META_FIELDS.audience, 'audience']) ?? ''
    const endingText = readBasicValue(['结局倾向', PRESS_BASIC_FIELDS.ending]) ?? ''
    const wordGoal = toNumber(readBasicValue([PRESS_META_FIELDS.wordGoal, 'wordGoal'])) ?? 0
    // 篇幅与其余档位字段都从「作品设定」段的标题/键值行读取
    const chapterWordGoal =
        toNumber(readBasicValue([PRESS_BASIC_FIELDS.chapterWordGoal, '单章字数'])) ?? DEFAULT_CHAPTER_WORD_GOAL
    const periodText = readBasicValue([PRESS_BASIC_FIELDS.period, '故事时间']) ?? ''
    const placeText = readBasicValue([PRESS_BASIC_FIELDS.place, '故事地点']) ?? ''
    // 「双线交替」属于结构维度，旧文档却把它写在视角里：读到后搬到叙事结构，视角回落默认
    const perspectiveText = readBasicValue(['视角', '叙述视角']) ?? ''
    const structureText = readBasicValue(['叙事结构']) ?? ''
    const isLegacyDual = structureText.length === 0 && perspectiveText.includes('双线交替')
    const perspective = perspectiveText.length > 0 && !isLegacyDual ? perspectiveText : '第三人称'
    let narrative = structureText.length > 0 ? structureText : '单线顺叙'
    if (isLegacyDual) {
        narrative = '双线交替'
    }
    return {
        title: parseTitle(readmeBody) || fallbackTitle,
        penName: readBasicValue([PRESS_BASIC_FIELDS.penName]) ?? '',
        audience: AUDIENCE_LABELS.find((item) => item === audienceText) ?? '男频',
        genres: toList(readBasicValue([PRESS_META_FIELDS.genres, 'tags'])),
        wordGoal,
        chapterWordGoal,
        // 简介单独认「作品简介」键：logline 的「简介」是旧文档别名，两者共用会互相覆盖
        summary: readBasicValue([PRESS_BASIC_FIELDS.summary]) ?? '',
        // 基本信息段落存在时独占：段落里没有一句话简介就按空处理，不再从简介段落猜
        logline:
            readBasicValue([PRESS_BASIC_FIELDS.logline, '简介', '梗概']) ??
            (basicValues === null ? (synopsisParagraphs[0] ?? readFirstParagraph(outlineMain?.content ?? '')) : ''),
        opening: readBasicValue([PRESS_BASIC_FIELDS.opening, '开场灵感']) ?? '',
        extra: readBasicValue([PRESS_BASIC_FIELDS.extra, '补充说明']) ?? '',
        conflict:
            readBasicValue([PRESS_BASIC_FIELDS.conflict, '冲突']) ??
            (basicValues === null ? (synopsisParagraphs[1] ?? '') : ''),
        // 主题与主角弧光只由作品设定承载，旧大纲的「全书纲」段落不再读取
        theme: readBasicValue([PRESS_BASIC_FIELDS.theme]) ?? '',
        arc: readBasicValue([PRESS_BASIC_FIELDS.arc, '弧光']) ?? '',
        ending: ENDING_LABELS.find((item) => endingText.includes(item)) ?? '开放',
        period: PERIOD_OPTIONS.find((item) => periodText.includes(item)) ?? '现代',
        place: PLACE_OPTIONS.find((item) => placeText.includes(item)) ?? '中国',
        worldview: readWorldValue([PRESS_WORLD_FIELDS.worldview, '世界设定', '世界观']) ?? '',
        geography: readWorldValue([PRESS_WORLD_FIELDS.geography, '地域', '地理格局']) ?? '',
        era: readWorldValue([PRESS_WORLD_FIELDS.era, '年代']) ?? '',
        factions: readWorldValue([PRESS_WORLD_FIELDS.factions, '组织势力']) ?? '',
        powerSystem: readWorldValue([PRESS_WORLD_FIELDS.powerSystem, '修炼体系']) ?? '',
        concepts: readWorldValue([PRESS_WORLD_FIELDS.concepts, '独有名词', '概念']) ?? '',
        taboo: readWorldValue([PRESS_WORLD_FIELDS.taboo]) ?? '',
        goldenFingerType: readPowerValue(['金手指类型', PRESS_GOLDEN_FINGER_FIELDS.type]) ?? '',
        goldenFingerAbility: readPowerValue(['金手指能力', PRESS_GOLDEN_FINGER_FIELDS.ability]) ?? '',
        goldenFingerCost: readPowerValue(['金手指代价', PRESS_GOLDEN_FINGER_FIELDS.cost]) ?? '',
        goldenFingerLimit: readPowerValue(['金手指限制', PRESS_GOLDEN_FINGER_FIELDS.limit]) ?? '',
        goldenFingerUpgrade: readPowerValue([PRESS_GOLDEN_FINGER_FIELDS.upgrade, '成长体系']) ?? '',
        perspective,
        narrative,
        tone: readBasicValue([PRESS_BASIC_FIELDS.tone, '基调', '文风']) ?? '',
        references: readBasicValue([PRESS_BASIC_FIELDS.references, '参考资料']) ?? '',
        banned: toList(readBasicValue([PRESS_BASIC_FIELDS.banned, '禁写', '禁写内容'])),
    }
}

export { parseSetting }
