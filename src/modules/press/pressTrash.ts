/**
 * 作品回收站适配：整部作品、卷、章节三种粒度共用统一回收站，并各自提供恢复策略。
 * 复用 common/storagePath 的路径构造与片段校验、projectFactory 的序号前缀与展示名口径、
 * IndexService 的单文件索引与前缀清理能力。
 * 关键约束：恢复落点优先原位，目标已存在时作品名顺延、卷序号递增、章节文件名顺延，绝不覆盖既有内容；
 * 目录恢复后递归重建索引，不依赖 watcher 的创建回调；路径一律校验为 press/{作品}/… 形态，禁止越出作品目录。
 */
import * as vscode from 'vscode'
import { logger } from '@modules/common/logger'
import { PRESS_MODULE_DIR } from '@modules/common/projectPath'
import { buildStorageUri, isPathExisting, toSafeSegments } from '@modules/common/storagePath'
import type { TrashMeta, TrashRestorer } from '@modules/common/trash/trashStore'
import {
    PROJECT_CHAPTER_DIR,
    buildVolumeDirName,
    readOrderPrefix,
    toDisplayName,
} from '@shared/markdown/format/project'
import type { TrashContentKind } from '@shared/types/trash'

/** 作品相关回收站内容的类型标识：与契约中的 kind 同值 */
export const PRESS_TRASH_KINDS = {
    project: 'pressProject',
    volume: 'pressVolume',
    chapter: 'pressChapter',
} as const satisfies Record<string, TrashContentKind>

/** 恢复所需的索引能力：目录恢复后逐份重建，单章恢复只补一条 */
export interface PressTrashIndexer {
    indexFile: (uri: vscode.Uri) => Promise<void>
}

/** 顺延命名的最大尝试次数：超出即放弃该条恢复 */
const MAX_NAME_ATTEMPTS = 50

/** 作品快照：记录原目录与展示名 */
interface PressProjectPayload {
    dirPath: string
}

/** 卷快照：记录所属作品与原卷目录 */
interface PressVolumePayload {
    dirPath: string
    volumeDir: string
}

/** 章节快照：记录原章节相对路径 */
interface PressChapterPayload {
    path: string
}

/** 解析作品快照：dirPath 必须是 press/{作品名} 两段 */
function readProjectPayload(meta: TrashMeta): PressProjectPayload {
    const { dirPath } = meta.payload
    if (typeof dirPath !== 'string') {
        throw new Error(`回收站记录缺失或损坏：${meta.title}`)
    }
    readProjectSegments(dirPath)
    return { dirPath }
}

/** 解析卷快照：作品目录两段、卷目录单段 */
function readVolumePayload(meta: TrashMeta): PressVolumePayload {
    const { dirPath, volumeDir } = meta.payload
    if (typeof dirPath !== 'string' || typeof volumeDir !== 'string') {
        throw new Error(`回收站记录缺失或损坏：${meta.title}`)
    }
    readProjectSegments(dirPath)
    const volumeSegments = toSafeSegments(volumeDir, '卷')
    if (volumeSegments.length !== 1) {
        throw new Error(`卷目录非法：${volumeDir}`)
    }
    return { dirPath, volumeDir: volumeSegments[0] ?? '' }
}

/** 解析章节快照：必须落在 press/{作品名}/Chapters/ 之下 */
function readChapterPayload(meta: TrashMeta): PressChapterPayload {
    const { path } = meta.payload
    if (typeof path !== 'string') {
        throw new Error(`回收站记录缺失或损坏：${meta.title}`)
    }
    readChapterSegments(path)
    return { path }
}

/** 校验作品目录：恰好 press/{作品名} 两段 */
function readProjectSegments(dirPath: string): string[] {
    const segments = toSafeSegments(dirPath, '作品')
    if (segments.length !== 2 || segments[0] !== PRESS_MODULE_DIR) {
        throw new Error(`作品路径非法：${dirPath}`)
    }
    return segments
}

/** 校验章节路径：press/{作品名}/Chapters/… 且以 .md 结尾 */
function readChapterSegments(path: string): string[] {
    const segments = toSafeSegments(path, '章节')
    const fileName = segments[segments.length - 1] ?? ''
    if (
        segments.length < 4 ||
        segments[0] !== PRESS_MODULE_DIR ||
        segments[2] !== PROJECT_CHAPTER_DIR ||
        !fileName.toLowerCase().endsWith('.md')
    ) {
        throw new Error(`章节路径非法：${path}`)
    }
    return segments
}

/** 创建整部作品的恢复策略：目录搬回 press/ 下并重建索引 */
export function createPressProjectTrashRestorer(indexer: PressTrashIndexer): TrashRestorer {
    return async ({ meta, dataUri, root }): Promise<string> => {
        const { dirPath } = readProjectPayload(meta)
        const segments = readProjectSegments(dirPath)
        const name = segments[1] ?? ''
        const targetSegments = await findAvailableProjectSegments(root, name)
        const target = buildStorageUri(root, targetSegments)
        await vscode.workspace.fs.rename(dataUri, target, { overwrite: false })
        await indexDirectory(indexer, target)
        const restoredPath = targetSegments.join('/')
        logger.info(`作品已从回收站恢复：${restoredPath}`)
        return restoredPath
    }
}

