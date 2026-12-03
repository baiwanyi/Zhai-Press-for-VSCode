/**
 * 作品文档字段契约：解析、序列化与写回三侧共用的段落标题与字段名。
 * 关键约束：这里的字符串就是落盘格式的一部分，改名等于改文档格式；
 * 不在此处放展示标签映射或业务枚举，避免把 Webview 状态层拖进共享文本层。
 */

/** README 的基本信息段标题 */
export const PRESS_BASIC_SECTION_TITLE = '作品设定'

/** 分组设定文档中由工作台维护的段标题 */
export const PRESS_SETTING_SECTION_TITLE = '提取设定'

/** 大纲功能模块段标题：键与 PressOutlineSectionKey 一一对应 */
export const PRESS_OUTLINE_SECTION_TITLES = {
    structure: '结构纲',
    volumeOutlines: '卷纲',
    chapters: '章节内容',
    clues: '伏笔线索',
    growth: '成长线',
} as const

/** README 元信息字段名 */
export const PRESS_META_FIELDS = {
    audience: '目标读者',
    genres: '题材',
    wordGoal: '目标字数',
} as const

/** 基本信息字段名：序列化与解析共用首选键，解析器仍兼容各自的历史别名 */
export const PRESS_BASIC_FIELDS = {
    penName: '笔名',
    chapterWordGoal: '章节字数',
    period: '时间',
    place: '地点',
    ending: '结局',
    perspective: '视角',
    narrative: '叙事结构',
    tone: '语调',
    references: '参考',
    banned: '禁写项',
    summary: '作品简介',
    logline: '一句话简介',
    opening: '开篇灵感',
    conflict: '核心冲突',
    theme: '主题',
    arc: '主角弧光',
    extra: '补充信息',
} as const

/** 世界观字段名 */
export const PRESS_WORLD_FIELDS = {
    worldview: '世界观总述',
    geography: '地理',
    era: '时代',
    factions: '势力',
    powerSystem: '力量体系',
    concepts: '核心概念',
    taboo: '禁忌',
} as const

/** 金手指字段名 */
export const PRESS_GOLDEN_FINGER_FIELDS = {
    type: '类型',
    ability: '能力',
    cost: '代价',
    limit: '限制',
    upgrade: '升级体系',
} as const
