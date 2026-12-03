/**
 * 人物卡解析：角色块、体型与画风归一、角色名索引。
 */

import { DEFAULT_PORTRAIT_STYLE, PORTRAIT_STYLES } from '@shared/types/imageStyle'
import type { PortraitStyle } from '@shared/types/imageStyle'
import { isMediaId } from '@shared/types/mediaPath'
import { isPressCharacterId } from '@shared/types/press'
import type { CharacterBodyType, CharacterCard, CharacterGender, CharacterRole } from '@webview/workflow/press/types'
import { readHeadingFields, splitSections } from './pressDocument.sections'
import { buildStableId } from './pressDocument.stableId'
import { readLabel, toList } from './pressDocument.values'
import type { DocumentSection } from './pressDocument.types'

const ROLE_LABELS: Readonly<Record<string, CharacterRole>> = {
    protagonist: 'protagonist',
    supporting: 'supporting',
    antagonist: 'antagonist',
    neutral: 'neutral',
    extra: 'extra',
}

/** 性别白名单：建卡必选其一，未识别按男处理 */
const GENDER_LABELS: Readonly<Record<string, CharacterGender>> = {
    male: 'male',
    female: 'female',
}

const BODY_TYPE_LABELS: Readonly<Record<string, CharacterBodyType>> = {
    petite: 'petite',
    娇小: 'petite',
    小巧: 'petite',
    lean: 'lean',
    清瘦: 'lean',
    偏瘦: 'lean',
    瘦削: 'lean',
    slim: 'slim',
    纤细: 'slim',
    苗条: 'slim',
    tall: 'tall',
    修长: 'tall',
    高挑: 'tall',
    average: 'average',
    匀称: 'average',
    中等: 'average',
    正常: 'average',
    athletic: 'athletic',
    健壮: 'athletic',
    健硕: 'athletic',
    强壮: 'athletic',
    burly: 'burly',
    魁梧: 'burly',
    壮硕: 'burly',
    round: 'round',
    圆润: 'round',
    丰满: 'round',
    plump: 'plump',
    丰腴: 'plump',
    微胖: 'plump',
    heavy: 'heavy',
    肥胖: 'heavy',
    臃肿: 'heavy',
}

function toBodyType(value: string | undefined): CharacterBodyType {
    return BODY_TYPE_LABELS[readLabel(value, 'average')] ?? 'average'
}

const PORTRAIT_STYLE_LABELS: Readonly<Record<string, PortraitStyle>> = {
    智能匹配: 'auto',
    日漫: 'anime',
    古风: 'guofeng',
    写实: 'realistic',
    电影: 'cinematic',
    摄影: 'photo',
    像素风: 'pixel',
    游戏原画: 'gameart',
}

function toPortraitStyle(value: string | undefined): PortraitStyle {
    const label = value?.trim() ?? ''
    const fromKey = PORTRAIT_STYLES.find((item) => item === label)
    return fromKey ?? PORTRAIT_STYLE_LABELS[label] ?? DEFAULT_PORTRAIT_STYLE
}

const CHARACTER_DOC_HEADINGS: readonly string[] = ['角色设定', '角色索引']

function readCharacterSections(text: string): DocumentSection[] {
    return splitSections(text, 2).filter((section) => !CHARACTER_DOC_HEADINGS.includes(section.title))
}

function parseCharacters(text: string): CharacterCard[] {
    const cards: CharacterCard[] = []
    const usedIds = new Set<string>()
    for (const section of readCharacterSections(text)) {
        const values = readHeadingFields(section.content)
        const name = values.get('姓名') ?? section.title
        if (name.length === 0) {
            continue
        }
        const rawId = values.get('id')
        const baseId = rawId !== undefined && isPressCharacterId(rawId) ? rawId : buildStableId(name)
        let id = baseId
        let salt = 1
        while (usedIds.has(id) && salt <= 100) {
            // 重名角色换个散列盐重新取号，保持 8 位数字形态——拼后缀会破坏标识规范
            id = buildStableId(`${name}#${String(salt)}`)
            salt += 1
        }
        if (usedIds.has(id)) {
            throw new Error(`角色标识冲突：${name}`)
        }
        usedIds.add(id)
        const roleLabel = readLabel(values.get('分类'), 'supporting')
        const genderLabel = readLabel(values.get('性别'), 'male')
        const coverId = values.get('封面') ?? ''
        cards.push({
            id,
            name,
            alias: values.get('别名') ?? '',
            role: ROLE_LABELS[roleLabel] ?? 'supporting',
            gender: GENDER_LABELS[genderLabel] ?? 'male',
            age: values.get('年龄') ?? '',
            height: values.get('身高') ?? '',
            bodyType: toBodyType(values.get('体型')),
            identity: values.get('身份') ?? '',
            appearanceTags: toList(values.get('外貌标签')),
            appearance: values.get('外貌') ?? '',
            traits: toList(values.get('特质') ?? values.get('性格')),
            background: values.get('背景') ?? values.get('背景故事') ?? '',
            desire: values.get('欲望') ?? '',
            weakness: values.get('弱点') ?? '',
            catchphrase: values.get('口头禅') ?? '',
            ability: values.get('能力') ?? '',
            arc: values.get('弧线') ?? '',
            relation: values.get('关系') ?? '',
            portraits: [],
            // 封面只存媒体 id：图片本体在 images/ 下，URL 由宿主按会话签发，不能写进文档；
            // 出处类别由媒体索引判定，文档侧只校验格式，非媒体 id（历史命名或手改值）一律清空
            coverPortraitId: isMediaId(coverId) ? coverId : null,
            portraitStyle: toPortraitStyle(values.get('画风')),
        })
    }
    return cards
}

function buildCharacterIndex(characters: CharacterCard[]): Map<string, string> {
    const index = new Map<string, string>()
    for (const character of characters) {
        index.set(character.name, character.id)
        if (character.alias.length > 0) {
            index.set(character.alias, character.id)
        }
    }
    return index
}

export { parseCharacters, buildCharacterIndex }
