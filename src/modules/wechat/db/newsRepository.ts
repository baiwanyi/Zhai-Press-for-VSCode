/**
 * 本地图文与文章的仓储：wechat_news / wechat_articles 的全部读写。
 * 复用约定：SQL 全部走 better-sqlite3 预编译语句，批量写入与删除包在事务里；
 * 行列命名由本文件统一映射，调用方不接触 snake_case，也不自行拼装排序号。
 * 关键约束：删除图文必须同事务删掉其文章，避免留下无主正文；删除文章后重排 sort_index，
 * 保证界面上的序号连续（素材库侧 articles 数组顺序即排列顺序，空号会让用户误判）；
 * article_count 是列表展示用的冗余列，任何增删文章的操作都须同步刷新；
 * dir_path / file_path 由服务层在落盘成功后传入，本文件只管写列，不拼装路径。
 */
import type Database from 'better-sqlite3'

/** 图文行：字段名与 DDL 一致，仅在仓储内部使用 */
export interface WechatNewsRow {
    id: string
    account_id: string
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
    /** 图文落盘目录（存储根相对路径），旧图文可能为空 */
    dir_path: string | null
}

/** 文章行：body 为 Markdown 源文，body_hash 用于幂等与「源文件已变更」判定 */
export interface WechatArticleRow {
    id: string
    news_id: string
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
    /** 图文内正文文件（存储根相对路径），发布只读它 */
    file_path: string | null
    is_original: number
    /** 1 表示允许读者留言，写入草稿的 need_open_comment */
    allow_comment: number
    read_num: number
    like_num: number
}

/** 新建图文的落库字段 */
export interface WechatNewsRecord {
    id: string
    accountId: string
    status: string
    createdAt: string
    /** 图文目录：服务层建好目录后传入 */
    dirPath: string
}

/** 新建文章的落库字段 */
export interface WechatArticleRecord {
    id: string
    newsId: string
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
    /** 图文内正文文件：服务层落盘成功后传入 */
    filePath: string
    /** 文章位序号：显式指定用于新建首个位；省略时取当前最大序号 + 1 */
    sortIndex?: number
}

