/**
 * 大纲计划序列化：结构纲、伏笔线索与成长线三个段落。
 * 复用约定：字段拼装取 pressSerialize.primitives，枚举展示文案取 constants 元数据表。
 * 关键约束：章引用写「卷序-章序」；伏笔触发者写姓名；成长节点空章序保留空段占位。
 */
import { ACT_KIND_META, GROWTH_TRACK_META } from '@webview/workflow/press/constants'
import type {
    CharacterCard,
    GrowthPoint,
    OutlineChapterRef,
    OutlineClue,
    OutlinePlan,
} from '@webview/workflow/press/types'
import { buildKeyLines, toSingleLine } from './pressSerialize.primitives'

/** 章节引用的文档写法：卷序-章序，未定则空串 */
function formatChapterRef(ref: OutlineChapterRef | null): string {
    return ref === null ? '' : `${String(ref.volumeOrder)}-${String(ref.chapterOrder)}`
}

/** 结构纲段落：每个阶段一个三级块，转折类型、卷位、叙事作用与主角变化写键值行 */
export function serializeStructureSection(plan: OutlinePlan): string {
    return plan.acts
        .map((act) =>
            [
                `### ${act.name}`,
                ...buildKeyLines([
                    ['id', act.id],
                    ['类型', act.kind === 'none' ? '' : ACT_KIND_META[act.kind].label],
                    ['卷位', act.volumeOrder === null ? '' : `第${String(act.volumeOrder)}卷`],
                    ['叙事作用', act.narrativeRole],
                    ['事件', act.event],
                    ['主角变化', act.protagonistChange],
                ]),
            ].join('\n'),
        )
        .join('\n\n')
}

/** 单条伏笔块：类型与状态写文案，埋设章与回收章写「卷序-章序」，触发者写姓名 */
function buildClueBlock(clue: OutlineClue, nameById: ReadonlyMap<string, string>): string {
    return [
        `### ${clue.name}`,
        ...buildKeyLines([
            ['id', clue.id],
            ['类型', clue.kind],
            ['埋设章', formatChapterRef(clue.plant)],
            ['回收章', formatChapterRef(clue.payoff)],
            ['触发者', nameById.get(clue.triggerId) ?? ''],
            ['状态', clue.status],
            ['备注', clue.note],
        ]),
    ].join('\n')
}

/** 伏笔线索段落正文：整段由线索表重建，顺序即线索表顺序 */
export function serializeClueSection(plan: OutlinePlan, characters: readonly CharacterCard[]): string {
    const nameById = new Map(characters.map((character) => [character.id, character.name]))
    return plan.clues.map((clue) => buildClueBlock(clue, nameById)).join('\n\n')
}

/**
 * 单条成长节点：一行写完轨道、成长值、章序与备注。
 * 关键约束：章序省略时必须留空段占位，否则备注会被解析成章序；末尾空段直接裁掉。
 */
function buildGrowthLine(point: GrowthPoint): string {
    const segments = [
        toSingleLine(point.value),
        point.chapterOrder === null ? '' : `第${String(point.chapterOrder)}章`,
        toSingleLine(point.note),
    ]
    while (segments.length > 1 && segments[segments.length - 1] === '') {
        segments.pop()
    }
    return `- ${GROWTH_TRACK_META[point.track].label}：${segments.join('｜')}`
}

/** 成长线段落正文：按卷分组，三级标题写「第N卷」，卷内节点保持原有顺序 */
export function serializeGrowthSection(plan: OutlinePlan): string {
    const groups = new Map<number, GrowthPoint[]>()
    for (const point of plan.growth) {
        const list = groups.get(point.volumeOrder) ?? []
        list.push(point)
        groups.set(point.volumeOrder, list)
    }
    return [...groups.entries()]
        .sort(([left], [right]) => left - right)
        .map(([volumeOrder, points]) => {
            const lines = points.filter((point) => point.value.trim().length > 0).map((point) => buildGrowthLine(point))
            return lines.length === 0 ? '' : `### 第${String(volumeOrder)}卷\n\n${lines.join('\n')}`
        })
        .filter((block) => block.length > 0)
        .join('\n\n')
}
