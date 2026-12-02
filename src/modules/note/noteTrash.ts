/**
 * 笔记回收站适配：把待删笔记移入统一回收站，并为该类型提供恢复策略。
 * 复用 common/trash 的 add 与路径校验、IndexService 的单文件索引能力、common/config 的存储根解析。
 * 关键约束：笔记正文单独搬进条目 data 目录，搬移失败由统一仓储整条回滚；
 * 恢复落点优先原笔记本，原目录不存在时落未分类，同名冲突顺延序号，绝不覆盖既有笔记；
 * 旧版回收站记录（正文直接放在条目根目录、没有 kind/payload）仍可恢复，读取时按两种布局依次查找。
 */
import * as vscode from 'vscode'
import { resolveStorageRoot } from '@modules/common/config'
import { UNCLASSIFIED_NOTEBOOK_ID } from '@modules/common/db/statsRepository'
import { logger } from '@modules/common/logger'
import { buildStorageUri, isPathExisting, toSafeSegments, toStorageRelativePath } from '@modules/common/storagePath'
import type { TrashMeta, TrashRestorer, TrashStore } from '@modules/common/trash/trashStore'
import type { TrashContentKind } from '@shared/types/trash'

/** 笔记扩展名：恢复时只认 Markdown，避免把误入回收站的其它文件当笔记恢复 */
const NOTE_EXTENSION = '.md'

/** 同名冲突的最大顺延次数，超出即放弃该条恢复 */
const MAX_RESTORE_ATTEMPTS = 50

/** 笔记的回收站内容类型：与契约中的 kind 同值 */
export const NOTE_TRASH_KIND: TrashContentKind = 'note'

/** 恢复所需的索引能力：恢复后主动收敛，不依赖 watcher 的创建回调 */
export interface NoteTrashIndexer {
    indexFile: (uri: vscode.Uri) => Promise<void>
}

/** 入站笔记：调用方已按索引库校验过存在性 */
export interface NoteTrashEntryInput {
    /** 原笔记的相对存储根路径 */
    indexPath: string
    /** 原所属笔记本 id */
    notebookId: string
    /** 原所属笔记本展示名 */
    notebookName: string
    /** 笔记标题 */
    title: string
}

/** 笔记恢复快照：恢复时据此还原归属 */
interface NoteTrashPayload {
    originalPath: string
    notebookId: string
    notebookName: string
}

/** 解析笔记快照：字段类型全部校验，任一不符即视为损坏记录 */
function readNotePayload(meta: TrashMeta): NoteTrashPayload {
    const { originalPath, notebookId, notebookName } = meta.payload
    if (typeof originalPath !== 'string' || typeof notebookId !== 'string' || typeof notebookName !== 'string') {
        throw new Error(`回收站记录缺失或损坏：${meta.title}`)
    }
    return { originalPath, notebookId, notebookName }
}

/**
 * 把一篇笔记移入统一回收站。
 * 关键约束：调用方须已确认路径在索引库内且文件有未保存修改时拒绝删除；
 * 搬移失败由统一仓储回滚整条记录，避免列表显示已删除而磁盘仍在原处。
 */
export async function moveNoteToTrash(trash: TrashStore, entry: NoteTrashEntryInput): Promise<string> {
    const root = resolveStorageRoot()
    const segments = toSafeSegments(toStorageRelativePath(entry.indexPath, '笔记'), '笔记')
    const fileName = segments[segments.length - 1] ?? ''
    const sourceUri = buildStorageUri(root, segments)
    return trash.add({
        kind: NOTE_TRASH_KIND,
        title: entry.title,
        location: segments.join('/'),
        payload: {
            originalPath: segments.join('/'),
            notebookId: entry.notebookId,
            notebookName: entry.notebookName,
        },
        moveIn: async (dataUri) => {
            await vscode.workspace.fs.createDirectory(dataUri)
            await vscode.workspace.fs.rename(sourceUri, vscode.Uri.joinPath(dataUri, fileName), {
                overwrite: false,
            })
        },
    })
}

/** 创建笔记恢复策略：搬回原笔记本并重新索引 */
export function createNoteTrashRestorer(indexer: NoteTrashIndexer): TrashRestorer {
    return async ({ meta, dataUri, itemUri, root }): Promise<string> => {
        const payload = readNotePayload(meta)
        const originalSegments = toSafeSegments(toStorageRelativePath(payload.originalPath, '笔记'), '笔记')
        const fileName = originalSegments[originalSegments.length - 1] ?? ''
        if (!fileName.toLowerCase().endsWith(NOTE_EXTENSION)) {
            throw new Error(`回收站记录不是笔记文档：${payload.originalPath}`)
        }
        const sourceUri = await findSourceFile(dataUri, itemUri, fileName)
        const notebookId = await resolveRestoreNotebook(payload.notebookId)
        const targetDirectory = buildStorageUri(root, notebookId.split('/'))
        await vscode.workspace.fs.createDirectory(targetDirectory)
        const targetName = await findAvailableName(targetDirectory, fileName)
        const targetUri = buildStorageUri(root, [...notebookId.split('/'), targetName])
        await vscode.workspace.fs.rename(sourceUri, targetUri, { overwrite: false })
        await indexer.indexFile(targetUri)
        const restoredPath = [...notebookId.split('/'), targetName].join('/')
        logger.info(`笔记已从回收站恢复：${restoredPath}`)
        return restoredPath
    }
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

/** 恢复落点：原笔记本目录仍存在则原位恢复，否则落未分类 */
async function resolveRestoreNotebook(notebookId: string): Promise<string> {
    const root = resolveStorageRoot()
    const segments = toSafeSegments(toStorageRelativePath(notebookId, '笔记本'), '笔记本')
    if (await isPathExisting(buildStorageUri(root, segments))) {
        return segments.join('/')
    }
    return UNCLASSIFIED_NOTEBOOK_ID
}

/** 在目标目录内找一个可用文件名：同名则顺延「标题 2」「标题 3」…… */
async function findAvailableName(directory: vscode.Uri, fileName: string): Promise<string> {
    const base = fileName.replace(/\.md$/iu, '')
    for (let index = 1; index <= MAX_RESTORE_ATTEMPTS; index += 1) {
        const candidate = index === 1 ? fileName : `${base} ${String(index)}${NOTE_EXTENSION}`
        if (!(await isPathExisting(vscode.Uri.joinPath(directory, candidate)))) {
            return candidate
        }
    }
    throw new Error(`恢复失败：${fileName} 连续 ${String(MAX_RESTORE_ATTEMPTS)} 次重名`)
}
