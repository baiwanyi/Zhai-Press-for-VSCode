/**
 * 公众号库连接：打开缓存目录下的 wechat.db，承载账号、推送图文与图文内文章。
 * 复用约定：沿用 common/db/openDatabase 的统一 PRAGMA 与目录创建逻辑，与 index.db / ai.db / press.db 相互独立；
 * 表结构与 docs/modules/wechat.md 第 6 节一致，账号表由本模块自建，不复用微博账号表。
 * 关键约束：库内只存业务元数据，AppSecret 一律进 SecretStorage，任何 DDL 都不得新增密钥列；
 * 正文以存储根下的 Markdown 文件为准（articles.file_path），body 只作镜像供列表统计与文件丢失时排查；
 * 图文的 dir_path 记录其落盘目录，旧图文为空时由服务层按创建时间补建并回写；
 * 旧库表与列曾以 issue 命名，建表前先经幂等重命名迁移，保证存量图文与文章不丢；
 * 账号底座阶段建表时文章表曾用 html 列，数据尚未产生，探测到旧结构直接重建，不做逐列迁移。
 */
import { openSqliteDatabase } from '@modules/common/db/openDatabase'
import type Database from 'better-sqlite3'
import type * as vscode from 'vscode'

/**
 * 账号表：app_id 允许为空串（新建账号先只有设置，凭据之后单独保存）。
 * 唯一性靠部分索引兜住——只约束非空的 AppID，空串可以有多行。
 */
const ACCOUNT_TABLE_DDL = `CREATE TABLE IF NOT EXISTS wechat_accounts (
        id              TEXT PRIMARY KEY,
        name            TEXT NOT NULL,
        avatar          TEXT,
        app_id          TEXT NOT NULL DEFAULT '',
        account_type    TEXT NOT NULL,
        verified        INTEGER NOT NULL DEFAULT 0,
        status          TEXT NOT NULL,
        last_error_code INTEGER,
        status_hint     TEXT,
        fan_count       INTEGER NOT NULL DEFAULT 0,
        news_count     INTEGER NOT NULL DEFAULT 0,
        last_publish_at TEXT,
        default_author  TEXT,
        remark          TEXT,                    -- 账号备注：随账号信息同步至平台
        sync_status     TEXT NOT NULL DEFAULT 'unsynced', -- 平台同步状态：未同步 / 同步中 / 已同步 / 失败
        sync_hint       TEXT,                    -- 同步失败的中文提示
        synced_at       TEXT,                    -- 最近一次同步成功时间
        action_scope    TEXT,                    -- 平台回写的可用动作范围（JSON 数组）
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL
    )`

/** 非空 AppID 的唯一索引：空串是「尚未配置」，不参与唯一性 */
const ACCOUNT_APPID_INDEX_DDL = `CREATE UNIQUE INDEX IF NOT EXISTS idx_account_appid
        ON wechat_accounts(app_id) WHERE app_id <> ''`

