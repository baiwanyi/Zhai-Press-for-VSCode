/**
 * 图文文档：把群发图文落到存储根 wechat/{YYYYMMDD-HHmm-NN}/，每个文章位一个 Markdown 文件，
 * 封面与正文图片副本统一收在图文目录的 images/ 下。
 * 复用约定：标题提取走 common/db/fileMeta 的 parseTitle（首个一级标题），
 * 文件名合法化复用 note/noteFactory，路径拼装与删除走 common/storagePath。
 * 关键约束：文章位序号（01~08）是显示顺序的唯一真相源，文件名形如 `01-标题.md`；
 * 目录名只表达创建图文、不承载账号信息，账号归属由本地账号记录维护；
 * 同一分钟内按创建顺序递增序号，超过 99 自然扩展为三位；
 * 文件格式与笔记一致——不写也不认 frontmatter，标题就是正文首个 `# 标题`。
 */
import * as path from 'node:path'
import * as vscode from 'vscode'
import { parseTitle } from '@modules/common/db/fileMeta'
import { logger } from '@modules/common/logger'
import { buildStorageUri, deleteResource, isPathExisting, toSafeSegments } from '@modules/common/storagePath'
import { getActiveDocument } from '@modules/editor/activeDocument'
import { openStorageDocument } from '@modules/editor/openDocument'
import { toNoteFileName } from '@modules/note/noteFactory'
import { WECHAT_MODULE_DIR, WECHAT_NEWS_ARTICLE_LIMIT } from '@shared/types/wechat'

/** 图文目录下的图片目录名：封面与正文图片副本都落在这里，正文按 `images/{文件名}` 相对引用 */
export const WECHAT_NEWS_IMAGES_DIR = 'images'

/** 每个图文固定的文章位数量：与平台单次群发的篇数上限一致 */
export const WECHAT_ARTICLE_SLOT_COUNT = WECHAT_NEWS_ARTICLE_LIMIT

/** 文章位序号的定宽位数：不足补零，超过 99 自然扩展为三位 */
const SLOT_DIGITS = 2

/** 文章文件的内容：标题取自首个一级标题，正文不含标题行 */
export interface WechatArticleDoc {
    title: string
    body: string
}

/** 文章位序号转文件名前缀：1 → 01，100 → 100 */
export function readWechatSlotLabel(slot: number): string {
    return String(slot).padStart(SLOT_DIGITS, '0')
}

/** 空文章位的默认标题：未命名文章N，N 为文章位序号且不含空格 */
export function buildWechatDefaultArticleTitle(slot: number): string {
    return `未命名文章${String(slot)}`
}

