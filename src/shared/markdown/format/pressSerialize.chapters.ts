/**
 * 卷纲与章节序列化：卷纲段与章节内容段分开产出，由 writer 按固定二级标题替换。
 * 复用约定：字段拼装取 pressSerialize.primitives，标题清洗取 workflow/press/utils。
 * 关键约束：卷名与章名不写序号；人物写姓名不写 id；场景六级标题、计划梗概与节拍五级标题。
 */
import type { CharacterCard, OutlineChapter, OutlineScene, OutlineVolume } from '@webview/workflow/press/types'
import { sceneTitleLabel, stripChapterOrderPrefix, stripVolumeOrderPrefix } from '@webview/workflow/press/utils'
import { buildBodySection, buildKeyLines, buildListSection, toSingleLine } from './pressSerialize.primitives'

/** 场景块：六级标题挂在章的「节拍」小节之后，字段即场景纲五项，顺序与 parseScenes 的读取键一致 */
function buildSceneBlock(scene: OutlineScene): string {
    const lines = buildKeyLines([
        ['欲望', scene.desire],
        ['阻碍', scene.obstacle],
        ['选择', scene.choice],
        ['结果', scene.result],
        ['情绪变化', scene.emotion],
    ])
    return [`###### ${sceneTitleLabel(scene, '')}`, '', ...lines].join('\n')
}

/**
 * 单章节：四级标题挂在「### 章节内容」下，计划梗概与节拍各占一个五级小节，场景用六级标题。
 * 关键约束：除计划梗概与节拍外，其余章纲字段仍写成键值行（留在章标题下），
 * 解析端读取键值行前会先剥离五级及更深的块，因此场景与章可以同名键而不互相污染。
 */
function buildChapterBlock(chapter: OutlineChapter, nameById: ReadonlyMap<string, string>): string {
    const hook = chapter.hook
    // 解析端按「角色名 → id」映射，这里必须写名称而不是 id
    const characterNames = chapter.characterIds
        .map((id) => nameById.get(id))
        .filter((name): name is string => name !== undefined)
    const lines = [
        // 章号不进标题：章序由章块位置决定，标题只写纯名称（存量数据里的「第N章」前缀一并剥掉）
        `#### ${stripChapterOrderPrefix(chapter.title) || '未命名'}`,
        '',
        ...buildKeyLines([
            ['阶段', chapter.stage],
            ['POV', chapter.pov],
            ['目标', chapter.goal],
            ['阻碍', chapter.obstacle],
            ['转折', chapter.turn],
            ['结果', chapter.result],
            ['情绪', chapter.emotion],
            ['实际', chapter.actualSummary],
            ['钩子', hook],
            ['节奏', chapter.pacing],
            ['张力', String(chapter.tension)],
            ['字数', String(chapter.wordCount)],
            // 正常态不落盘，缺省即正常
            ['修订', chapter.revision === 'normal' ? '' : chapter.revision],
            ['地点', chapter.location],
            ['人物', characterNames.join('、')],
        ]),
    ]
    const summary = toSingleLine(chapter.summary)
    if (summary.length > 0) {
        lines.push('', '##### 计划梗概', '', summary)
    }
    const beats = chapter.beats
        .filter((beat) => beat.text.trim().length > 0)
        .map((beat) => `- ${beat.isDone ? '[x]' : '[ ]'} ${beat.text.trim()}`)
    if (beats.length > 0) {
        lines.push('', '##### 节拍', '', beats.join('\n'))
    }
    const scenes = chapter.scenes
        .filter((scene) => scene.title.trim().length > 0)
        .map((scene) => buildSceneBlock(scene))
    if (scenes.length > 0) {
        lines.push('', scenes.join('\n\n'))
    }
    return lines.join('\n')
}

/**
 * 单卷卷纲：三级标题即卷名，卷内固定小节（四级）依次为预计章节数 / 核心事件 / 主要情节 /
 * 关键转折 / 卷末结果。
 */
function buildVolumeOutlineBlock(volume: OutlineVolume): string {
    return [
        // 卷号不进标题：卷序由卷块位置决定，标题只写纯卷名
        `### ${stripVolumeOrderPrefix(volume.name) || '未命名'}`,
        ...(volume.expectedChapters > 0 ? ['', '#### 预计章节数', '', String(volume.expectedChapters)] : []),
        ...buildBodySection('核心事件', volume.coreEvent, 4),
        ...buildListSection('主要情节', volume.mainPlot, 4),
        ...buildListSection('关键转折', volume.turningPoints, 4),
        ...buildBodySection('卷末结果', volume.result, 4),
        '',
    ].join('\n')
}

/** 卷纲段落正文：整批卷纲小节，由 writer 按「## 卷纲」固定标题整段替换 */
export function serializeVolumeOutlinesSection(volumes: readonly OutlineVolume[]): string {
    return volumes.map((volume) => buildVolumeOutlineBlock(volume)).join('\n\n')
}

/**
 * 章节内容段落正文：每卷一个三级标题，卷内是四级章块。
 * 关键约束：卷名与卷纲段同源（同一份卷对象产出），改名两侧天然同步；
 * 没有章节的卷不写空标题，解析端按卷序并集合并。
 * @param characters 用于把章纲里的角色 id 还原成文档要求的角色名
 */
export function serializeChapterSection(
    volumes: readonly OutlineVolume[],
    characters: readonly CharacterCard[],
): string {
    const nameById = new Map(characters.map((character) => [character.id, character.name]))
    return volumes
        .filter((volume) => volume.chapters.length > 0)
        .map((volume) =>
            [
                `### ${stripVolumeOrderPrefix(volume.name) || '未命名'}`,
                '',
                volume.chapters.map((chapter) => buildChapterBlock(chapter, nameById)).join('\n\n'),
            ].join('\n'),
        )
        .join('\n\n')
}
