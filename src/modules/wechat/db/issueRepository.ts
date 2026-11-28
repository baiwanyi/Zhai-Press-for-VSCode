/**
 * 本地图文与文章的仓储：wechat_issues / wechat_articles 的全部读写。
 * 复用约定：SQL 全部走 better-sqlite3 预编译语句，批量写入与删除包在事务里；
 * 行列命名由本文件统一映射，调用方不接触 snake_case，也不自行拼装排序号。
 * 关键约束：删除图文必须同事务删掉其文章，避免留下无主正文；删除文章后重排 sort_index，
 * 保证界面上的序号连续（素材库侧 articles 数组顺序即排列顺序，空号会让用户误判）；
 * article_count 是列表展示用的冗余列，任何增删文章的操作都须同步刷新；
 * dir_path / file_path 由服务层在落盘成功后传入，本文件只管写列，不拼装路径。
 */
import type Database from 'better-sqlite3'

/** 图文行：字段名与 DDL 一致，仅在仓储内部使用 */
export interface WechatIssueRow {
    id: string
    account_id: string
    title: string
    cover_url: string | null
    cover_media_id: string | null
    article_count: number
    status: string
    media_id: string | null
    publish_id: string | null
    msg_data_id: string | null
    article_id: string | null
    article_url: string | null
    error_code: number | null
    error_hint: string | null
    scheduled_at: string | null
    published_at: string | null
    updated_at: string
    /** 批次落盘目录（存储根相对路径），旧批次可能为空 */
    dir_path: string | null
}

/** 文章行：body 为 Markdown 源文，body_hash 用于幂等与「源文件已变更」判定 */
export interface WechatArticleRow {
    id: string
    issue_id: string
    sort_index: number
    title: string
    author: string | null
    digest: string | null
    body: string
    body_hash: string
    word_count: number
    cover_path: string | null
    cover_media_id: string | null
    source_kind: string
    source_path: string | null
    /** 批次内正文文件（存储根相对路径），发布只读它 */
    file_path: string | null
    is_original: number
    /** 1 表示允许读者留言，写入草稿的 need_open_comment */
    allow_comment: number
    read_num: number
    like_num: number
}

/** 新建批次的落库字段 */
export interface WechatIssueRecord {
    id: string
    accountId: string
    title: string
    status: string
    createdAt: string
    /** 批次目录：服务层建好目录后传入 */
    dirPath: string
}

/** 新建文章的落库字段 */
export interface WechatArticleRecord {
    id: string
    issueId: string
    title: string
    author: string | null
    digest: string | null
    body: string
    bodyHash: string
    wordCount: number
    coverPath: string | null
    /** 0 关闭、1 开启：平台字段为 need_open_comment */
    allowComment: number
    sourceKind: string
    sourcePath: string | null
    /** 批次内正文文件：服务层落盘成功后传入 */
    filePath: string
}

/** 文章可编辑字段：标题、作者、摘要、正文与封面 */
export interface WechatArticlePatch {
    id: string
    title: string
    author: string | null
    digest: string | null
    body: string
    bodyHash: string
    wordCount: number
    coverPath: string | null
    allowComment: number
    /** 正文文件：旧文章首次保存时补建，此后保持不变 */
    filePath: string
}

/** 列出某账号的全部批次，按最近更新倒序 */
export function listWechatIssues(db: Database.Database, accountId: string): WechatIssueRow[] {
    return db
        .prepare('SELECT * FROM wechat_issues WHERE account_id = ? ORDER BY updated_at DESC, id ASC')
        .all(accountId) as WechatIssueRow[]
}

/** 按 id 查批次 */
export function findWechatIssue(db: Database.Database, id: string): WechatIssueRow | null {
    const row = db.prepare('SELECT * FROM wechat_issues WHERE id = ?').get(id)
    return row === undefined ? null : (row as WechatIssueRow)
}