/** 建表语句：顺序即依赖顺序（账号 → 图文 → 文章） */
const SCHEMA_STATEMENTS = [
    ACCOUNT_TABLE_DDL,
    ACCOUNT_APPID_INDEX_DDL,
    `CREATE TABLE IF NOT EXISTS wechat_news (
        id             TEXT PRIMARY KEY,
        account_id     TEXT NOT NULL,
        cover_url      TEXT,
        cover_media_id TEXT,
        article_count  INTEGER NOT NULL DEFAULT 0,
        status         TEXT NOT NULL,
        media_id       TEXT,
        publish_id     TEXT,
        msg_data_id    TEXT,                     -- 群发消息标识：留言接口按它 + 文章序号定位
        article_id     TEXT,                     -- 发布后图文 id：article_id 类型菜单据此下发
        article_url    TEXT,
        error_code     INTEGER,
        error_hint     TEXT,
        scheduled_at   TEXT,
        published_at   TEXT,
        updated_at     TEXT NOT NULL,
        dir_path       TEXT                      -- 图文落盘目录（存储根相对路径），正文文件都在这下面
    )`,
    `CREATE INDEX IF NOT EXISTS idx_news_account ON wechat_news(account_id, updated_at DESC)`,
    `CREATE TABLE IF NOT EXISTS wechat_articles (
        id             TEXT PRIMARY KEY,
        news_id       TEXT NOT NULL,
        sort_index     INTEGER NOT NULL,
        title          TEXT NOT NULL,
        author         TEXT,
        digest         TEXT,
        body           TEXT NOT NULL,
        body_hash      TEXT NOT NULL,
        word_count     INTEGER NOT NULL DEFAULT 0,
        cover_path     TEXT,                     -- 指定的封面图（存储根相对或绝对路径），推送时上传
        cover_media_id TEXT,
        source_kind    TEXT NOT NULL,
        source_path    TEXT,                     -- 导入来源文档（存储根相对路径），只作追溯
        file_path      TEXT,                     -- 图文内正文文件（存储根相对路径），发布内容以它为准
        is_original    INTEGER NOT NULL DEFAULT 0,
        allow_comment  INTEGER NOT NULL DEFAULT 0,
        read_num       INTEGER NOT NULL DEFAULT 0,
        like_num       INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE INDEX IF NOT EXISTS idx_article_news ON wechat_articles(news_id, sort_index)`,
    `CREATE TABLE IF NOT EXISTS wechat_materials (
        id          TEXT PRIMARY KEY,
        account_id  TEXT NOT NULL,
        local_hash  TEXT NOT NULL,
        media_id    TEXT NOT NULL,
        url         TEXT NOT NULL,
        type        TEXT NOT NULL,
        name        TEXT,
        size_bytes  INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL,
        UNIQUE(account_id, local_hash, type)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_material_hash ON wechat_materials(account_id, local_hash)`,
    // 菜单结构以平台为准，本表只存平台接口不接收的内容体（文本 / 图片 / 图文）
    `CREATE TABLE IF NOT EXISTS wechat_menus (
        account_id TEXT PRIMARY KEY,
        menu_json  TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )`,
    // 用户管理：平台是唯一真相，本组表只存最近一次同步快照与任务进度
    `CREATE TABLE IF NOT EXISTS wechat_fans (
        account_id        TEXT NOT NULL,
        openid            TEXT NOT NULL,
        unionid           TEXT,
        nickname          TEXT NOT NULL DEFAULT '',
        avatar            TEXT,
        subscribe_status  INTEGER NOT NULL DEFAULT 0,
        subscribed_at     TEXT,
        remark            TEXT,
        country           TEXT,
        province          TEXT,
        city              TEXT,
        language          TEXT,
        subscribe_scene   TEXT,
        qr_scene          TEXT,
        tag_ids           TEXT NOT NULL DEFAULT '[]',
        is_blocked        INTEGER NOT NULL DEFAULT 0,
        last_synced_at    TEXT NOT NULL,
        created_at        TEXT NOT NULL,
        updated_at        TEXT NOT NULL,
        PRIMARY KEY (account_id, openid)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_fan_unionid ON wechat_fans(account_id, unionid) WHERE unionid IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS idx_fan_subscribed ON wechat_fans(account_id, subscribe_status, subscribed_at DESC)`,
    `CREATE TABLE IF NOT EXISTS wechat_tags (
        account_id  TEXT NOT NULL,
        tag_id      INTEGER NOT NULL,
        name        TEXT NOT NULL,
        count       INTEGER NOT NULL DEFAULT 0,
        updated_at  TEXT NOT NULL,
        PRIMARY KEY (account_id, tag_id)
    )`,
    `CREATE TABLE IF NOT EXISTS wechat_sync_tasks (
        id            TEXT PRIMARY KEY,
        account_id    TEXT NOT NULL,
        status        TEXT NOT NULL,
        cursor        TEXT NOT NULL DEFAULT '',
        page_count    INTEGER NOT NULL DEFAULT 0,
        fetched       INTEGER NOT NULL DEFAULT 0,
        created_count INTEGER NOT NULL DEFAULT 0,
        updated_count INTEGER NOT NULL DEFAULT 0,
        unfollowed    INTEGER NOT NULL DEFAULT 0,
        failed_count  INTEGER NOT NULL DEFAULT 0,
        total         INTEGER NOT NULL DEFAULT 0,
        error_code    INTEGER,
        error_hint    TEXT,
        started_at    TEXT NOT NULL,
        finished_at   TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sync_account ON wechat_sync_tasks(account_id, started_at DESC)`,
] as const