/** 文章位重置：把一篇文章位恢复为未命名模板，保留序号与记录身份 */
export interface WechatArticleSlotReset {
    id: string
    title: string
    bodyHash: string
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

/** 列出图文：accountId 为 null 时返回全部账号的图文，按最近更新倒序 */
export function listWechatNews(db: Database.Database, accountId: string | null): WechatNewsRow[] {
    if (accountId === null) {
        return db
            .prepare('SELECT * FROM wechat_news ORDER BY updated_at DESC, id ASC')
            .all() as WechatNewsRow[]
    }
    return db
        .prepare('SELECT * FROM wechat_news WHERE account_id = ? ORDER BY updated_at DESC, id ASC')
        .all(accountId) as WechatNewsRow[]
}

/** 旧图文目录形态：wechat/{appid}/post/{批次}/，新实现只生成 wechat/YYYYMMDD-HHmm-NN/ */
const LEGACY_POST_DIR_PATTERN = /^wechat\/[^/]+\/post\/[^/]+$/

/**
 * 一次性清理旧格式图文：删除记录与文章，返回被删目录交给服务层清理磁盘。
 * 关键约束：同事务删除文章与图文，避免留下无主正文；语句幂等，清理后再次执行返回空数组。
 */
export function purgeLegacyNews(db: Database.Database): string[] {
    const rows = db.prepare('SELECT id, dir_path FROM wechat_news').all() as {
        id: string
        dir_path: string | null
    }[]
    const legacy = rows.filter(
        (row): row is { id: string; dir_path: string } =>
            row.dir_path !== null && LEGACY_POST_DIR_PATTERN.test(row.dir_path),
    )
    if (legacy.length === 0) {
        return []
    }
    const ids = legacy.map((row) => row.id)
    const placeholders = ids.map(() => '?').join(', ')
    db.transaction(() => {
        db.prepare(`DELETE FROM wechat_articles WHERE news_id IN (${placeholders})`).run(...ids)
        db.prepare(`DELETE FROM wechat_news WHERE id IN (${placeholders})`).run(...ids)
    })()
    return legacy.map((row) => row.dir_path)
}

/**
 * 找出共用同一目录的图文组：保留每组首篇（按 id 排序），其余返回待迁移。
 * 关键约束：只处理非空且相同 dir_path 的图文，null 目录由首次写入时自行补建，不参与迁移。
 */
export function listSharedNewsDirectories(db: Database.Database): { keeper: WechatNewsRow; movers: WechatNewsRow[] }[] {
    const rows = db.prepare('SELECT * FROM wechat_news WHERE dir_path IS NOT NULL ORDER BY id ASC').all() as WechatNewsRow[]
    const groups = new Map<string, WechatNewsRow[]>()
    for (const row of rows) {
        const dirPath = row.dir_path
        if (dirPath === null || dirPath.length === 0) {
            continue
        }
        const group = groups.get(dirPath) ?? []
        group.push(row)
        groups.set(dirPath, group)
    }
    const result: { keeper: WechatNewsRow; movers: WechatNewsRow[] }[] = []
    for (const group of groups.values()) {
        const [keeper, ...movers] = group
        if (keeper !== undefined && movers.length > 0) {
            result.push({ keeper, movers })
        }
    }
    return result
}

/** 按 id 查图文 */
export function findWechatNews(db: Database.Database, id: string): WechatNewsRow | null {
    const row = db.prepare('SELECT * FROM wechat_news WHERE id = ?').get(id)
    return row === undefined ? null : (row as WechatNewsRow)
}

/** 插入图文：article_count 与 status 由调用方给出，写入即视为草稿 */
export function insertWechatNews(db: Database.Database, record: WechatNewsRecord): void {
    db.prepare(
        `INSERT INTO wechat_news (id, account_id, article_count, status, updated_at, dir_path)
         VALUES (@id, @accountId, 0, @status, @createdAt, @dirPath)`,
    ).run(record)
}

/** 回写图文目录：旧图文首次写入正文时补建目录，此后固定不变 */
export function updateWechatNewsDirPath(db: Database.Database, id: string, dirPath: string): void {
    db.prepare('UPDATE wechat_news SET dir_path = @dirPath WHERE id = @id').run({ id, dirPath })
}

/** 刷新图文的文章数与更新时间：增删文章后调用 */
export function syncWechatNewsArticleCount(db: Database.Database, id: string, updatedAt: string): number {
    const count = readWechatArticleCount(db, id)
    db.prepare('UPDATE wechat_news SET article_count = @count, updated_at = @updatedAt WHERE id = @id').run({
        id,
        count,
        updatedAt,
    })
    return count
}

/** 素材库提交结果回写：成功清空错误、写入 media_id 并推进状态；失败只记错误，状态不动 */
export interface WechatNewsDraftPatch {
    id: string
    mediaId: string | null
    status: string
    errorCode: number | null
    errorHint: string | null
    updatedAt: string
}

/** 回写草稿提交结果 */
export function updateWechatNewsDraft(db: Database.Database, patch: WechatNewsDraftPatch): void {
    db.prepare(
        `UPDATE wechat_news
            SET media_id = @mediaId, status = @status, error_code = @errorCode,
                error_hint = @errorHint, updated_at = @updatedAt
          WHERE id = @id`,
    ).run(patch)
}

/**
 * 群发结果回写：publish_id、群发消息标识、图文 id、永久链接与失败原因一并落库。
 * 关键约束：状态机只描述本地草稿与素材库，群发不改 status——不传即保持原值。
 */
export interface WechatNewsPublishPatch {
    id: string
    /** 缺省表示不改状态：群发结果不再影响本地图文状态 */
    status?: string
    publishId: string | null
    /** 群发消息标识：留言接口按它 + 文章序号定位，缺失时留言分区不可用 */
    msgDataId: string | null
    /** 发布后图文 id：article_id 类型菜单据此下发，旧图文可能为空 */
    articleId: string | null
    articleUrl: string | null
    publishedAt: string | null
    errorCode: number | null
    errorHint: string | null
    updatedAt: string
}

/** 回写群发结果：status 缺省时保持原值（群发不再改变本地图文状态） */
export function updateWechatNewsPublish(db: Database.Database, patch: WechatNewsPublishPatch): void {
    db.prepare(
        `UPDATE wechat_news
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
            `SELECT published_at FROM wechat_news
              WHERE account_id = ? AND published_at IS NOT NULL
              ORDER BY published_at DESC`,
        )
        .all(accountId) as { published_at: string }[]
    return rows.map((row) => row.published_at)
}

/**
 * 把源图文的全部文章并入目标图文：顺序号整体接在 startIndex 之后。
 * 关键约束：只改 news_id 与 sort_index，不碰正文；源图文由调用方在同一事务里删除，
 * 否则中途失败会留下一批「文章已搬走但图文还在」的空壳。
 */
export function moveWechatArticlesToNews(
    db: Database.Database,
    fromIssueId: string,
    toIssueId: string,
    startIndex: number,
): void {
    db.prepare(
        `UPDATE wechat_articles
            SET news_id = @toIssueId, sort_index = @startIndex + (sort_index - 1)
          WHERE news_id = @fromIssueId`,
    ).run({ toIssueId, startIndex, fromIssueId })
}

/** 删除图文及其文章：同事务执行，避免留下无主正文 */
export function deleteWechatNews(db: Database.Database, id: string): void {
    db.transaction(() => {
        db.prepare('DELETE FROM wechat_articles WHERE news_id = ?').run(id)
        db.prepare('DELETE FROM wechat_news WHERE id = ?').run(id)
    })()
}

/** 列出某图文的文章，按顺序号升序 */
export function listWechatArticles(db: Database.Database, newsId: string): WechatArticleRow[] {
    return db
        .prepare('SELECT * FROM wechat_articles WHERE news_id = ? ORDER BY sort_index ASC')
        .all(newsId) as WechatArticleRow[]
}

/** 一次取出多个图文的文章：列表页据此渲染每个图文的前若干条，避免逐图文查询 */
export function listWechatArticlesByNews(db: Database.Database, newsIds: string[]): WechatArticleRow[] {
    if (newsIds.length === 0) {
        return []
    }
    const placeholders = newsIds.map(() => '?').join(', ')
    return db
        .prepare(
            `SELECT id, news_id, sort_index, title, author, digest, source_kind, source_path, file_path,
                    word_count, cover_path, allow_comment
               FROM wechat_articles
              WHERE news_id IN (${placeholders})
              ORDER BY news_id ASC, sort_index ASC`,
        )
        .all(...newsIds) as WechatArticleRow[]
}

/** 按 id 查文章（含正文） */
export function findWechatArticle(db: Database.Database, id: string): WechatArticleRow | null {
    const row = db.prepare('SELECT * FROM wechat_articles WHERE id = ?').get(id)
    return row === undefined ? null : (row as WechatArticleRow)
}

/** 插入文章：顺序号优先用记录里显式给出的文章位，否则取当前条数 + 1 */
export function insertWechatArticle(db: Database.Database, record: WechatArticleRecord): number {
    const nextIndex = record.sortIndex ?? readWechatArticleCount(db, record.newsId) + 1
    db.prepare(
        `INSERT INTO wechat_articles
            (id, news_id, sort_index, title, author, digest, body, body_hash, word_count,
             cover_path, allow_comment, source_kind, source_path, file_path)
         VALUES
            (@id, @newsId, @nextIndex, @title, @author, @digest, @body, @bodyHash, @wordCount,
             @coverPath, @allowComment, @sourceKind, @sourcePath, @filePath)`,
    ).run({
        id: record.id,
        newsId: record.newsId,
        title: record.title,
        author: record.author,
        digest: record.digest,
        body: record.body,
        bodyHash: record.bodyHash,
        wordCount: record.wordCount,
        coverPath: record.coverPath,
        allowComment: record.allowComment,
        sourceKind: record.sourceKind,
        sourcePath: record.sourcePath,
        filePath: record.filePath,
        nextIndex,
    })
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

/**
 * 重置文章位：清空正文与元信息、恢复未命名标题，保留记录与序号。
 * 关键约束："删除文章"只清空内容，不删除记录、不重排序号，以便后续添加时复用该位。
 */
export function resetWechatArticleSlot(db: Database.Database, patch: WechatArticleSlotReset): void {
    db.prepare(
        `UPDATE wechat_articles
            SET title = @title, author = NULL, digest = NULL,
                body = '', body_hash = @bodyHash, word_count = 0,
                cover_path = NULL, allow_comment = 0, source_kind = 'manual', source_path = NULL,
                file_path = @filePath
          WHERE id = @id`,
    ).run(patch)
}

/** 回写正文文件路径：合并图文搬动文件后逐篇更新，不动其它字段 */
export function updateWechatArticleFilePath(db: Database.Database, id: string, filePath: string): void {
    db.prepare('UPDATE wechat_articles SET file_path = @filePath WHERE id = @id').run({ id, filePath })
}

/**
 * 还原一篇文章的全部业务列：回收站恢复专用，按 id 就地覆盖或补插。
 * 关键约束：删除文章只清空该位内容、记录与序号仍在，恢复必须把标题、正文、来源、封面与统计一并写回；
 * 记录可能因图文被彻底删除而不复存在，此时按快照补插，序号沿用原值，不重排推送顺序。
 */
export function restoreWechatArticle(db: Database.Database, row: WechatArticleRow): void {
    db.prepare(
        `INSERT INTO wechat_articles
            (id, news_id, sort_index, title, author, digest, body, body_hash, word_count,
             cover_path, cover_media_id, source_kind, source_path, file_path,
             is_original, allow_comment, read_num, like_num)
         VALUES
            (@id, @newsId, @sortIndex, @title, @author, @digest, @body, @bodyHash, @wordCount,
             @coverPath, @coverMediaId, @sourceKind, @sourcePath, @filePath,
             @isOriginal, @allowComment, @readNum, @likeNum)
         ON CONFLICT(id) DO UPDATE SET
            news_id = excluded.news_id,
            sort_index = excluded.sort_index,
            title = excluded.title,
            author = excluded.author,
            digest = excluded.digest,
            body = excluded.body,
            body_hash = excluded.body_hash,
            word_count = excluded.word_count,
            cover_path = excluded.cover_path,
            cover_media_id = excluded.cover_media_id,
            source_kind = excluded.source_kind,
            source_path = excluded.source_path,
            file_path = excluded.file_path,
            is_original = excluded.is_original,
            allow_comment = excluded.allow_comment,
            read_num = excluded.read_num,
            like_num = excluded.like_num`,
    ).run({
        id: row.id,
        newsId: row.news_id,
        sortIndex: row.sort_index,
        title: row.title,
        author: row.author,
        digest: row.digest,
        body: row.body,
        bodyHash: row.body_hash,
        wordCount: row.word_count,
        coverPath: row.cover_path,
        coverMediaId: row.cover_media_id,
        sourceKind: row.source_kind,
        sourcePath: row.source_path,
        filePath: row.file_path,
        isOriginal: row.is_original,
        allowComment: row.allow_comment,
        readNum: row.read_num,
        likeNum: row.like_num,
    })
}

/**
 * 回写评论开关：按图文与 1 基文章序号定位，只动 allow_comment。
 * 平台没有查询评论开关状态的接口，本地字段是界面显示的唯一来源，open/close 成功后必须同步。
 */
export function updateWechatArticleAllowComment(
    db: Database.Database,
    newsId: string,
    sortIndex: number,
    enabled: boolean,
): void {
    db.prepare(
        'UPDATE wechat_articles SET allow_comment = @allowComment WHERE news_id = @newsId AND sort_index = @sortIndex',
    ).run({ newsId, sortIndex, allowComment: enabled ? 1 : 0 })
}

/**
 * 交换两篇的序号：顺序号即推送顺序，同事务内互换避免中途失败留下重复序号。
 * 关键约束：调用方保证两条属于同一图文；任一条不存在时静默返回，由服务层先行校验。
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

/** 回写封面路径：裁剪后的封面落在图文 images/ 下，只改这一列，不动正文与其它元信息 */
export function updateWechatArticleCover(db: Database.Database, id: string, coverPath: string | null): void {
    db.prepare('UPDATE wechat_articles SET cover_path = @coverPath WHERE id = @id').run({ id, coverPath })
}

/** 按正文文件路径回查文章：保存事件只有路径，重命名与标题同步据此定位记录 */
export function findWechatArticleByFilePath(db: Database.Database, filePath: string): WechatArticleRow | null {
    const rows = db.prepare('SELECT * FROM wechat_articles WHERE file_path = ?').all(filePath) as WechatArticleRow[]
    const [only] = rows
    return rows.length === 1 && only !== undefined ? only : null
}

/**
 * 清理重复正文路径的历史文章：同一 file_path 命中多条时保留一条，其余删除并重排序号。
 * 关键约束：只在同图文内去重——跨图文共用路径说明目录冲突已发生，无法自动判定归属，直接跳过留给人工处理。
 */
export function purgeDuplicateArticlePaths(db: Database.Database): number {
    const rows = db.prepare('SELECT id, news_id, file_path FROM wechat_articles').all() as {
        id: string
        news_id: string
        file_path: string | null
    }[]
    const groups = new Map<string, string[]>()
    for (const row of rows) {
        if (row.file_path === null || row.file_path.length === 0) {
            continue
        }
        const group = groups.get(`${row.news_id}\u0000${row.file_path}`) ?? []
        group.push(row.id)
        groups.set(`${row.news_id}\u0000${row.file_path}`, group)
    }
    let removed = 0
    db.transaction(() => {
        for (const ids of groups.values()) {
            if (ids.length < 2) {
                continue
            }
            const deleteRow = db.prepare('DELETE FROM wechat_articles WHERE id = ?')
            for (const id of ids.slice(1)) {
                deleteRow.run(id)
                removed += 1
            }
        }
    })()
    return removed
}

/** 删除文章并重排剩余序号，保证界面与推送顺序连续 */
export function deleteWechatArticle(db: Database.Database, id: string): void {
    db.transaction(() => {
        const row = db.prepare('SELECT news_id FROM wechat_articles WHERE id = ?').get(id) as
            { news_id: string } | undefined
        if (row === undefined) {
            return
        }
        db.prepare('DELETE FROM wechat_articles WHERE id = ?').run(id)
        const remaining = db
            .prepare('SELECT id FROM wechat_articles WHERE news_id = ? ORDER BY sort_index ASC')
            .all(row.news_id) as { id: string }[]
        const restate = db.prepare('UPDATE wechat_articles SET sort_index = ? WHERE id = ?')
        remaining.forEach((item, index) => {
            restate.run(index + 1, item.id)
        })
    })()
}

/** 统计图文内文章数 */
export function readWechatArticleCount(db: Database.Database, newsId: string): number {
    const row = db.prepare('SELECT COUNT(*) AS count FROM wechat_articles WHERE news_id = ?').get(newsId) as
        { count: number } | undefined
    return row?.count ?? 0
}
