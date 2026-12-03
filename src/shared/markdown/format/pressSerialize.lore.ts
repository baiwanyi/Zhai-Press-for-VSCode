/**
 * 设定条目序列化：势力、地点、物品三类条目块。
 * 复用约定：人物关联按 id→姓名映射写文档，字段层级由三级标题承载。
 * 关键约束：id 必须落盘；描述保留多段正文；封面只写图片标识不写 URL。
 */
import type { PressApplyBlock } from '@shared/types/press'
import type { CharacterCard, LoreEntry, LoreKind } from '@webview/workflow/press/types'

/**
 * 单个条目块：二级标题起条，标识与关联写三级标题下的单行，描述作为三级标题下的正文段。
 * 关键约束：id 必须落盘（设定图与媒体引用靠它区分归属），关联人物写姓名而不是 id，文档可读也能手改；
 * 描述可以多段——它不在字典型字段里，换行不会破坏结构。
 */
function buildLoreBlock(entry: LoreEntry, nameById: ReadonlyMap<string, string>): string {
    const sections = [`### id\n\n${entry.id}`]
    if (entry.kind === 'faction') {
        const memberNames = entry.memberIds
            .map((id) => nameById.get(id))
            .filter((name): name is string => name !== undefined)
        if (memberNames.length > 0) {
            sections.push(`### 关联人物\n\n${memberNames.join('、')}`)
        }
    }
    // 封面只存图片标识：图片本体在 Images 下，URL 由宿主按会话签发，不能写进文档
    if (entry.coverImageId !== null) {
        sections.push(`### 封面\n\n${entry.coverImageId}`)
    }
    const description = entry.description.trim()
    if (description.length > 0) {
        sections.push(`### 描述\n\n${description}`)
    }
    return `## ${entry.name}\n\n${sections.join('\n\n')}`
}

/**
 * 条目块按分类分组：每类对应一份文档，调用方按分类发起各自的分段保存。
 * name 作为宿主侧的匹配键，text 是含「## 名称」标题行的完整块。
 */
export function serializeLoreBlocks(
    entries: readonly LoreEntry[],
    characters: readonly CharacterCard[],
): Record<LoreKind, PressApplyBlock[]> {
    const nameById = new Map(characters.map((character) => [character.id, character.name]))
    const blocks: Record<LoreKind, PressApplyBlock[]> = { faction: [], place: [], item: [] }
    for (const entry of entries) {
        blocks[entry.kind].push({ name: entry.name, id: entry.id, text: buildLoreBlock(entry, nameById) })
    }
    return blocks
}