/** 插入批次：article_count 与 status 由调用方给出，写入即视为草稿 */
export function insertWechatIssue(db: Database.Database, record: WechatIssueRecord): void {
    db.prepare(
        `INSERT INTO wechat_issues (id, account_id, title, article_count, status, updated_at, dir_path)
         VALUES (@id, @accountId, @title, 0, @status, @createdAt, @dirPath)`,
    ).run(record)
}

/** 回写批次目录：旧批次首次写入正文时补建目录，此后固定不变 */
export function updateWechatIssueDirPath(db: Database.Database, id: string, dirPath: string): void {
    db.prepare('UPDATE wechat_issues SET dir_path = @dirPath WHERE id = @id').run({ id, dirPath })
}

/** 更新批次标题 */
export function updateWechatIssueTitle(db: Database.Database, id: string, title: string, updatedAt: string): void {
    db.prepare('UPDATE wechat_issues SET title = @title, updated_at = @updatedAt WHERE id = @id').run({
        id,
        title,
        updatedAt,
    })
}

/** 刷新批次的文章数与更新时间：增删文章后调用 */
export function syncWechatIssueArticleCount(db: Database.Database, id: string, updatedAt: string): number {
    const count = readWechatArticleCount(db, id)
    db.prepare('UPDATE wechat_issues SET article_count = @count, updated_at = @updatedAt WHERE id = @id').run({
        id,
        count,
        updatedAt,
    })
    return count
}

/** 素材库提交结果回写：成功清空错误、写入 media_id 并推进状态；失败只记错误，状态不动 */
export interface WechatIssueDraftPatch {
    id: string
    mediaId: string | null
    status: string
    errorCode: number | null
    errorHint: string | null
    updatedAt: string
}

/** 回写草稿提交结果 */
export function updateWechatIssueDraft(db: Database.Database, patch: WechatIssueDraftPatch): void {
    db.prepare(
        `UPDATE wechat_issues
            SET media_id = @mediaId, status = @status, error_code = @errorCode,
                error_hint = @errorHint, updated_at = @updatedAt
          WHERE id = @id`,
    ).run(patch)
}

/**
 * 群发结果回写：publish_id、群发消息标识、图文 id、永久链接与失败原因一并落库。
 * 关键约束：状态机只描述本地草稿与素材库，群发不改 status——不传即保持原值。
 */
export interface WechatIssuePublishPatch {
    id: string
    /** 缺省表示不改状态：群发结果不再影响本地图文状态 */
    status?: string
    publishId: string | null
    /** 群发消息标识：留言接口按它 + 文章序号定位，缺失时留言分区不可用 */
    msgDataId: string | null
    /** 发布后图文 id：article_id 类型菜单据此下发，旧批次可能为空 */
    articleId: string | null
    articleUrl: string | null
    publishedAt: string | null
    errorCode: number | null
    errorHint: string | null
    updatedAt: string
}

/** 回写群发结果：status 缺省时保持原值（群发不再改变本地图文状态） */
export function updateWechatIssuePublish(db: Database.Database, patch: WechatIssuePublishPatch): void {
    db.prepare(
        `UPDATE wechat_issues
            SET status = COALESCE(@status, status), publish_id = @publishId, msg_data_id = @msgDataId,
                article_id = @articleId, article_url = @articleUrl, published_at = @publishedAt,
                error_code = @errorCode, error_hint = @errorHint, updated_at = @updatedAt
          WHERE id = @id`,
    ).run({ ...patch, status: patch.status ?? null })
}

/**
 * 读取某账号已群发的时间列表：群发额度按自然日 / 自然月统计，
 * 以 published_at 为准，未群发与被删除的记录不占额度。
 */
export function listWechatPublishedTimes(db: Database.Database, accountId: string): string[] {
    const rows = db
        .prepare(
            `SELECT published_at FROM wechat_issues
              WHERE account_id = ? AND published_at IS NOT NULL
              ORDER BY published_at DESC`,
        )
        .all(accountId) as { published_at: string }[]
    return rows.map((row) => row.published_at)
}

