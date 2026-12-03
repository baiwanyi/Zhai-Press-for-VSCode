/**
 * 工作台序列化原语：字段、键值行、列表小节与正文小节。
 * 复用约定：所有领域序列化都从这里拼装，保证空值省略与标题层级一致。
 * 关键约束：字段正文必须折成单行；条目描述不走这里，以免多段正文被压平。
 */

/**
 * 字段正文折成单行：字段值写在标题下，正文里出现换行会被解析端当成新段落甚至新标题。
 * 条目描述走的是正文段而非字段，保留多段，不经过这里。
 */
export function toSingleLine(value: string): string {
    return value.replace(/\s+/gu, ' ').trim()
}

/**
 * 单个设定字段：`### 标题` + 正文行。
 * 关键约束：标题固定三级——「作品设定」「提取设定」等段落以二级标题起头，
 * 段内出现二级标题会被 writer 当成段落终点，后半段直接被截掉。
 */
export function buildField(title: string, value: string): string {
    return `### ${title}\n\n${toSingleLine(value)}`
}

/** 字段组：空值不写标题，作者清空某字段后它的标题随之从文档里消失 */
export function buildFields(pairs: readonly (readonly [string, string])[]): string {
    return pairs
        .map(([title, value]) => [title, toSingleLine(value)] as const)
        .filter(([, value]) => value.length > 0)
        .map(([title, value]) => buildField(title, value))
        .join('\n\n')
}

/** 键值行：空值不写，避免回写后文档里堆满空字段；解析端缺省即空串 */
export function buildKeyLines(pairs: readonly (readonly [string, string])[]): string[] {
    return pairs
        .map(([key, value]) => [key, toSingleLine(value)] as const)
        .filter(([, value]) => value.length > 0)
        .map(([key, value]) => `- ${key}：${value}`)
}

/** 列表小节：条目一行一条，空列表不写小节；level 为小节标题层级（结构纲 3、卷纲 4） */
export function buildListSection(title: string, items: readonly string[], level = 3): string[] {
    const lines = items.map((item) => toSingleLine(item)).filter((item) => item.length > 0)
    return lines.length === 0 ? [] : ['', `${'#'.repeat(level)} ${title}`, '', ...lines.map((item) => `- ${item}`)]
}

/** 正文小节：单行文本，空值不写小节；level 同上 */
export function buildBodySection(title: string, body: string, level = 3): string[] {
    const text = toSingleLine(body)
    return text.length === 0 ? [] : ['', `${'#'.repeat(level)} ${title}`, '', text]
}
