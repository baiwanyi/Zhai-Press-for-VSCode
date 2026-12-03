/**
 * 章节与卷命名：序号前缀、展示名、文件名、默认卷名共用同一套规则。
 * 复用约定：章节序号宽度同时服务章节文件与卷目录，避免两处补零口径漂移。
 * 关键约束：toDisplayName 只剥序号与 .md 后缀，保留原可读名；buildChapterDocument 结尾只留一个换行。
 */

/** 章节文件名的序号位数：两位补零，超过 99 自然进位 */
const CHAPTER_ORDER_WIDTH = 2

/** 新建章节的默认标题 */
export const DEFAULT_CHAPTER_TITLE = '未命名章节'

/** 序号前缀：01-卷名、01-章节名.md 等，前缀后接分隔符或直接结束 */
const ORDER_PREFIX_PATTERN = /^(\d+)(?:[-_.、\s]|$)/

/** 参与序号排序的名称：order 为序号前缀，缺失为 null */
export interface OrderedName {
    order: number | null
    name: string
}

/** 读取名称的序号前缀：无前缀或非数字返回 null，缺失前缀的条目排序时置于有序项之后 */
export function readOrderPrefix(value: string): number | null {
    const matched = ORDER_PREFIX_PATTERN.exec(value)
    if (matched?.[1] === undefined) {
        return null
    }
    const parsed = Number.parseInt(matched[1], 10)
    return Number.isNaN(parsed) ? null : parsed
}

/** 按序号前缀升序：有序项在前按数值比较，无序号项在后按名称本地化比较，保证列表稳定 */
export function compareByOrder(left: OrderedName, right: OrderedName): number {
    if (left.order !== null && right.order !== null && left.order !== right.order) {
        return left.order - right.order
    }
    if (left.order !== null && right.order === null) {
        return -1
    }
    if (left.order === null && right.order !== null) {
        return 1
    }
    return left.name.localeCompare(right.name, 'zh')
}

/** 去掉序号前缀与 Markdown 扩展名，得到可直接展示的名称（章节名、卷名共用） */
export function toDisplayName(value: string): string {
    const withoutExtension = value.replace(/\.md$/i, '')
    const stripped = withoutExtension.replace(ORDER_PREFIX_PATTERN, '').trim()
    return stripped.length > 0 ? stripped : withoutExtension
}

/** 生成章节文件名：{两位序号}-未命名章节.md */
export function buildChapterFileName(order: number): string {
    return `${String(order).padStart(CHAPTER_ORDER_WIDTH, '0')}-${DEFAULT_CHAPTER_TITLE}.md`
}

/**
 * 生成重排序号后的章节文件名：保留可读部分，仅替换序号前缀。
 * 用途：跨卷移动章节时按目标卷重排，可读名与正文标题都不改动。
 */
export function buildOrderedChapterFileName(order: number, displayName: string): string {
    return `${String(order).padStart(CHAPTER_ORDER_WIDTH, '0')}-${displayName}.md`
}

/** 自动创建卷的默认名称：作品骨架、无卷兜底与手动新建卷共用同一来源 */
export const DEFAULT_VOLUME_NAME = '默认卷'

/** 默认卷名冲突时的最大后缀尝试次数 */
const MAX_VOLUME_NAME_SUFFIX = 99

/** 生成卷目录名：{两位序号}-{卷名} */
export function buildVolumeDirName(order: number, name: string = DEFAULT_VOLUME_NAME): string {
    return `${String(order).padStart(CHAPTER_ORDER_WIDTH, '0')}-${name}`
}

/**
 * 生成默认卷名：优先「默认卷」，与现有卷名冲突时依次尝试「默认卷 2」「默认卷 3」……
 * @param existingNames 作品下已有卷的展示名集合
 */
export function buildDefaultVolumeName(existingNames: ReadonlySet<string>): string {
    if (!existingNames.has(DEFAULT_VOLUME_NAME)) {
        return DEFAULT_VOLUME_NAME
    }
    for (let suffix = 2; suffix <= MAX_VOLUME_NAME_SUFFIX; suffix += 1) {
        const candidate = `${DEFAULT_VOLUME_NAME} ${String(suffix)}`
        if (!existingNames.has(candidate)) {
            return candidate
        }
    }
    throw new Error(`卷名冲突过多：${DEFAULT_VOLUME_NAME} 已排到 ${String(MAX_VOLUME_NAME_SUFFIX)}`)
}

/** 默认卷序号：作品创建时即生成第一卷 */
export const DEFAULT_VOLUME_ORDER = 1

/** 默认卷目录名：作品骨架创建与「无卷时章节落点」共用同一来源 */
export const DEFAULT_VOLUME_DIR = buildVolumeDirName(DEFAULT_VOLUME_ORDER)

/** 生成章节展示标题：{两位序号} 未命名章节 */
export function buildChapterTitle(order: number): string {
    return `${String(order).padStart(CHAPTER_ORDER_WIDTH, '0')} ${DEFAULT_CHAPTER_TITLE}`
}

/**
 * 生成章节文档：一级标题承载章节标题，正文紧随其后。
 * 关键约束：导入作品与新建章节共用同一套模板；正文结尾统一收敛为一个换行，空正文不留多余空行。
 */
export function buildChapterDocument(title: string, body: string): string {
    const trimmedBody = body.replace(/\s+$/u, '')
    return trimmedBody.length > 0 ? `# ${title}\n${trimmedBody}\n` : `# ${title}\n`
}

/** 生成空章节骨架：标题按两位序号命名，正文留白 */
export function buildChapterSkeleton(order: number): string {
    return buildChapterDocument(buildChapterTitle(order), '')
}