/**
 * 把源批次的全部文章并入目标批次：顺序号整体接在 startIndex 之后。
 * 关键约束：只改 issue_id 与 sort_index，不碰正文；源批次由调用方在同一事务里删除，
 * 否则中途失败会留下一批「文章已搬走但批次还在」的空壳。
 */
export function moveWechatArticlesToIssue(
    db: Database.Database,
    fromIssueId: string,
    toIssueId: string,
    startIndex: number,
): void {
    db.prepare(
        `UPDATE wechat_articles
            SET issue_id = @toIssueId, sort_index = @startIndex + (sort_index - 1)
          WHERE issue_id = @fromIssueId`,
    ).run({ toIssueId, startIndex, fromIssueId })
}

/** 删除批次及其文章：同事务执行，避免留下无主正文 */
export function deleteWechatIssue(db: Database.Database, id: string): void {
    db.transaction(() => {
        db.prepare('DELETE FROM wechat_articles WHERE issue_id = ?').run(id)
        db.prepare('DELETE FROM wechat_issues WHERE id = ?').run(id)
    })()
}

/** 列出某批次的文章，按顺序号升序 */
export function listWechatArticles(db: Database.Database, issueId: string): WechatArticleRow[] {
    return db
        .prepare('SELECT * FROM wechat_articles WHERE issue_id = ? ORDER BY sort_index ASC')
        .all(issueId) as WechatArticleRow[]
}

/** 一次取出多个批次的文章：列表页据此渲染每个批次的前若干条，避免逐批次查询 */
export function listWechatArticlesByIssues(db: Database.Database, issueIds: string[]): WechatArticleRow[] {
    if (issueIds.length === 0) {
        return []
    }
    const placeholders = issueIds.map(() => '?').join(', ')
    return db
        .prepare(
            `SELECT id, issue_id, sort_index, title, author, digest, source_kind, source_path, file_path,
                    word_count, cover_path, allow_comment
               FROM wechat_articles
              WHERE issue_id IN (${placeholders})
              ORDER BY issue_id ASC, sort_index ASC`,
        )
        .all(...issueIds) as WechatArticleRow[]
}

/** 按 id 查文章（含正文） */
export function findWechatArticle(db: Database.Database, id: string): WechatArticleRow | null {
    const row = db.prepare('SELECT * FROM wechat_articles WHERE id = ?').get(id)
    return row === undefined ? null : (row as WechatArticleRow)
}

/** 插入文章：顺序号取当前最大序号 + 1 */
export function insertWechatArticle(db: Database.Database, record: WechatArticleRecord): number {
    const nextIndex = readWechatArticleCount(db, record.issueId) + 1
    db.prepare(
        `INSERT INTO wechat_articles
            (id, issue_id, sort_index, title, author, digest, body, body_hash, word_count,
             cover_path, allow_comment, source_kind, source_path, file_path)
         VALUES
            (@id, @issueId, @nextIndex, @title, @author, @digest, @body, @bodyHash, @wordCount,
             @coverPath, @allowComment, @sourceKind, @sourcePath, @filePath)`,
    ).run({ ...record, nextIndex })
    return nextIndex
}

/** 更新文章可编辑字段：顺序号与来源不变 */
export function updateWechatArticle(db: Database.Database, patch: WechatArticlePatch): void {
    db.prepare(
        `UPDATE wechat_articles
            SET title = @title, author = @author, digest = @digest,
                body = @body, body_hash = @bodyHash, word_count = @wordCount,
                cover_path = @coverPath, allow_comment = @allowComment, file_path = @filePath
          WHERE id = @id`,
    ).run(patch)
}

