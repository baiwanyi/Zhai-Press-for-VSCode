/**
 * 公众号文章回收站适配：把被清空文章位的正文与元信息快照还原回原图文。
 * 复用 db/newsRepository 的查询与 upsert、newsDocument 的正文写入、common/storagePath 的路径校验。
 * 关键约束：恢复前要求原图文仍存在且该文章位仍为空模板，避免覆盖删除后新写入的内容；
 * 正文文件缺失（旧文章只有库内镜像）时按快照重建，文件名冲突顺延且保留序号前缀；
 * 恢复后同步图文的文章数与更新时间，列表不必等额外刷新。
 */
import * as vscode from 'vscode'
import { logger } from '@modules/common/logger'
import { buildStorageUri, isPathExisting, toSafeSegments } from '@modules/common/storagePath'
import type { TrashMeta, TrashRestorer } from '@modules/common/trash/trashStore'
import {
    findWechatArticle,
    findWechatNews,
    restoreWechatArticle,
    syncWechatNewsArticleCount,
} from './db/newsRepository'
import { buildWechatArticleContent, buildWechatDocFileName, isWechatEmptyArticleSlot, writeWechatArticleDoc } from './newsDocument'
import type { WechatArticleRow } from './db/newsRepository'
import type Database from 'better-sqlite3'

/** 公众号文章的回收站内容类型：与契约中的 kind 同值 */
export const WECHAT_ARTICLE_TRASH_KIND = 'wechatArticle' as const

/** 同名冲突的最大顺延次数，超出即放弃该条恢复 */
const MAX_NAME_ATTEMPTS = 50

/** 文章快照：记录整行元信息、原图文目录与原文件名 */
interface WechatArticleTrashPayload {
    article: WechatArticleRow
    dirPath: string
    fileName: string
}

/** 可空字符串列：恢复时原样写回，缺失按 null 处理会丢来源信息 */
const NULLABLE_STRING_COLUMNS = ['author', 'digest', 'cover_path', 'cover_media_id', 'source_path', 'file_path'] as const

/** 数值列：统计与开关字段，缺一不可 */
const NUMBER_COLUMNS = ['word_count', 'is_original', 'allow_comment', 'read_num', 'like_num'] as const

/** 判断值是否为可空字符串 */
function isNullableString(value: unknown): value is string | null {
    return value === null || typeof value === 'string'
}

/** 解析文章快照：关键字段类型全部校验，任一不符即视为损坏记录 */
function readArticleRow(value: unknown): WechatArticleRow | null {
    if (typeof value !== 'object' || value === null) {
        return null
    }
    const record = value as Record<string, unknown>
    if (
        typeof record.id !== 'string' ||
        typeof record.news_id !== 'string' ||
        typeof record.title !== 'string' ||
        typeof record.body !== 'string' ||
        typeof record.body_hash !== 'string' ||
        typeof record.source_kind !== 'string' ||
        typeof record.sort_index !== 'number' ||
        !Number.isInteger(record.sort_index)
    ) {
        return null
    }
    if (!NULLABLE_STRING_COLUMNS.every((column) => isNullableString(record[column]))) {
        return null
    }
    if (!NUMBER_COLUMNS.every((column) => typeof record[column] === 'number')) {
        return null
    }
    return {
        id: record.id,
        news_id: record.news_id,
        sort_index: record.sort_index,
        title: record.title,
        author: record.author as string | null,
        digest: record.digest as string | null,
        body: record.body,
        body_hash: record.body_hash,
        word_count: record.word_count as number,
        cover_path: record.cover_path as string | null,
        cover_media_id: record.cover_media_id as string | null,
        source_kind: record.source_kind,
        source_path: record.source_path as string | null,
        file_path: record.file_path as string | null,
        is_original: record.is_original as number,
        allow_comment: record.allow_comment as number,
        read_num: record.read_num as number,
        like_num: record.like_num as number,
    }
}

/** 解析回收站快照：article 必填，dirPath 与 fileName 允许缺省 */
function readPayload(meta: TrashMeta): WechatArticleTrashPayload {
    const article = readArticleRow(meta.payload.article)
    if (article === null) {
        throw new Error(`回收站记录缺失或损坏：${meta.title}`)
    }
    const dirPath = meta.payload.dirPath
    const fileName = meta.payload.fileName
    return {
        article,
        dirPath: typeof dirPath === 'string' ? dirPath : '',
        fileName: typeof fileName === 'string' ? fileName : '',
    }
}

/** 创建公众号文章的恢复策略：正文搬回原图文目录并还原库内元信息 */
export function createWechatArticleTrashRestorer(
    db: Database.Database,
    onRestored: (newsId: string) => void,
): TrashRestorer {
    return async ({ meta, dataUri, itemUri, root }): Promise<string> => {
        const { article, dirPath, fileName } = readPayload(meta)
        const news = findWechatNews(db, article.news_id)
        if (news === null) {
            throw new Error('原图文已被删除，无法恢复该文章')
        }
        const newsDir = news.dir_path !== null && news.dir_path.length > 0 ? news.dir_path : dirPath
        if (newsDir.length === 0) {
            throw new Error('原图文目录缺失，无法恢复该文章')
        }
        const current = findWechatArticle(db, article.id)
        if (
            current !== null &&
            !isWechatEmptyArticleSlot(current.title, current.body, current.sort_index, current.cover_path !== null)
        ) {
            throw new Error(`该文章位已被《${current.title}》占用，请先清空该位再恢复`)
        }
        const newsDirUri = buildStorageUri(root, toSafeSegments(newsDir, '图文目录'))
        await vscode.workspace.fs.createDirectory(newsDirUri)
        const preferredName =
            fileName.length > 0 ? fileName : buildWechatDocFileName(article.sort_index, article.title)
        const targetName = await findAvailableName(newsDirUri, preferredName)
        const targetPath = `${newsDir}/${targetName}`
        const source = await findSourceFile(dataUri, itemUri, fileName)
        if (source === null) {
            await writeWechatArticleDoc(root, targetPath, buildWechatArticleContent(article.title, article.body))
        } else {
            await vscode.workspace.fs.rename(source, vscode.Uri.joinPath(newsDirUri, targetName), {
                overwrite: false,
            })
        }
        restoreWechatArticle(db, { ...article, file_path: targetPath })
        syncWechatNewsArticleCount(db, article.news_id, new Date().toISOString())
        onRestored(article.news_id)
        logger.info(`公众号文章已从回收站恢复：${targetPath}`)
        return targetPath
    }
}

/** 定位正文：新布局在 data/ 下，旧记录直接放在条目根目录；没有文件时返回 null 由调用方重建 */
async function findSourceFile(
    dataUri: vscode.Uri,
    itemUri: vscode.Uri,
    fileName: string,
): Promise<vscode.Uri | null> {
    if (fileName.length === 0) {
        return null
    }
    const candidates = [vscode.Uri.joinPath(dataUri, fileName), vscode.Uri.joinPath(itemUri, fileName)]
    for (const candidate of candidates) {
        if (await isPathExisting(candidate)) {
            return candidate
        }
    }
    return null
}

/** 目标文件名：已存在时顺延「标题 2.md」，序号前缀保持不变 */
async function findAvailableName(directory: vscode.Uri, fileName: string): Promise<string> {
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
