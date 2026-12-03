/**
 * 角色卡序列化：二级标题起块，三级分组、四级字段。
 * 复用约定：字段值折行取 pressSerialize.primitives，体型展示文案取 constants 元数据表。
 * 关键约束：空字段与空封面不落盘，清空字段等于让标题从文档消失。
 */
import type { PressApplyBlock } from '@shared/types/press'
import { CHARACTER_BODY_TYPE_META } from '@webview/workflow/press/constants'
import type { CharacterCard } from '@webview/workflow/press/types'
import { toSingleLine } from './pressSerialize.primitives'

/** 角色卡字段组：三级标题分组，组内每个字段一个四级标题 */
interface CharacterFieldGroup {
    title: string
    fields: readonly (readonly [string, string])[]
}

/**
 * 角色卡正文：`## 角色名` 起块，三级标题分组、四级标题承载字段。
 * 关键约束：块标题必须是二级——角色文档的一级标题留给文件抬头，writer 按一/二级边界切块；
 * 空字段不写标题，因此清空某字段等于让它的标题消失；
 * 封面为空表示未设置，同样不写，避免把空串读成「有封面但无效」。
 */
function buildCharacterBlock(character: CharacterCard): string {
    const groups: readonly CharacterFieldGroup[] = [
        {
            title: '身份档案',
            fields: [
                ['id', character.id],
                ['姓名', character.name],
                ['别名', character.alias],
                ['分类', character.role],
                ['性别', character.gender],
                ['年龄', character.age],
                ['身高', character.height],
                ['体型', CHARACTER_BODY_TYPE_META[character.bodyType].label],
                ['身份', character.identity],
            ],
        },
        {
            title: '外貌形象',
            fields: [
                ['外貌标签', character.appearanceTags.join('、')],
                ['外貌', character.appearance],
                ['画风', character.portraitStyle],
                ['封面', character.coverPortraitId ?? ''],
            ],
        },
        {
            title: '性格与能力',
            fields: [
                ['特质', character.traits.join('、')],
                ['口头禅', character.catchphrase],
                ['能力', character.ability],
            ],
        },
        {
            title: '背景与关系',
            fields: [
                ['背景', character.background],
                ['欲望', character.desire],
                ['弱点', character.weakness],
                ['弧线', character.arc],
                ['关系', character.relation],
            ],
        },
    ]
    const body = groups
        .map((group) => {
            const fields = group.fields
                .map(([title, value]) => [title, toSingleLine(value)] as const)
                .filter(([, value]) => value.length > 0)
                .map(([title, value]) => `#### ${title}\n\n${value}`)
                .join('\n\n')
            return fields.length === 0 ? '' : `### ${group.title}\n\n${fields}`
        })
        .filter((text) => text.length > 0)
        .join('\n\n')
    return body.length > 0 ? `## ${character.name}\n\n${body}` : `## ${character.name}`
}

/** 角色块列表：id 为宿主侧首选匹配键，name 供旧文档兜底，text 含「## 名称」标题行 */
export function serializeCharacterBlocks(characters: CharacterCard[]): PressApplyBlock[] {
    return characters.map((character) => ({
        name: character.name,
        id: character.id,
        text: buildCharacterBlock(character),
    }))
}