/** 创建卷的恢复策略：整卷目录搬回原作品的 Chapters/ 下并重建索引 */
export function createPressVolumeTrashRestorer(indexer: PressTrashIndexer): TrashRestorer {
    return async ({ meta, dataUri, root }): Promise<string> => {
        const { dirPath, volumeDir } = readVolumePayload(meta)
        const segments = readProjectSegments(dirPath)
        const chapterRoot = buildStorageUri(root, [...segments, PROJECT_CHAPTER_DIR])
        await vscode.workspace.fs.createDirectory(chapterRoot)
        const targetDir = await findAvailableVolumeDir(chapterRoot, volumeDir)
        const target = vscode.Uri.joinPath(chapterRoot, targetDir)
        await vscode.workspace.fs.rename(dataUri, target, { overwrite: false })
        await indexDirectory(indexer, target)
        const restoredPath = [...segments, PROJECT_CHAPTER_DIR, targetDir].join('/')
        logger.info(`卷已从回收站恢复：${restoredPath}`)
        return restoredPath
    }
}

/** 创建章节的恢复策略：文件搬回原卷目录并补索引 */
export function createPressChapterTrashRestorer(indexer: PressTrashIndexer): TrashRestorer {
    return async ({ meta, dataUri, itemUri, root }): Promise<string> => {
        const { path } = readChapterPayload(meta)
        const segments = readChapterSegments(path)
        const fileName = segments[segments.length - 1] ?? ''
        const sourceUri = await findSourceFile(dataUri, itemUri, fileName)
        const targetDirectory = buildStorageUri(root, segments.slice(0, -1))
        await vscode.workspace.fs.createDirectory(targetDirectory)
        const targetName = await findAvailableFileName(targetDirectory, fileName)
        const targetUri = vscode.Uri.joinPath(targetDirectory, targetName)
        await vscode.workspace.fs.rename(sourceUri, targetUri, { overwrite: false })
        await indexer.indexFile(targetUri)
        const restoredPath = [...segments.slice(0, -1), targetName].join('/')
        logger.info(`章节已从回收站恢复：${restoredPath}`)
        return restoredPath
    }
}

/** 作品落点：原名被占用时顺延「原名 2」「原名 3」…… */
async function findAvailableProjectSegments(root: vscode.Uri, name: string): Promise<string[]> {
    for (let index = 1; index <= MAX_NAME_ATTEMPTS; index += 1) {
        const candidate = index === 1 ? name : `${name} ${String(index)}`
        const segments = [PRESS_MODULE_DIR, candidate]
        if (!(await isPathExisting(buildStorageUri(root, segments)))) {
            return segments
        }
    }
    throw new Error(`恢复失败：${name} 连续 ${String(MAX_NAME_ATTEMPTS)} 次重名`)
}

/** 卷落点：原目录被占用时按现有最大序号顺延，保留可读卷名 */
async function findAvailableVolumeDir(chapterRoot: vscode.Uri, volumeDir: string): Promise<string> {
    if (!(await isPathExisting(vscode.Uri.joinPath(chapterRoot, volumeDir)))) {
        return volumeDir
    }
    const entries = await readDirectorySafe(chapterRoot)
    const orders = entries
        .map(([name, fileType]) => (fileType === vscode.FileType.Directory ? readOrderPrefix(name) : null))
        .filter((order): order is number => order !== null)
    const baseOrder = orders.length === 0 ? 1 : Math.max(...orders) + 1
    const displayName = toDisplayName(volumeDir)
    for (let attempt = 0; attempt < MAX_NAME_ATTEMPTS; attempt += 1) {
        const candidate = buildVolumeDirName(baseOrder + attempt, displayName)
        if (!(await isPathExisting(vscode.Uri.joinPath(chapterRoot, candidate)))) {
            return candidate
        }
    }
    throw new Error(`恢复失败：${volumeDir} 连续 ${String(MAX_NAME_ATTEMPTS)} 次重名`)
}

/** 章节落点：同名时顺延「标题 2.md」，序号前缀保持不变 */
async function findAvailableFileName(directory: vscode.Uri, fileName: string): Promise<string> {
    if (!(await isPathExisting(vscode.Uri.joinPath(directory, fileName)))) {
        return fileName
    }
    const base = fileName.replace(/\.md$/iu, '')
    for (let index = 2; index <= MAX_NAME_ATTEMPTS; index += 1) {
        const candidate = `${base} ${String(index)}.md`
        if (!(await isPathExisting(vscode.Uri.joinPath(directory, candidate)))) {
            return candidate
        }
    }
    throw new Error(`恢复失败：${fileName} 连续 ${String(MAX_NAME_ATTEMPTS)} 次重名`)
}

/** 定位正文：新布局在 data/ 下，旧记录直接放在条目根目录 */
async function findSourceFile(dataUri: vscode.Uri, itemUri: vscode.Uri, fileName: string): Promise<vscode.Uri> {
    const candidates = [vscode.Uri.joinPath(dataUri, fileName), vscode.Uri.joinPath(itemUri, fileName)]
    for (const candidate of candidates) {
        if (await isPathExisting(candidate)) {
            return candidate
        }
    }
    throw new Error(`回收站记录缺少正文文件：${fileName}`)
}

/** 递归索引目录内的全部 Markdown：目录恢复后不等 watcher 防抖即可见 */
async function indexDirectory(indexer: PressTrashIndexer, directory: vscode.Uri): Promise<void> {
    const entries = await readDirectorySafe(directory)
    for (const [name, fileType] of entries) {
        const child = vscode.Uri.joinPath(directory, name)
        if (fileType === vscode.FileType.Directory) {
            await indexDirectory(indexer, child)
            continue
        }
        if (name.toLowerCase().endsWith('.md')) {
            await indexer.indexFile(child)
        }
    }
}

/** 读目录：目录不存在时返回空数组 */
async function readDirectorySafe(uri: vscode.Uri): Promise<[string, vscode.FileType][]> {
    try {
        return await vscode.workspace.fs.readDirectory(uri)
    } catch {
        return []
    }
}