/** 时间戳：YYYYMMDD-HHmm，定宽便于按名称排序与解析 */
export function buildWechatNewsStamp(now: Date): string {
    const pad = (value: number): string => String(value).padStart(2, '0')
    const date = [String(now.getFullYear()), pad(now.getMonth() + 1), pad(now.getDate())].join('')
    return `${date}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

/**
 * 文章文件名：`序号-h1标题.md`。
 * 关键约束：序号已保证同目录唯一，因此标题重名不再追加「标题 2」——
 * 追加会让「文件名 = 序号 + 标题」的映射在不同目录间不一致。
 */
export function buildWechatDocFileName(slot: number, title: string): string {
    return `${readWechatSlotLabel(slot)}-${toNoteFileName(title)}`
}

/**
 * 从文件名解析文章位序号：只认 `NN-` 与 `NNN-` 两种前缀。
 * 关键约束：超出 01~08 范围或不是序号开头一律返回 null，由调用方按「非文章位文件」处理。
 */
export function readWechatDocSlot(fileName: string): number | null {
    const matched = /^(\d{2,3})-/.exec(fileName)
    if (matched === null) {
        return null
    }
    const slot = Number(matched[1])
    if (!Number.isInteger(slot) || slot < 1 || slot > WECHAT_ARTICLE_SLOT_COUNT) {
        return null
    }
    return slot
}

/**
 * 空文章位判定：标题仍是默认模板、正文为空且没有封面。
 * 关键约束：这类文章位只是占位，不进入草稿与发布，也不计入"至少一篇"的校验。
 */
export function isWechatEmptyArticleSlot(title: string, body: string, slot: number, hasCover: boolean): boolean {
    return !hasCover && body.trim().length === 0 && title === buildWechatDefaultArticleTitle(slot)
}

/** 解析目录名中的序号：`{stamp}-NN` 形态，其它返回 null */
function readIssueSequence(stamp: string, name: string): number | null {
    const prefix = `${stamp}-`
    if (!name.startsWith(prefix)) {
        return null
    }
    const rest = name.slice(prefix.length)
    if (!/^\d{2,}$/.test(rest)) {
        return null
    }
    const sequence = Number(rest)
    return Number.isInteger(sequence) && sequence > 0 ? sequence : null
}

/** 目录内下一个可用序号：取同分钟最大序号 +1，超过 99 自然扩展为三位 */
function pickNextIssueSequence(stamp: string, taken: ReadonlySet<string>): number {
    let max = 0
    for (const name of taken) {
        const sequence = readIssueSequence(stamp, name)
        if (sequence !== null && sequence > max) {
            max = sequence
        }
    }
    return max + 1
}

/** 列出目录内的名称（小写）：目录不存在时返回空集合，调用方据此判断重名 */
export async function readWechatDirectoryNames(root: vscode.Uri, relativePath: string): Promise<Set<string>> {
    const uri = buildStorageUri(root, toSafeSegments(relativePath, '图文目录'))
    try {
        const entries = await vscode.workspace.fs.readDirectory(uri)
        return new Set(entries.map(([name]) => name.toLowerCase()))
    } catch {
        return new Set()
    }
}

/** 创建图文目录并返回相对存储根的路径，形如 wechat/20261122-0100-01 */
export async function createWechatNewsDirectory(root: vscode.Uri, now: Date): Promise<string> {
    const taken = await readWechatDirectoryNames(root, WECHAT_MODULE_DIR)
    const stamp = buildWechatNewsStamp(now)
    const sequence = pickNextIssueSequence(stamp, taken)
    const segments = [WECHAT_MODULE_DIR, `${stamp}-${readWechatSlotLabel(sequence)}`]
    await vscode.workspace.fs.createDirectory(buildStorageUri(root, segments))
    return segments.join('/')
}

/**
 * 剥掉正文最前的一级标题：标题单独由文件名与库内 title 承载，正文再出现一次会重复。
 * 关键约束：只剥第一处且必须位于正文最前（允许前置空行），正文中间的标题保持原样。
 */
export function stripLeadingHeading(body: string): string {
    return body.replace(/^\s*#\s+.+(\r?\n)+/, '')
}

/** 拼装文章文件：与笔记一致，只有一级标题与正文，不写 frontmatter */
export function buildWechatArticleContent(title: string, body: string): string {
    const trimmed = body.trim()
    return trimmed.length === 0 ? `# ${title}\n` : `# ${title}\n\n${trimmed}\n`
}

/**
 * 拆解文章文件：标题取首个一级标题，正文剥掉标题行。
 * 关键约束：文件里没有元数据块，也不做 frontmatter 兼容——标题的唯一来源就是正文的 `# 标题`。
 */
export function parseWechatArticleContent(content: string): WechatArticleDoc {
    return {
        title: parseTitle(content).trim(),
        body: stripLeadingHeading(content).trim(),
    }
}

/** 写文章文件：目录不存在时先建，调用方随后把返回路径落库 */
export async function writeWechatArticleDoc(root: vscode.Uri, relativePath: string, content: string): Promise<void> {
    const uri = buildStorageUri(root, toSafeSegments(relativePath, '文章'))
    await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(uri.fsPath)))
    await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(content))
}

/**
 * 写图文图片：落到 {图文目录}/images/ 下，返回存储根相对路径。
 * 关键约束：文件名由调用方分配（调用方已避开同名占用），同名直接覆盖；
 * 字节内容不做格式校验，格式由调用方在写入前决定。
 */
export async function writeWechatIssueImage(
    root: vscode.Uri,
    dirPath: string,
    fileName: string,
    bytes: Uint8Array,
): Promise<string> {
    const relativePath = `${dirPath}/${WECHAT_NEWS_IMAGES_DIR}/${fileName}`
    const uri = buildStorageUri(root, toSafeSegments(relativePath, '图文图片'))
    await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(uri.fsPath)))
    await vscode.workspace.fs.writeFile(uri, bytes)
    return relativePath
}

