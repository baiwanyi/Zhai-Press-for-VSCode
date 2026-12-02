/**
 * 图文文章重命名：保存时让文件名与库内标题跟随正文的一级标题，与笔记维持同一条「文件名 = 标题」规则。
 * 复用约定：标题与正文拆解走 ./newsDocument（与发布同源），文件名合法化与同名顺延沿用笔记口径，
 * 记录定位走 db/newsRepository 的 file_path 反查，路径构造走 common/storagePath。
 * 关键约束：只处理 wechat/{YYYYMMDD-HHmm-NN}/ 下的 Markdown，其它文件原样放过；
 * 标题为空或文件名已一致（忽略大小写）即跳过；改名保留文章位序号，绝不覆盖既有文件；
 * 同一文件的连续保存事件按路径去重，重命名后若正在编辑该文档，把编辑器切到新文件；
 * 标题或文件名任一处变化都要通知装配层广播：仪表盘的文章标题只有重拉列表后才跟上。
 */
import * as path from 'node:path'
import { resolveStorageRoot } from '@modules/common/config'
import { logger } from '@modules/common/logger'
import { isWechatNewsDocPath } from '@shared/types/wechat'
import {
    findWechatArticleByFilePath,
    updateWechatArticleFilePath,
    updateWechatArticleTitle,
} from './db/newsRepository'
import {
    buildWechatDocFileName,
    focusWechatArticleIfActive,
    parseWechatArticleContent,
    readWechatDocSlot,
    renameWechatArticleDoc,
} from './newsDocument'
import type Database from 'better-sqlite3'
import type * as vscode from 'vscode'

/** 判定是否图文文章：只认 wechat/{appid}/post/ 下的 Markdown，与活跃文档判定同源 */
export function isWechatNewsArticlePath(relativePath: string): boolean {
    return isWechatNewsDocPath(relativePath)
}

/** 取存储根口径的相对路径：不在存储根内返回 null */
function toStorageRelative(filePath: string): string | null {
    const root = resolveStorageRoot()
    const relativePath = path.relative(root.fsPath, filePath).split(path.sep).join('/')
    return relativePath.startsWith('..') || path.isAbsolute(relativePath) ? null : relativePath
}

export class WechatNewsRenameService {
    /** 处理中的文件：保存事件可能连续到达，重命名过程中再次触发一律丢弃 */
    private readonly pending = new Set<string>()

    public constructor(
        private readonly db: Database.Database,
        /** 变更通知出口：携带图文 id，由装配层转成面板可消费的广播 */
        private readonly onChanged?: (newsId: string) => void,
    ) {}

    /** 保存钩子：标题变了就同步库与文件名，失败只记日志，不打断保存 */
    public async handleSave(document: vscode.TextDocument): Promise<void> {
        if (document.isUntitled || document.uri.scheme !== 'file') {
            return
        }
        const relativePath = toStorageRelative(document.uri.fsPath)
        if (relativePath === null || !isWechatNewsArticlePath(relativePath)) {
            return
        }
        if (this.pending.has(relativePath)) {
            return
        }
        const article = findWechatArticleByFilePath(this.db, relativePath)
        if (article === null) {
            return
        }
        const title = parseWechatArticleContent(document.getText()).title
        if (title.length === 0) {
            return
        }

        this.pending.add(relativePath)
        try {
            const isTitleChanged = title !== article.title
            if (isTitleChanged) {
                updateWechatArticleTitle(this.db, article.id, title)
            }
            const nextPath = await this.resolveRenamedPath(relativePath, title)
            if (nextPath !== null) {
                updateWechatArticleFilePath(this.db, article.id, nextPath)
                logger.info(`公众号文章已按标题重命名：${relativePath} → ${nextPath}`)
                await focusWechatArticleIfActive(resolveStorageRoot(), relativePath, nextPath)
            }
            // 只改正文不需要重拉列表；标题或文件名变了才通知，避免每次保存都打一次列表请求
            if (isTitleChanged || nextPath !== null) {
                this.onChanged?.(article.news_id)
            }
        } catch (cause) {
            logger.warn(
                `公众号文章重命名失败：${relativePath}（${cause instanceof Error ? cause.message : String(cause)}）`,
            )
        } finally {
            this.pending.delete(relativePath)
        }
    }

    /** 算出目标路径并改名：文件名已一致时返回 null，调用方无需更新库 */
    private async resolveRenamedPath(relativePath: string, title: string): Promise<string | null> {
        const separator = relativePath.lastIndexOf('/')
        if (separator <= 0) {
            return null
        }
        const root = resolveStorageRoot()
        const dirPath = relativePath.slice(0, separator)
        const currentName = relativePath.slice(separator + 1)
        // 序号是显示顺序的唯一真相源：改名只替换标题部分，解析不出序号的文件不参与改名
        const slot = readWechatDocSlot(currentName)
        if (slot === null) {
            return null
        }
        const fileName = buildWechatDocFileName(slot, title)
        if (fileName.toLowerCase() === currentName.toLowerCase()) {
            return null
        }
        const nextPath = `${dirPath}/${fileName}`
        await renameWechatArticleDoc(root, relativePath, nextPath)
        return nextPath
    }
}
