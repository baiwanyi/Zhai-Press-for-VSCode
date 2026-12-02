/**
 * 旧图文清理测试：验证 purgeLegacyNews 只删除 wechat/{appid}/post/ 形态的记录及其文章，
 * 新格式图文与无目录记录保留，重复执行幂等。用内存库跑最小表结构，不依赖 vscode 运行时。
 */
import Database from 'better-sqlite3'
import { beforeEach, describe, expect, it } from 'vitest'
import {
    listSharedNewsDirectories,
    purgeDuplicateArticlePaths,
    purgeLegacyNews,
} from '../src/modules/wechat/db/newsRepository'

let db: Database.Database

beforeEach(() => {
    db = new Database(':memory:')
    db.exec(`
        CREATE TABLE wechat_news (
            id TEXT PRIMARY KEY,
            account_id TEXT NOT NULL,
            title TEXT NOT NULL,
            article_count INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            dir_path TEXT
        );
        CREATE TABLE wechat_articles (
            id TEXT PRIMARY KEY,
            news_id TEXT NOT NULL,
            sort_index INTEGER NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            body_hash TEXT NOT NULL,
            source_kind TEXT NOT NULL,
            file_path TEXT
        );
    `)
})

function insertNews(id: string, dirPath: string | null): void {
    db.prepare(
        `INSERT INTO wechat_news (id, account_id, title, status, updated_at, dir_path)
         VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, 'acc-1', `图文${id}`, 'draft', '2026-12-03T00:00:00.000Z', dirPath)
}

function insertArticle(id: string, newsId: string, filePath: string | null = null): void {
    db.prepare(
        `INSERT INTO wechat_articles (id, news_id, sort_index, title, body, body_hash, source_kind, file_path)
         VALUES (?, ?, 1, ?, '', '', 'manual', ?)`,
    ).run(id, newsId, `文章${id}`, filePath)
}

describe('purgeLegacyNews', () => {
    it('删除旧格式图文及其文章，保留新格式', () => {
        insertNews('old', 'wechat/wx1234567890/post/202611021530')
        insertArticle('old-art', 'old')
        insertNews('new', 'wechat/20261102-1530-01')
        insertArticle('new-art', 'new')

        const removed = purgeLegacyNews(db)

        expect(removed).toEqual(['wechat/wx1234567890/post/202611021530'])
        expect(db.prepare('SELECT id FROM wechat_news').all()).toEqual([{ id: 'new' }])
        expect(db.prepare('SELECT id FROM wechat_articles').all()).toEqual([{ id: 'new-art' }])
    })

    it('重复执行不再匹配行', () => {
        insertNews('old', 'wechat/wx1234567890/post/202611021530')

        expect(purgeLegacyNews(db)).toHaveLength(1)
        expect(purgeLegacyNews(db)).toEqual([])
    })

    it('无目录记录与仅一级目录的记录保留', () => {
        insertNews('null', null)
        insertNews('root', 'wechat')
        insertNews('module-only', 'wechat/wx1234567890')

        expect(purgeLegacyNews(db)).toEqual([])
        expect(db.prepare('SELECT COUNT(*) AS count FROM wechat_news').get()).toEqual({ count: 3 })
    })
})

describe('purgeDuplicateArticlePaths', () => {
    it('同图文同路径只保留一条，跨图文同路径不动', () => {
        insertNews('a', 'wechat/20261102-1530-01')
        insertNews('b', 'wechat/20261102-1530-02')
        const shared = 'wechat/20261102-1530-01/01-未命名文章1.md'
        insertArticle('a1', 'a', shared)
        insertArticle('a2', 'a', shared)
        insertArticle('b1', 'b', shared)

        expect(purgeDuplicateArticlePaths(db)).toBe(1)
        const rows = db.prepare('SELECT id FROM wechat_articles ORDER BY id').all() as { id: string }[]
        expect(rows.map((row) => row.id)).toEqual(['a1', 'b1'])
    })

    it('无重复路径时不改动', () => {
        insertArticle('a1', 'a', 'wechat/20261102-1530-01/01-未命名文章1.md')

        expect(purgeDuplicateArticlePaths(db)).toBe(0)
        expect(db.prepare('SELECT COUNT(*) AS count FROM wechat_articles').get()).toEqual({ count: 1 })
    })
})

describe('listSharedNewsDirectories', () => {
    it('共用目录的图文保留首篇，其余列为待迁移', () => {
        insertNews('b', 'wechat/20261102-1530-01')
        insertNews('a', 'wechat/20261102-1530-01')
        insertNews('c', 'wechat/20261102-1530-02')

        const groups = listSharedNewsDirectories(db)

        expect(groups).toHaveLength(1)
        const [group] = groups
        expect(group?.keeper.id).toBe('a')
        expect(group?.movers.map((item) => item.id)).toEqual(['b'])
    })

    it('目录各异或为空时不产出迁移组', () => {
        insertNews('a', 'wechat/20261102-1530-01')
        insertNews('b', 'wechat/20261102-1530-02')
        insertNews('c', null)

        expect(listSharedNewsDirectories(db)).toEqual([])
    })
})