/** 读取文件原文：文件缺失返回 null，由调用方决定提示文案 */
export async function readWechatArticleContent(root: vscode.Uri, relativePath: string): Promise<string | null> {
    const uri = buildStorageUri(root, toSafeSegments(relativePath, '文章'))
    try {
        return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8')
    } catch {
        return null
    }
}

/** 读取并拆解文章文件：文件缺失返回 null */
export async function readWechatArticleDoc(root: vscode.Uri, relativePath: string): Promise<WechatArticleDoc | null> {
    const raw = await readWechatArticleContent(root, relativePath)
    return raw === null ? null : parseWechatArticleContent(raw)
}

/**
 * 读取发布用内容：文件是唯一来源，缺失或正文为空一律抛错。
 * 关键约束：标题缺一级标题行时回落到库内标题，避免手改丢了标题后无法发布。
 */
export async function readWechatArticleForPublish(
    root: vscode.Uri,
    relativePath: string,
    fallbackTitle: string,
): Promise<WechatArticleDoc> {
    const doc = await readWechatArticleDoc(root, relativePath)
    if (doc === null) {
        throw new Error(`《${fallbackTitle}》的正文文件已丢失：${relativePath}，请打开文章保存一次以重建`)
    }
    if (doc.body.length === 0) {
        throw new Error(`《${doc.title || fallbackTitle}》的正文文件内容为空：${relativePath}，请补充内容后再发布`)
    }
    return { title: doc.title.length > 0 ? doc.title : fallbackTitle, body: doc.body }
}

/** 删除单个文章文件：文件本就不存在时视为成功 */
export async function removeWechatArticleDoc(root: vscode.Uri, relativePath: string): Promise<void> {
    const uri = buildStorageUri(root, toSafeSegments(relativePath, '文章'))
    if (!(await isPathExisting(uri))) {
        return
    }
    await deleteResource(uri, false)
}

/** 删除整个图文目录：图文已从库里移除，目录删不掉只记日志，不阻断删除 */
export async function removeWechatNewsDirectory(root: vscode.Uri, relativePath: string): Promise<void> {
    const uri = buildStorageUri(root, toSafeSegments(relativePath, '图文目录'))
    if (!(await isPathExisting(uri))) {
        return
    }
    try {
        await deleteResource(uri, true)
    } catch (cause) {
        logger.warn(`图文目录删除失败：${relativePath}（${cause instanceof Error ? cause.message : String(cause)}）`)
    }
}

/** 重命名文章文件：目标名由调用方选好，绝不覆盖既有文件 */
export async function renameWechatArticleDoc(root: vscode.Uri, fromPath: string, toPath: string): Promise<void> {
    const fromUri = buildStorageUri(root, toSafeSegments(fromPath, '文章'))
    const toUri = buildStorageUri(root, toSafeSegments(toPath, '文章'))
    await vscode.workspace.fs.rename(fromUri, toUri, { overwrite: false })
}

/**
 * 改名后把编辑器切到新文件：旧路径已不存在，继续编辑会写到一个被移走的位置。
 * 关键约束：只处理当前活动文档；先打开新文件再关掉旧标签，避免中间态丢失上下文。
 */
export async function focusWechatArticleIfActive(
    root: vscode.Uri,
    previousPath: string,
    nextPath: string,
): Promise<void> {
    const active = getActiveDocument()
    if (active === null) {
        return
    }
    const previousUri = buildStorageUri(root, toSafeSegments(previousPath, '文章'))
    if (active.uri.toString() !== previousUri.toString()) {
        return
    }
    const oldTab = vscode.window.tabGroups.all
        .flatMap((group) => group.tabs)
        .find((tab) => {
            if (tab.input instanceof vscode.TabInputText) {
                return tab.input.uri.toString() === previousUri.toString()
            }
            if (tab.input instanceof vscode.TabInputCustom) {
                return tab.input.uri.toString() === previousUri.toString()
            }
            return false
        })
    const nextUri = buildStorageUri(root, toSafeSegments(nextPath, '文章'))
    await openStorageDocument(nextUri)
    if (oldTab !== undefined) {
        await vscode.window.tabGroups.close(oldTab)
    }
}