/**
 * 清理账号底座阶段的旧文章表：当时的列是 html / html_hash，尚无任何写入路径。
 * 关键约束：只认 html 列作为旧结构标识，其它差异走正常 DDL 演进，避免误删真实数据。
 */
function dropLegacyArticleTable(db: Database.Database): void {
    const columns = db.prepare('PRAGMA table_info(wechat_articles)').all() as { name: string }[]
    if (columns.length === 0 || !columns.some((column) => column.name === 'html')) {
        return
    }
    db.exec('DROP TABLE wechat_articles')
}

/**
 * 移除图文的废弃标题列：图文不再有标题，对外展示与检索一律取首篇文章标题。
 * 关键约束：必须早于 SCHEMA_STATEMENTS 执行——CREATE TABLE IF NOT EXISTS 不会改动既有表，
 * 留着 title 的 NOT NULL 约束会让新建图文的 INSERT 直接失败。
 */
function dropWechatNewsTitleColumn(db: Database.Database): void {
    const columns = db.prepare('PRAGMA table_info(wechat_news)').all() as { name: string }[]
    if (!columns.some((column) => column.name === 'title')) {
        return
    }
    db.exec('ALTER TABLE wechat_news DROP COLUMN title')
}

/**
 * 补齐增量列：CREATE TABLE IF NOT EXISTS 不会改动已存在的表，
 * 旧库升级时用 ALTER TABLE 加列（SQLite 对 ADD COLUMN 的限制最小，不需要重建表）。
 * 关键约束：逐列探测，已有该列直接跳过；空表（列数为 0）说明 DDL 刚建好，无需补列。
 */
function ensureColumn(db: Database.Database, table: string, column: string, definition: string): void {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    if (columns.length === 0 || columns.some((item) => item.name === column)) {
        return
    }
    // 表名与列名来自本文件的常量，不含外部输入，拼接是安全的
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
}

/**
 * 旧库表与列改名：wechat_issues → wechat_news、issue_id → news_id、issue_count → news_count。
 * 复用约定：沿用 ensureColumn 的「探测后改、已改跳过」思路，ALTER TABLE RENAME 在 SQLite 内建事务中完成；
 * 关键约束：必须早于 SCHEMA_STATEMENTS 执行——否则 IF NOT EXISTS 会先建出空的新表，旧数据无处可迁；
 * 索引随表/列改名自动跟随，旧索引名无碍读写，无需重建。
 */
function migrateIssueNamesToNews(db: Database.Database): void {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]
    const tableNames = new Set(tables.map((item) => item.name))
    const hasColumn = (table: string, column: string): boolean => {
        const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
        return columns.some((item) => item.name === column)
    }

    db.transaction(() => {
        if (tableNames.has('wechat_issues') && !tableNames.has('wechat_news')) {
            db.exec('ALTER TABLE wechat_issues RENAME TO wechat_news')
        }
        if (hasColumn('wechat_articles', 'issue_id')) {
            db.exec('ALTER TABLE wechat_articles RENAME COLUMN issue_id TO news_id')
        }
        if (hasColumn('wechat_accounts', 'issue_count')) {
            db.exec('ALTER TABLE wechat_accounts RENAME COLUMN issue_count TO news_count')
        }
    })()
}