/** 回写正文文件路径：合并批次搬动文件后逐篇更新，不动其它字段 */
export function updateWechatArticleFilePath(db: Database.Database, id: string, filePath: string): void {
    db.prepare('UPDATE wechat_articles SET file_path = @filePath WHERE id = @id').run({ id, filePath })
}

/**
 * 回写评论开关：按批次与 1 基文章序号定位，只动 allow_comment。
 * 平台没有查询评论开关状态的接口，本地字段是界面显示的唯一来源，open/close 成功后必须同步。
 */
export function updateWechatArticleAllowComment(
    db: Database.Database,
    issueId: string,
    sortIndex: number,
    enabled: boolean,
): void {
    db.prepare(
        'UPDATE wechat_articles SET allow_comment = @allowComment WHERE issue_id = @issueId AND sort_index = @sortIndex',
    ).run({ issueId, sortIndex, allowComment: enabled ? 1 : 0 })
}

/**
 * 交换两篇的序号：顺序号即推送顺序，同事务内互换避免中途失败留下重复序号。
 * 关键约束：调用方保证两条属于同一批次；任一条不存在时静默返回，由服务层先行校验。
 */
export function swapWechatArticleSortIndex(db: Database.Database, firstId: string, secondId: string): void {
    db.transaction(() => {
        const read = db.prepare('SELECT id, sort_index FROM wechat_articles WHERE id = ?')
        const first = read.get(firstId) as { id: string; sort_index: number } | undefined
        const second = read.get(secondId) as { id: string; sort_index: number } | undefined
        if (first === undefined || second === undefined) {
            return
        }
        const update = db.prepare('UPDATE wechat_articles SET sort_index = ? WHERE id = ?')
        update.run(second.sort_index, first.id)
        update.run(first.sort_index, second.id)
    })()
}

/** 回写文章标题：文件名跟随正文一级标题后，库内标题同步跟上列表展示 */
export function updateWechatArticleTitle(db: Database.Database, id: string, title: string): void {
    db.prepare('UPDATE wechat_articles SET title = @title WHERE id = @id').run({ id, title })
}

/** 回写封面路径：裁剪后的封面落在批次 images/ 下，只改这一列，不动正文与其它元信息 */
export function updateWechatArticleCover(db: Database.Database, id: string, coverPath: string | null): void {
    db.prepare('UPDATE wechat_articles SET cover_path = @coverPath WHERE id = @id').run({ id, coverPath })
}

/** 按正文文件路径回查文章：保存事件只有路径，重命名与标题同步据此定位记录 */
export function findWechatArticleByFilePath(db: Database.Database, filePath: string): WechatArticleRow | null {
    const row = db.prepare('SELECT * FROM wechat_articles WHERE file_path = ?').get(filePath)
    return row === undefined ? null : (row as WechatArticleRow)
}

/** 删除文章并重排剩余序号，保证界面与推送顺序连续 */
export function deleteWechatArticle(db: Database.Database, id: string): void {
    db.transaction(() => {
        const row = db.prepare('SELECT issue_id FROM wechat_articles WHERE id = ?').get(id) as
            { issue_id: string } | undefined
        if (row === undefined) {
            return
        }
        db.prepare('DELETE FROM wechat_articles WHERE id = ?').run(id)
        const remaining = db
            .prepare('SELECT id FROM wechat_articles WHERE issue_id = ? ORDER BY sort_index ASC')
            .all(row.issue_id) as { id: string }[]
        const restate = db.prepare('UPDATE wechat_articles SET sort_index = ? WHERE id = ?')
        remaining.forEach((item, index) => {
            restate.run(index + 1, item.id)
        })
    })()
}

/** 统计批次内文章数 */
export function readWechatArticleCount(db: Database.Database, issueId: string): number {
    const row = db.prepare('SELECT COUNT(*) AS count FROM wechat_articles WHERE issue_id = ?').get(issueId) as
        { count: number } | undefined
    return row?.count ?? 0
}