/**
 * 迁移账号表的 AppID 约束：列级 UNIQUE 改为部分唯一索引。
 * 关键约束：只在探测到旧结构（origin = 'u' 的唯一索引）时整表搬家，事务内完成，保留全部行；
 * 新建库与已迁移的库直接跳过，重复执行无副作用。
 */
function migrateAccountAppIdIndex(db: Database.Database): void {
    const indexes = db.prepare("PRAGMA index_list('wechat_accounts')").all() as {
        name: string
        unique: number
        origin: string
    }[]
    if (!indexes.some((item) => item.unique === 1 && item.origin === 'u')) {
        return
    }
    db.transaction(() => {
        db.exec('ALTER TABLE wechat_accounts RENAME TO wechat_accounts_legacy')
        // 旧库可能已由 SCHEMA_STATEMENTS 建出同名部分索引，先清掉，避免新表建索引时名称冲突
        db.exec('DROP INDEX IF EXISTS idx_account_appid')
        db.exec(ACCOUNT_TABLE_DDL)
        db.exec(
            `INSERT INTO wechat_accounts
                (id, name, avatar, app_id, account_type, verified, status, last_error_code, status_hint,
                 fan_count, news_count, last_publish_at, default_author, created_at, updated_at)
             SELECT id, name, avatar, app_id, account_type, verified, status, last_error_code, status_hint,
                    fan_count, news_count, last_publish_at, default_author, created_at, updated_at
               FROM wechat_accounts_legacy`,
        )
        db.exec('DROP TABLE wechat_accounts_legacy')
        db.exec(ACCOUNT_APPID_INDEX_DDL)
    })()
}

/**
 * 归并历史图文状态：状态机已收窄为「草稿 / 已上传素材库 / 上传失败」，
 * 旧库里的 ready、scheduled、pushing、published 都表示内容已经进了素材库，统一迁到 uploaded。
 * 关键约束：语句幂等，迁移后不再匹配任何行；是否群发过改由 published_at 判断，时间列不动。
 */
function migrateNewsStatus(db: Database.Database): void {
    db.prepare(
        `UPDATE wechat_news SET status = 'uploaded'
          WHERE status IN ('ready', 'scheduled', 'pushing', 'published')`,
    ).run()
}

/** 打开（或创建）公众号库，并确保表结构存在 */
export function openWechatDatabase(cacheDirUri: vscode.Uri): Database.Database {
    const db = openSqliteDatabase(cacheDirUri, 'wechat.db')
    dropLegacyArticleTable(db)
    migrateIssueNamesToNews(db)
    dropWechatNewsTitleColumn(db)
    for (const ddl of SCHEMA_STATEMENTS) {
        db.exec(ddl)
    }
    ensureColumn(db, 'wechat_articles', 'cover_path', 'TEXT')
    ensureColumn(db, 'wechat_articles', 'file_path', 'TEXT')
    ensureColumn(db, 'wechat_news', 'msg_data_id', 'TEXT')
    ensureColumn(db, 'wechat_news', 'article_id', 'TEXT')
    ensureColumn(db, 'wechat_news', 'dir_path', 'TEXT')
    ensureColumn(db, 'wechat_fans', 'is_blocked', 'INTEGER NOT NULL DEFAULT 0')
    // 旧库补列后再迁移索引：迁移语句要读 default_author
    ensureColumn(db, 'wechat_accounts', 'default_author', 'TEXT')
    // 账号同步列：旧库补列后默认未同步，一次同步即回填
    ensureColumn(db, 'wechat_accounts', 'remark', 'TEXT')
    ensureColumn(db, 'wechat_accounts', 'sync_status', "TEXT NOT NULL DEFAULT 'unsynced'")
    ensureColumn(db, 'wechat_accounts', 'sync_hint', 'TEXT')
    ensureColumn(db, 'wechat_accounts', 'synced_at', 'TEXT')
    ensureColumn(db, 'wechat_accounts', 'action_scope', 'TEXT')
    migrateNewsStatus(db)
    migrateAccountAppIdIndex(db)
    return db
}
