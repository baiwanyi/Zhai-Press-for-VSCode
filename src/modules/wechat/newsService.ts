/**
 * 本地图文服务：图文与文章的增删改查、从笔记/作品文档导入，是公众号图文侧的唯一编排层。
 * 复用约定：落库走 db/newsRepository，正文与图片文件读写走 ./newsDocument，源文档的标题与字数解析复用
 * shared/markdown 的 parseTitle / countWords / contentHash，
 * 图片地址定位复用 materialService 的 locateWechatImage，路径构造与校验复用 common/storagePath 与 config。
 * 关键约束：图文最多 8 篇、正文最多 2 万字（平台上限），超出直接拒绝并给出可执行提示；
 * 新建与导入都先把正文写进图文目录（wechat/YYYYMMDD-HHmm-NN/）再落库，发布只读文件，库内 body 只是镜像；
 * 文章文件与笔记同构——标题由正文首个一级标题承载、文件名跟随标题，库内 title 与 file_path 随之同步；
 * 导入不接收前端传入的路径——源文件由宿主弹出选择器、回查索引库后再读盘，从源头排除任意文件读取；
 * 导入时把正文引用的本地图片复制到图文 images/ 并把引用改写成相对图文文件的写法，使副本自包含；
 * 封面由前端裁好后以 data URI 回传，宿主只负责写入图文 images/ 并回写 cover_path；
 * 任何增删文章的操作都要同步图文 article_count 与 updated_at，否则列表显示与实际不一致。
 */
import { randomUUID } from 'node:crypto'
import * as path from 'node:path'
import * as vscode from 'vscode'
import { resolveStorageRoot } from '@modules/common/config'
import { findIndexedFile } from '@modules/common/db/indexRepository'
import { logger } from '@modules/common/logger'
import { buildStorageUri, deleteResource, isPathExisting, toSafeSegments } from '@modules/common/storagePath'
import type { TrashStore } from '@modules/common/trash/trashStore'
import { openStorageDocument } from '@modules/editor/openDocument'
import { parseTitle } from '@shared/markdown/core/heading'
import { countWords } from '@shared/markdown/core/meta'
import { contentHash } from '@shared/markdown/host/meta'
import {
    readWechatArticleAuthor,
    readWechatArticleDigest,
    readWechatArticleTitle,
    WECHAT_ARTICLE_BODY_MAX,
    WECHAT_COVER_IMAGE_MAX_BYTES,
    WECHAT_NEWS_ARTICLE_LIMIT,
    type WechatArticleCoverRequest,
    type WechatArticleCreateRequest,
    type WechatArticleCreateResult,
    type WechatArticleDetail,
    type WechatArticleImportRequest,
    type WechatArticleImportResult,
    type WechatArticleMetaRequest,
    type WechatArticleMoveRequest,
    type WechatArticleMoveResult,
    type WechatArticleOpenResult,
    type WechatArticleRemoveResult,
    type WechatArticleSummary,
    type WechatArticleUpdateRequest,
    type WechatArticleUpdateResult,
    type WechatCoverPickResult,
    type WechatCoverSourceRequest,
    type WechatCoverSourceResult,
    type WechatNewsCreateRequest,
    type WechatNewsCreateResult,
    type WechatNewsDetailResult,
    type WechatNewsRemoveResult,
    type WechatNewsMergeRequest,
    type WechatNewsMergeResult,
    type WechatNewsRemoveBatchResult,
    type WechatNewsStatus,
    type WechatNewsSummary,
} from '@shared/types/wechat'
import { toErrorText } from '@shared/utils/errorText'
import { isZhaiPath, readZhaiRelativePath } from '@shared/utils/zhaiPath'
import { findWechatAccount } from './db/accountRepository'
import {
    deleteWechatNews,
    findWechatArticle,
    findWechatNews,
    insertWechatArticle,
    insertWechatNews,
    listWechatArticles,
    listWechatArticlesByNews,
    listWechatNews,
    listSharedNewsDirectories,
    moveWechatArticlesToNews,
    purgeDuplicateArticlePaths,
    purgeLegacyNews,
    resetWechatArticleSlot,
    swapWechatArticleSortIndex,
    syncWechatNewsArticleCount,
    updateWechatArticle,
    updateWechatArticleCover,
    updateWechatArticleFilePath,
    updateWechatArticleTitle,
    updateWechatNewsDirPath,
} from './db/newsRepository'
import { locateWechatImage } from './materialService'
import {
    buildWechatArticleContent,
    buildWechatDefaultArticleTitle,
    buildWechatDocFileName,
    copyWechatNewsDirectory,
    createWechatNewsDirectory,
    readWechatDocSlot,
    WECHAT_ARTICLE_SLOT_COUNT,
    focusWechatArticleIfActive,
    isWechatEmptyArticleSlot,
    nextWechatArticleSlot,
    readWechatArticleDoc,
    readWechatArticleForPublish,
    readWechatDirectoryNames,
    removeWechatArticleDoc,
    removeWechatNewsDirectory,
    renameWechatArticleDoc,
    stripLeadingHeading,
    WECHAT_NEWS_IMAGES_DIR,
    writeWechatArticleDoc,
    writeWechatIssueImage,
} from './newsDocument'
import type { WechatAccountRow } from './db/accountRepository'
import type { WechatArticleRow, WechatNewsRow } from './db/newsRepository'
import type Database from 'better-sqlite3'

/** 服务依赖：公众号库、索引库与统一回收站 */
export interface WechatNewsServiceDeps {
    db: Database.Database
    /** 索引库：只用于按路径回查文档是否被收录 */
    indexDb: Database.Database
    /** 统一回收站：删除文章时把正文与元信息快照移入，恢复由该仓储按类型分派 */
    trash: TrashStore
}

/** 导入时允许的源模块：与一级目录名一致 */
const SOURCE_MODULE_DIRS = { note: 'notes', press: 'press' } as const

/** 封面允许的扩展名：与素材上传口径保持一致，平台只接受 jpg/png */
const COVER_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg'])

/** 封面扩展名 → MIME：读原图与落盘裁剪结果共用这张表 */
const COVER_MIME: Readonly<Record<string, string>> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
}

/** 裁剪结果 data URI：只认 base64 的 jpeg / png，其余形式一律拒绝 */
const COVER_DATA_URL_PATTERN = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/u

/** 正文图片语法：与 mediaReferenceService 的识别口径一致，改写时保留 alt 与 title */
const BODY_IMAGE_PATTERN = /!\[([^\]]*)\]\(\s*(<[^>]*>|[^)\s]+)(\s+(?:"[^"]*"|'[^']*'))?\s*\)/gu

/** 图文内图片同名时的追加序号上限：超过说明目录已被塞满，交由用户整理 */
const IMAGE_NAME_SUFFIX_LIMIT = 100

/**
 * 分配一个未被占用的文章位文件名：序号从给定值起逐个后移。
 * 关键约束：序号即显示顺序，分配失败说明 8 个文章位已被占满，必须阻断而不是覆盖既有文件。
 */
function buildFreeSlotFileName(slot: number, title: string, taken: ReadonlySet<string>): string {
    for (let index = slot; index <= WECHAT_ARTICLE_SLOT_COUNT; index += 1) {
        const name = buildWechatDocFileName(index, title)
        if (!taken.has(name.toLowerCase())) {
            return name
        }
    }
    throw new Error(`图文内文章位已满（${String(WECHAT_ARTICLE_SLOT_COUNT)} 篇），请先删除或合并后再操作`)
}

/**
 * 分配新文章位序号：库内最大序号之后，跳过图文目录里已被占用的文件名。
 * 关键约束：文件名的序号前缀是显示顺序的唯一真相源，所以只能整体后移、不能改标题；
 * 目录里已出现同序号文件，说明是上一轮写入残留或历史迁移留下的副本，
 * 复用该序号会把别人的正文覆盖掉——这正是文章「串到其他图文」的直接成因。
 */
function readNextFreeArticleSlot(slots: readonly number[], taken: ReadonlySet<string>): number {
    for (let slot = nextWechatArticleSlot(slots); slot <= WECHAT_ARTICLE_SLOT_COUNT; slot += 1) {
        const name = buildWechatDocFileName(slot, buildWechatDefaultArticleTitle(slot))
        if (!taken.has(name.toLowerCase())) {
            return slot
        }
    }
    throw new Error(`图文内文章位已满（${String(WECHAT_ARTICLE_SLOT_COUNT)} 篇），请先删除或合并后再操作`)
}

/**
 * 收窄库内状态：脏数据按草稿处理，避免前端拿到未知状态。
 * 关键约束：ready / scheduled / pushing / published 是收窄前的旧值，都表示内容已进素材库，
 * 迁移之外再兜一层，避免旧库被外部工具改回旧值时界面拿不到合法状态。
 */
function readIssueStatus(value: string): WechatNewsStatus {
    switch (value) {
        case 'uploaded':
        case 'failed':
            return value
        case 'ready':
        case 'scheduled':
        case 'pushing':
        case 'published':
            return 'uploaded'
        default:
            return 'draft'
    }
}

/** 收窄行内来源：脏数据按手写处理，避免前端拿到未知来源 */
function readArticleSourceKind(value: string): 'manual' | 'note' | 'press' {
    return value === 'note' || value === 'press' ? value : 'manual'
}

/** 行 → 文章摘要：列表不返回正文，只带字数、来源与图文内文件路径 */
function toArticleSummary(row: WechatArticleRow): WechatArticleSummary {
    return {
        id: row.id,
        sortIndex: row.sort_index,
        title: row.title,
        ...(row.author === null ? {} : { author: row.author }),
        ...(row.digest === null ? {} : { digest: row.digest }),
        sourceKind: readArticleSourceKind(row.source_kind),
        ...(row.source_path === null ? {} : { sourcePath: row.source_path }),
        ...(row.file_path === null ? {} : { filePath: row.file_path }),
        ...(row.cover_path === null ? {} : { coverPath: row.cover_path }),
        allowComment: row.allow_comment === 1,
        wordCount: row.word_count,
    }
}

/** 行 → 文章详情：附带 Markdown 源文 */
function toArticleDetail(row: WechatArticleRow): WechatArticleDetail {
    return { ...toArticleSummary(row), body: row.body }
}

/** 还原图片地址：去掉尖括号包裹并解码 `%20` 之类的转义，与正文引用解析口径一致 */
function normalizeImageUrl(raw: string): string {
    const trimmed = raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw
    try {
        return decodeURI(trimmed)
    } catch {
        return trimmed
    }
}

/**
 * 解析裁剪结果：返回字节与落盘扩展名。
 * 关键约束：格式与体积都在这里拦下，避免把非图片或超大内容写进图文目录。
 */
function parseCoverDataUrl(dataUrl: string): { bytes: Buffer; extension: string } {
    const matched = COVER_DATA_URL_PATTERN.exec(dataUrl.trim())
    if (matched === null) {
        throw new Error('封面数据格式不正确，请重新裁剪')
    }
    const bytes = Buffer.from(matched[2] ?? '', 'base64')
    if (bytes.byteLength === 0) {
        throw new Error('封面数据为空，请重新裁剪')
    }
    if (bytes.byteLength > WECHAT_COVER_IMAGE_MAX_BYTES) {
        const limit = Math.round(WECHAT_COVER_IMAGE_MAX_BYTES / (1024 * 1024))
        throw new Error(`封面 ${String(Math.round(bytes.byteLength / 1024))}KB，超过 ${String(limit)}MB 上限`)
    }
    return { bytes, extension: matched[1] === 'image/png' ? '.png' : '.jpg' }
}

/** 分配图文内图片的文件名：同名按「主干 2.扩展名」顺延，并把结果登记进已占用集合 */
function allocateImageName(fileName: string, taken: Set<string>): string {
    if (!taken.has(fileName.toLowerCase())) {
        taken.add(fileName.toLowerCase())
        return fileName
    }
    const dot = fileName.lastIndexOf('.')
    const stem = dot > 0 ? fileName.slice(0, dot) : fileName
    const extension = dot > 0 ? fileName.slice(dot) : ''
    for (let index = 2; index < IMAGE_NAME_SUFFIX_LIMIT; index += 1) {
        const candidate = `${stem} ${String(index)}${extension}`
        if (!taken.has(candidate.toLowerCase())) {
            taken.add(candidate.toLowerCase())
            return candidate
        }
    }
    throw new Error(`图文内图片过多（${fileName}），请先整理图文目录后再导入`)
}

/** 改写图片语法里的地址部分：从末尾的 `](` 之后定位，避免命中 alt 里的同名字符串 */
function replaceImageUrl(syntax: string, raw: string, next: string): string {
    const open = syntax.lastIndexOf('](')
    const start = open < 0 ? -1 : syntax.indexOf(raw, open + 2)
    if (start < 0) {
        return syntax
    }
    return `${syntax.slice(0, start)}${next}${syntax.slice(start + raw.length)}`
}

export class WechatNewsService {
    public constructor(private readonly deps: WechatNewsServiceDeps) {}

    /**
     * 一次性清理旧格式图文：删除 wechat/{appid}/post/ 下的历史记录与磁盘目录。
     * 关键约束：库记录在首个 await 前同步删完，列表不会读到旧图文；目录删除失败只记日志，不阻断装配。
     */
    public async purgeLegacy(): Promise<void> {
        purgeDuplicateArticlePaths(this.deps.db)
        const dirPaths = purgeLegacyNews(this.deps.db)
        const root = resolveStorageRoot()
        for (const dirPath of dirPaths) {
            try {
                await deleteResource(buildStorageUri(root, toSafeSegments(dirPath, '旧图文目录')), true)
            } catch (cause) {
                logger.warn(`清理旧图文目录失败：${dirPath}（${toErrorText(cause)}）`)
            }
        }
        await this.separateSharedDirectories(root)
    }

    /**
     * 历史共享目录拆分：每组共用目录的图文保留首篇原目录，其余迁到各自独立目录。
     * 关键约束：先复制文件再回写库，复制失败不改库；迁移后每篇图文独占目录，杜绝同序号文章互相覆盖。
     */
    private async separateSharedDirectories(root: vscode.Uri): Promise<void> {
        for (const { movers } of listSharedNewsDirectories(this.deps.db)) {
            for (const mover of movers) {
                const oldDir = mover.dir_path
                if (oldDir === null) {
                    continue
                }
                try {
                    const newDir = await createWechatNewsDirectory(root, new Date())
                    await copyWechatNewsDirectory(root, oldDir, newDir)
                    const articles = listWechatArticles(this.deps.db, mover.id)
                    for (const article of articles) {
                        if (article.file_path === null || article.file_path.length === 0) {
                            continue
                        }
                        const fileName = article.file_path.slice(article.file_path.lastIndexOf('/') + 1)
                        updateWechatArticleFilePath(this.deps.db, article.id, `${newDir}/${fileName}`)
                    }
                    updateWechatNewsDirPath(this.deps.db, mover.id, newDir)
                    logger.info(`公众号图文已迁出共享目录：${mover.id} → ${newDir}`)
                } catch (cause) {
                    logger.warn(`拆分公众号共享目录失败：${mover.id}（${toErrorText(cause)}）`)
                }
            }
        }
    }

    /**
     * 列出图文：accountId 为 null 时返回全部账号的图文，文章摘要一次取全后按图文分组。
     * 关键约束：图文列表是模块级草稿池，不随当前公众号切换变化；新建图文仍必须落到具体账号。
     */
    public list(accountId: string | null): WechatNewsSummary[] {
        if (accountId !== null) {
            this.requireAccount(accountId)
        }
        const news = listWechatNews(this.deps.db, accountId)
        const articles = listWechatArticlesByNews(
            this.deps.db,
            news.map((news) => news.id),
        )
        const grouped = new Map<string, WechatArticleSummary[]>()
        for (const row of articles) {
            const list = grouped.get(row.news_id) ?? []
            list.push(toArticleSummary(row))
            grouped.set(row.news_id, list)
        }
        return news.map((news) => this.toNewsSummary(news, grouped.get(news.id) ?? []))
    }

    /**
     * 新建空图文：图文自身不存标题，只按当前时分建好目录并落第 1 个文章位。
     * 关键约束：目录先落盘再写库，建目录失败时不会留下一个「有图文但没有目录」的空壳；
     * 账号还没有 AppID（只填了账号设置、没配密钥）时拒绝建图文——目录名就是 AppID，缺了无法定位。
     */
    public async create(request: WechatNewsCreateRequest): Promise<WechatNewsCreateResult> {
        const account = this.requireAccount(request.accountId)
        if (account.app_id.length === 0) {
            throw new Error('该账号还没有账号别名（AppID），请先在「账号别名」里填写并同步')
        }
        const now = new Date()
        const id = `iss-${randomUUID().replace(/-/g, '').slice(0, 10)}`
        // 目录只表达创建图文，不承载账号信息：账号归属由本地图文记录维护
        const dirPath = await createWechatNewsDirectory(resolveStorageRoot(), now)
        insertWechatNews(this.deps.db, {
            id,
            accountId: request.accountId,
            status: 'draft',
            createdAt: now.toISOString(),
            dirPath,
        })
        const row = findWechatNews(this.deps.db, id)
        if (row === null) {
            throw new Error('图文创建后未能读取，请重试')
        }
        // 新建只落盘第 1 个文章位，之后添加文章时按需创建后续位
        const articles = await this.initializeArticleSlots(id, dirPath)
        const [firstArticle] = articles
        if (firstArticle !== undefined) {
            // 创建完成后直接进入第 1 个文章位，符合「新建图文即开始写作」的预期
            await this.openArticle(firstArticle.id)
        }
        return { news: this.toNewsSummary(row, articles.map(toArticleSummary)) }
    }

    /**
     * 图文详情：编辑弹窗据此回填正文。
     * 关键约束：正文以图文文件为准——用户可能在编辑器里直接改过 md，
     * 若回填库内镜像，弹窗保存就会把文件改动覆盖掉；文件读不到时才退回镜像。
     */
    public async detail(id: string): Promise<WechatNewsDetailResult> {
        const news = this.requireIssue(id)
        const rows = listWechatArticles(this.deps.db, id)
        const articles = await Promise.all(rows.map((row) => this.toArticleDetailFromFile(row)))
        return {
            news: this.toNewsSummary(news, rows.map(toArticleSummary)),
            articles,
        }
    }

    /**
     * 读取发布用标题与正文：只认图文目录里的 Markdown 文件，标题取正文首个一级标题。
     * 关键约束：没有文件路径的旧文章必须先在编辑器里保存一次，否则会发出与文件不一致的内容；
     * 文件标题与库内不一致时以文件为准并回写库，保证列表展示与发布结果同源。
     */
    public async readArticleContent(article: WechatArticleRow): Promise<{ title: string; body: string }> {
        if (article.file_path === null || article.file_path.length === 0) {
            throw new Error(`《${article.title}》还没有图文正文文件，请打开文章保存一次后再发布`)
        }
        const doc = await readWechatArticleForPublish(resolveStorageRoot(), article.file_path, article.title)
        if (doc.title !== article.title) {
            updateWechatArticleTitle(this.deps.db, article.id, doc.title)
        }
        return doc
    }

    /**
     * 删除图文：连同文章与图文目录一并删除，不可撤销。
     * 关键约束：先删库再删目录——目录删不掉只留一份残留文件，不至于出现「目录没了但图文还在」。
     */
    public async remove(id: string): Promise<WechatNewsRemoveResult> {
        const news = this.requireIssue(id)
        deleteWechatNews(this.deps.db, id)
        await this.removeIssueDirectory(news)
        return { removed: true }
    }

    /**
     * 批量删除图文：只允许草稿与上传失败两条状态。
     * 关键约束：先整体校验再删——部分成功会让用户不知道哪几个没删掉；
     * 已上传素材库的必须去平台素材库删（本地删了平台还在，反而更难核对）。
     */
    public async removeMany(ids: string[]): Promise<WechatNewsRemoveBatchResult> {
        const blocked: string[] = []
        const removable: WechatNewsRow[] = []
        for (const id of ids) {
            const row = findWechatNews(this.deps.db, id)
            if (row === null) {
                blocked.push('已被删除的图文')
                continue
            }
            if (row.status !== 'draft' && row.status !== 'failed') {
                blocked.push(`《${this.readNewsLabel(row.id)}》`)
                continue
            }
            removable.push(row)
        }
        if (blocked.length > 0) {
            throw new Error(`只能删除草稿或上传失败的图文，以下图文不可删除：${blocked.join('、')}`)
        }
        // 单个 deleteWechatNews 内部已按图文开事务（同事务删掉文章），这里逐条调用即可
        for (const row of removable) {
            deleteWechatNews(this.deps.db, row.id)
            await this.removeIssueDirectory(row)
        }
        return { removed: removable.length }
    }

    /**
     * 合并图文：把源图文的文章并入目标图文，随后删除空掉的源图文。
     * 关键约束：只允许合并草稿——已上传素材库的内容已经进了平台草稿箱，再往里加文章会让本地与平台不一致；
     * 先整体校验（存在、状态、篇数上限）再在一个事务里搬文章并删源图文，避免「搬了一半」；
     * 顺序号接在目标图文末尾：素材库侧 articles 顺序就是排列顺序，直接沿用源图文原序号会打乱目标顺序。
     */
    public async merge(request: WechatNewsMergeRequest): Promise<WechatNewsMergeResult> {
        const target = findWechatNews(this.deps.db, request.targetId)
        if (target === null) {
            throw new Error('目标图文不存在，可能已被删除')
        }
        if (target.status !== 'draft') {
            throw new Error('只能并入草稿状态的图文：已上传素材库的图文内容已经进了平台草稿箱')
        }

        const sources = request.ids.map((id) => {
            const row = findWechatNews(this.deps.db, id)
            if (row === null) {
                throw new Error('部分图文已被删除，请刷新后重试')
            }
            if (row.status !== 'draft') {
                throw new Error(`《${this.readNewsLabel(row.id)}》不是草稿状态，不能合并`)
            }
            return row
        })

        const targetCount = listWechatArticles(this.deps.db, target.id).length
        const movedCount = sources.reduce((sum, row) => sum + listWechatArticles(this.deps.db, row.id).length, 0)
        if (movedCount === 0) {
            throw new Error('所选图文里没有文章，无需合并')
        }
        if (targetCount + movedCount > WECHAT_NEWS_ARTICLE_LIMIT) {
            throw new Error(
                `合并后共 ${String(targetCount + movedCount)} 篇，超过单次群发 ${String(WECHAT_NEWS_ARTICLE_LIMIT)} 篇上限`,
            )
        }

        /**
         * 文件先搬到目标图文目录、再搬库、最后删源文件：
         * 事务失败时源图文与源文件都还在，目标目录最多留一份没人引用的副本。
         * 正文引用的图片随文章一起搬：源图文目录随后会被删除，相对引用必须重新落到目标图文 images/。
         */
        const root = resolveStorageRoot()
        const targetDir = await this.ensureIssueDirectory(target)
        const taken = await readWechatDirectoryNames(root, targetDir)
        const movedFiles: { id: string; fromPath: string; toPath: string }[] = []
        // 合并按目标图文的文章位顺序续排，序号即显示顺序，不允许出现重复前缀
        let nextSlot = targetCount + 1
        for (const row of sources) {
            for (const article of listWechatArticles(this.deps.db, row.id)) {
                if (article.file_path === null || article.file_path.length === 0) {
                    continue
                }
                const doc = await readWechatArticleDoc(root, article.file_path)
                if (doc === null) {
                    throw new Error(`文章文件已丢失：${article.file_path}，请先打开该文章保存一次再合并`)
                }
                const fileName = buildFreeSlotFileName(nextSlot, article.title, taken)
                nextSlot = (readWechatDocSlot(fileName) ?? nextSlot) + 1
                taken.add(fileName.toLowerCase())
                const body = await this.copyBodyImages(target, article.file_path, doc.body)
                const toPath = `${targetDir}/${fileName}`
                // 文件缺一级标题时回落到库内标题，避免重建出一个空标题的文档
                const title = doc.title.length > 0 ? doc.title : article.title
                await writeWechatArticleDoc(root, toPath, buildWechatArticleContent(title, body))
                movedFiles.push({ id: article.id, fromPath: article.file_path, toPath })
            }
        }

        const now = new Date().toISOString()
        this.deps.db.transaction(() => {
            let cursor = targetCount
            for (const row of sources) {
                const count = listWechatArticles(this.deps.db, row.id).length
                moveWechatArticlesToNews(this.deps.db, row.id, target.id, cursor + 1)
                cursor += count
                deleteWechatNews(this.deps.db, row.id)
            }
            for (const item of movedFiles) {
                updateWechatArticleFilePath(this.deps.db, item.id, item.toPath)
            }
            syncWechatNewsArticleCount(this.deps.db, target.id, now)
        })()

        for (const item of movedFiles) {
            await removeWechatArticleDoc(root, item.fromPath)
        }
        for (const row of sources) {
            await this.removeIssueDirectory(row)
        }

        const detail = await this.detail(target.id)
        return { news: detail.news, movedCount }
    }

    /**
     * 手写文章：正文可为空（先占位再补写）。
     * 关键约束：先按标题在图文目录建好 md 文件，再落库；文件写不进去就不留一条「没有正文文件」的记录。
     */
    public async createArticle(request: WechatArticleCreateRequest): Promise<WechatArticleCreateResult> {
        const news = this.requireIssue(request.newsId)
        const body = request.body ?? ''
        this.assertBodyLength(body)
        const title = readWechatArticleTitle(request.title)
        if (title.length === 0) {
            throw new Error('文章标题不能为空')
        }
        const slot = await this.requireEmptyArticleSlot(news.id)
        const id = await this.fillArticleSlot(slot, {
            title,
            body,
            author: readWechatArticleAuthor(request.author),
            digest: readWechatArticleDigest(request.digest),
            coverPath: this.readCoverPath(request.coverPath),
            allowComment: request.allowComment === true ? 1 : 0,
            sourceKind: 'manual',
            sourcePath: null,
        })
        return { article: this.requireArticleDetail(id) }
    }

    /**
     * 快速新建：在图文末尾追加一个文章位并直接打开编辑器，标题取「未命名文章N」。
     * 关键约束：必须新建而不是复用空模板位——新建图文自带第 1 个空位，复用会反复打开同一篇；
     * 到达 8 位上限时明确报错，标题、作者、封面等元信息之后在工作流面板逐篇设置。
     */
    public async quickCreateArticle(newsId: string): Promise<WechatArticleCreateResult> {
        const news = this.requireIssue(newsId)
        if (news.dir_path === null) {
            throw new Error('图文目录不存在，无法添加文章')
        }
        const rows = listWechatArticles(this.deps.db, newsId)
        if (rows.length >= WECHAT_ARTICLE_SLOT_COUNT) {
            throw new Error(`图文内 ${String(WECHAT_ARTICLE_SLOT_COUNT)} 个文章位已满，请先清空一篇再添加`)
        }
        // 序号既要接在库内末尾，也要避开目录里已存在的同名文件，否则会覆盖别的文章正文
        const taken = await readWechatDirectoryNames(resolveStorageRoot(), news.dir_path)
        const nextSlot = readNextFreeArticleSlot(
            rows.map((row) => row.sort_index),
            taken,
        )
        const slot = await this.createArticleSlot(newsId, news.dir_path, nextSlot)
        const created = { article: this.requireArticleDetail(slot.id) }
        await this.openArticle(created.article.id)
        return created
    }

    /**
     * 打开正文文件：旧文章没有文件或文件被删时，先按当前元信息与库内正文补建再打开。
     * 关键约束：补建只发生在文件缺失时，已有文件一律原样打开，不覆盖编辑器里的改动。
     */
    public async openArticle(id: string): Promise<WechatArticleOpenResult> {
        const article = this.requireArticle(id)
        const filePath = await this.ensureArticleFile(article)
        const uri = buildStorageUri(resolveStorageRoot(), toSafeSegments(filePath, '文章'))
        await openStorageDocument(uri)
        return { opened: true }
    }

    /**
     * 更新文章：来源不变，只改可编辑字段。
     * 关键约束：新内容先写进图文文件再改库——写盘失败时库里仍是上一次能发布的内容；
     * 旧文章（没有文件路径）在首次保存时补建文件，文件名沿用当前标题。
     */
    public async updateArticle(request: WechatArticleUpdateRequest): Promise<WechatArticleUpdateResult> {
        const existing = this.requireArticle(request.id)
        const title = readWechatArticleTitle(request.title)
        if (title.length === 0) {
            throw new Error('文章标题不能为空')
        }
        this.assertBodyLength(request.body)
        const author = readWechatArticleAuthor(request.author) || null
        const digest = readWechatArticleDigest(request.digest) || null
        const coverPath = request.coverPath === undefined ? existing.cover_path : this.readCoverPath(request.coverPath)
        const allowComment = request.allowComment === undefined ? existing.allow_comment : request.allowComment ? 1 : 0
        const initialPath =
            existing.file_path ??
            (await this.allocateArticleFilePath(this.requireIssue(existing.news_id), title, existing.sort_index))
        await this.writeArticleDoc({ filePath: initialPath, title, body: request.body })
        const filePath = await this.renameArticleFile(initialPath, title)
        if (filePath !== initialPath) {
            await focusWechatArticleIfActive(resolveStorageRoot(), initialPath, filePath)
        }
        updateWechatArticle(this.deps.db, {
            id: existing.id,
            title,
            author,
            digest,
            body: request.body,
            bodyHash: contentHash(request.body),
            wordCount: countWords(request.body),
            coverPath,
            allowComment,
            filePath,
        })
        syncWechatNewsArticleCount(this.deps.db, existing.news_id, new Date().toISOString())
        return { article: this.requireArticleDetail(existing.id) }
    }

    /**
     * 只改元信息：标题、作者、摘要、封面与留言开关（工作流面板的文章设置）。
     * 关键约束：正文以图文文件为准，改标题时把文件里的正文原样保留并重写一级标题，
     * 随后让文件名跟随标题；用库内镜像写回会覆盖用户在编辑器里的改动，文件缺失时先按镜像补建；
     * title 缺省表示不改标题，沿用库内值——仪表盘的文章设置只改作者/摘要/留言，
     * 回传列表快照里的旧标题会在并行编辑后把新标题与文件名改回去。
     */
    public async updateArticleMeta(request: WechatArticleMetaRequest): Promise<WechatArticleUpdateResult> {
        const existing = this.requireArticle(request.id)
        const title = request.title === undefined ? existing.title : readWechatArticleTitle(request.title)
        if (title.length === 0) {
            throw new Error('文章标题不能为空')
        }
        const author = readWechatArticleAuthor(request.author) || null
        const digest = readWechatArticleDigest(request.digest) || null
        const coverPath = request.coverPath === undefined ? existing.cover_path : this.readCoverPath(request.coverPath)
        const allowComment = request.allowComment === undefined ? existing.allow_comment : request.allowComment ? 1 : 0
        const currentPath = await this.ensureArticleFile(existing)
        const doc = await readWechatArticleDoc(resolveStorageRoot(), currentPath)
        const body = doc === null ? existing.body : doc.body
        this.assertBodyLength(body)
        await this.writeArticleDoc({ filePath: currentPath, title, body })
        const filePath = await this.renameArticleFile(currentPath, title)
        if (filePath !== currentPath) {
            await focusWechatArticleIfActive(resolveStorageRoot(), currentPath, filePath)
        }
        updateWechatArticle(this.deps.db, {
            id: existing.id,
            title,
            author,
            digest,
            // 正文取文件内容：文件为空时镜像同步清空，与「发布只认文件」保持同一口径
            body,
            bodyHash: contentHash(body),
            wordCount: countWords(body),
            coverPath,
            allowComment,
            filePath,
        })
        syncWechatNewsArticleCount(this.deps.db, existing.news_id, new Date().toISOString())
        return { article: this.requireArticleDetail(existing.id) }
    }

    /**
     * 调整文章顺序：顺序号即素材库图文里的排列顺序，上移/下移只与相邻一篇交换。
     * 关键约束：已上传素材库的图文仍可调序，但改动只落在本地，需重新上传才会同步到素材库；
     * 首项上移、末项下移拒绝，前端虽已置灰，宿主仍需自校验，避免绕过界面直接调用时写出重复序号。
     */
    public async moveArticle(request: WechatArticleMoveRequest): Promise<WechatArticleMoveResult> {
        const article = this.requireArticle(request.id)
        const news = this.requireIssue(article.news_id)
        const articles = listWechatArticles(this.deps.db, news.id)
        const index = articles.findIndex((item) => item.id === article.id)
        if (index < 0) {
            throw new Error('文章已不在该图文，请刷新后重试')
        }
        const target = request.direction === 'up' ? index - 1 : index + 1
        if (target < 0) {
            throw new Error('已经是第一篇，无法上移')
        }
        if (target >= articles.length) {
            throw new Error('已经是最后一篇，无法下移')
        }
        const neighbor = articles[target]
        if (neighbor === undefined) {
            throw new Error('相邻文章不存在，请刷新后重试')
        }
        await this.swapArticleSlots(news, article, neighbor)
        syncWechatNewsArticleCount(this.deps.db, news.id, new Date().toISOString())
        return { moved: true }
    }

    /**
     * 交换两篇文章位的序号与文件名：文件名里的序号是显示顺序的唯一真相源。
     * 关键约束：两阶段重命名（先临时名、再终名），否则序号互换时目标路径正被对方占用；
     * 只改序号前缀与库内 sort_index，正文与标题原样保留。
     */
    private async swapArticleSlots(
        news: WechatNewsRow,
        left: WechatArticleRow,
        right: WechatArticleRow,
    ): Promise<void> {
        swapWechatArticleSortIndex(this.deps.db, left.id, right.id)
        const dirPath = await this.ensureIssueDirectory(news)
        const root = resolveStorageRoot()
        const moves = [
            { row: left, nextSlot: right.sort_index },
            { row: right, nextSlot: left.sort_index },
        ].filter((item) => item.row.file_path !== null && item.row.file_path.length > 0)
        if (moves.length === 0) {
            return
        }
        const stamp = String(Date.now())
        const staged: { id: string; tmp: string; target: string }[] = []
        for (const item of moves) {
            const fromPath = item.row.file_path ?? ''
            const tmp = `${fromPath}.swap-${stamp}`
            await renameWechatArticleDoc(root, fromPath, tmp)
            staged.push({
                id: item.row.id,
                tmp,
                target: `${dirPath}/${buildWechatDocFileName(item.nextSlot, item.row.title)}`,
            })
        }
        for (const item of staged) {
            await renameWechatArticleDoc(root, item.tmp, item.target)
            updateWechatArticleFilePath(this.deps.db, item.id, item.target)
        }
    }

    /**
     * 清空文章位：把正文与元信息快照移入统一回收站，再把该位恢复为未命名模板。
     * 关键约束：文章位数量与序号都不变，只清内容不删记录，否则序号会与文件名脱节；
     * 已是空模板的文章位不产生回收站记录，避免反复删除同一空位堆出无意义条目；
     * 先入回收站再删文件：搬移失败会整条回滚，正文不会出现「既不在位也不在回收站」的状态。
     */
    public async removeArticle(id: string): Promise<WechatArticleRemoveResult> {
        const existing = this.requireArticle(id)
        const news = this.requireIssue(existing.news_id)
        const dirPath = await this.ensureIssueDirectory(news)
        const root = resolveStorageRoot()
        const title = buildWechatDefaultArticleTitle(existing.sort_index)
        const filePath = `${dirPath}/${buildWechatDocFileName(existing.sort_index, title)}`
        const isEmptySlot = isWechatEmptyArticleSlot(
            existing.title,
            existing.body,
            existing.sort_index,
            existing.cover_path !== null,
        )
        if (!isEmptySlot) {
            const sourcePath = existing.file_path
            await this.deps.trash.add({
                kind: 'wechatArticle',
                title: existing.title,
                location: sourcePath ?? dirPath,
                payload: {
                    article: existing,
                    dirPath,
                    fileName: sourcePath === null ? '' : (sourcePath.split('/').pop() ?? ''),
                },
                moveIn: async (dataUri) => {
                    if (sourcePath === null || sourcePath.length === 0) {
                        return
                    }
                    const source = buildStorageUri(root, toSafeSegments(sourcePath, '文章'))
                    if (!(await isPathExisting(source))) {
                        return
                    }
                    await vscode.workspace.fs.createDirectory(dataUri)
                    await vscode.workspace.fs.rename(source, vscode.Uri.joinPath(dataUri, path.basename(sourcePath)), {
                        overwrite: false,
                    })
                },
            })
        }
        if (existing.file_path !== null && existing.file_path.length > 0) {
            await removeWechatArticleDoc(root, existing.file_path)
        }
        await this.writeArticleDoc({ filePath, title, body: '' })
        resetWechatArticleSlot(this.deps.db, { id, title, bodyHash: contentHash(''), filePath })
        syncWechatNewsArticleCount(this.deps.db, existing.news_id, new Date().toISOString())
        return { removed: true }
    }

    /**
     * 选择封面图：宿主弹选择器并返回存储根相对路径，前端不传路径。
     * 关键约束：只接受存储根内的 jpg/png；用户取消返回 null 而不是抛错。
     */
    public async pickCover(): Promise<WechatCoverPickResult> {
        const root = resolveStorageRoot()
        const picked = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            defaultUri: buildStorageUri(root, ['images']),
            filters: { 图片: ['png', 'jpg', 'jpeg'] },
            openLabel: '设为封面',
            title: '选择封面图',
        })
        const [uri] = picked ?? []
        if (uri === undefined) {
            return { path: null }
        }
        const relativePath = path.relative(root.fsPath, uri.fsPath).split(path.sep).join('/')
        if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
            throw new Error('封面图必须在文档保存目录内')
        }
        if (!COVER_EXTENSIONS.has(path.extname(uri.fsPath).toLowerCase())) {
            throw new Error('封面只支持 jpg / png')
        }
        return { path: relativePath }
    }

    /**
     * 读取封面原图：把存储根内的 jpg/png 读成 data URI，供前端在 canvas 里按封面比例裁剪。
     * 关键约束：Webview 里的 asWebviewUri 与页面不同源，直接 drawImage 会污染画布、导出触发 SecurityError，
     * 因此只能内联成 data URI 再裁剪；路径必须落在存储根内且是 jpg/png，体积超限同样拒绝。
     */
    public async readCoverSource(request: WechatCoverSourceRequest): Promise<WechatCoverSourceResult> {
        const root = resolveStorageRoot()
        const uri = path.isAbsolute(request.path)
            ? vscode.Uri.file(request.path)
            : buildStorageUri(root, toSafeSegments(request.path, '封面'))
        const relative = path.relative(root.fsPath, uri.fsPath)
        if (relative.startsWith('..') || path.isAbsolute(relative)) {
            throw new Error('封面图必须在文档保存目录内')
        }
        const mime = COVER_MIME[path.extname(uri.fsPath).toLowerCase()]
        if (mime === undefined) {
            throw new Error('封面只支持 jpg / png')
        }
        let size: number
        try {
            size = (await vscode.workspace.fs.stat(uri)).size
        } catch {
            throw new Error(`封面图已不存在：${request.path}`)
        }
        if (size > WECHAT_COVER_IMAGE_MAX_BYTES) {
            const limit = Math.round(WECHAT_COVER_IMAGE_MAX_BYTES / (1024 * 1024))
            throw new Error(`封面图 ${String(Math.round(size / 1024))}KB，超过 ${String(limit)}MB 上限，请先压缩`)
        }
        const bytes = Buffer.from(await vscode.workspace.fs.readFile(uri))
        return { dataUrl: `data:${mime};base64,${bytes.toString('base64')}` }
    }

    /**
     * 保存裁剪后的封面：前端已按封面比例合成 jpeg/png 的 data URI，宿主只负责落盘与回写。
     * 关键约束：文件名固定为图文目录 images/cover-{文章 id}.jpg，同一篇重复裁剪直接覆盖，
     * 不会堆积孤儿图片；先写文件再改库，写盘失败时列表仍指向上一张可用封面。
     */
    public async saveArticleCover(request: WechatArticleCoverRequest): Promise<WechatArticleUpdateResult> {
        const existing = this.requireArticle(request.id)
        const news = this.requireIssue(existing.news_id)
        const parsed = parseCoverDataUrl(request.dataUrl)
        const dirPath = await this.ensureIssueDirectory(news)
        const fileName = `cover-${existing.id}${parsed.extension}`
        const coverPath = await writeWechatIssueImage(resolveStorageRoot(), dirPath, fileName, parsed.bytes)
        updateWechatArticleCover(this.deps.db, existing.id, coverPath)
        syncWechatNewsArticleCount(this.deps.db, existing.news_id, new Date().toISOString())
        return { article: this.requireArticleDetail(existing.id) }
    }

    /**
     * 从笔记或作品文档导入一篇：宿主弹选择器 → 校验归属 → 回查索引 → 读盘 → 建文章。
     * 关键约束：用户取消返回 imported: false，不视为错误；文档不在索引内时提示先让索引收录，
     * 因为标题与路径都以索引为准，避免读到索引外的任意文件。
     */
    public async importArticle(request: WechatArticleImportRequest): Promise<WechatArticleImportResult> {
        const news = this.requireIssue(request.newsId)
        const moduleDir = SOURCE_MODULE_DIRS[request.sourceKind]
        const root = resolveStorageRoot()
        const picked = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: false,
            defaultUri: buildStorageUri(root, [moduleDir]),
            filters: { Markdown: ['md'] },
            openLabel: '导入到图文',
            title: request.sourceKind === 'note' ? '选择要导入的笔记' : '选择要导入的作品文档',
        })
        const [uri] = picked ?? []
        if (uri === undefined) {
            return { imported: false }
        }

        const relativePath = path.relative(root.fsPath, uri.fsPath).split(path.sep).join('/')
        if (relativePath.startsWith('..') || !relativePath.startsWith(`${moduleDir}/`)) {
            throw new Error(`只能导入 ${moduleDir}/ 目录下的 Markdown 文档`)
        }
        const indexed = findIndexedFile(this.deps.indexDb, relativePath)
        if (indexed === null) {
            throw new Error('该文档尚未被索引收录，请先保存并等待索引完成后重试')
        }

        const content = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8')
        const title = readWechatArticleTitle(parseTitle(content)) || indexed.title
        const normalizedBody = stripLeadingHeading(content).trim()
        if (normalizedBody.length === 0) {
            throw new Error('该文档正文为空，无法导入')
        }
        this.assertBodyLength(normalizedBody)

        /**
         * 复制而不是引用源文档：图文目录里的副本才是可改写的发布稿，
         * 之后在弹窗里的二次编辑只影响副本，源笔记/作品保持原样。
         * 正文引用的本地图片同样复制进图文 images/，并把引用改成相对图文文件的写法，
         * 让副本自包含——源笔记被移动或删除后，图文里的图片仍然可以发布。
         */
        const bodyWithImages = await this.copyBodyImages(news, relativePath, normalizedBody)
        this.assertBodyLength(bodyWithImages)
        const slot = await this.requireEmptyArticleSlot(news.id)
        const id = await this.fillArticleSlot(slot, {
            title,
            body: bodyWithImages,
            author: '',
            digest: '',
            coverPath: null,
            allowComment: 0,
            sourceKind: request.sourceKind,
            sourcePath: relativePath,
        })
        return { imported: true, article: this.requireArticleDetail(id) }
    }

    /**
     * 复制正文图片：把本地图片来源落到图文 images/ 下，返回改写后的正文。
     * 关键约束：外链与 data URI 原样保留（无法也不必落地）；源图不在存储根内或读取失败时保留原写法并记日志，
     * 单张图失败不阻断导入；同一地址在一篇里只处理一次，重复引用共用同一份副本。
     */
    private async copyBodyImages(news: WechatNewsRow, sourceDocPath: string, body: string): Promise<string> {
        const rawUrls = new Set<string>()
        for (const matched of body.matchAll(BODY_IMAGE_PATTERN)) {
            const raw = matched[2]
            if (raw !== undefined) {
                rawUrls.add(raw)
            }
        }
        if (rawUrls.size === 0) {
            return body
        }
        const root = resolveStorageRoot()
        const dirPath = await this.ensureIssueDirectory(news)
        const taken = await readWechatDirectoryNames(root, `${dirPath}/${WECHAT_NEWS_IMAGES_DIR}`)
        const replacements = new Map<string, string>()
        for (const raw of rawUrls) {
            const next = await this.copyBodyImage(root, sourceDocPath, dirPath, taken, raw)
            if (next !== null) {
                replacements.set(raw, next)
            }
        }
        if (replacements.size === 0) {
            return body
        }
        // 逐段拼接而不是整体 replace：replace 的回调不支持 await，这里只做已算好的地址替换
        let result = ''
        let cursor = 0
        for (const matched of body.matchAll(BODY_IMAGE_PATTERN)) {
            const raw = matched[2]
            if (raw === undefined || matched.index === undefined) {
                continue
            }
            const next = replacements.get(raw)
            if (next === undefined) {
                continue
            }
            result += body.slice(cursor, matched.index) + replaceImageUrl(matched[0], raw, next)
            cursor = matched.index + matched[0].length
        }
        return `${result}${body.slice(cursor)}`
    }

    /** 复制单张正文图片：返回新的引用写法（相对图文文件），无法复制时返回 null 交由调用方保留原样 */
    private async copyBodyImage(
        root: vscode.Uri,
        sourceDocPath: string,
        dirPath: string,
        taken: Set<string>,
        raw: string,
    ): Promise<string | null> {
        const sourcePath = this.resolveBodyImageSource(raw, sourceDocPath, root.fsPath)
        if (sourcePath === null) {
            return null
        }
        let bytes: Uint8Array
        try {
            bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(sourcePath))
        } catch {
            logger.warn(`导入时读取图片失败，保留原引用：${sourcePath}`)
            return null
        }
        const fileName = allocateImageName(path.basename(sourcePath), taken)
        try {
            await writeWechatIssueImage(root, dirPath, fileName, bytes)
        } catch (cause) {
            const reason = cause instanceof Error ? cause.message : String(cause)
            logger.warn(`导入时写入图片失败，保留原引用：${fileName}（${reason}）`)
            return null
        }
        const relative = `${WECHAT_NEWS_IMAGES_DIR}/${fileName}`
        // 含空格的地址在 Markdown 里按惯例用尖括号包裹，保持与源文档一致的写法
        return raw.startsWith('<') || /\s/u.test(relative) ? `<${relative}>` : relative
    }

    /**
     * 把正文图片地址解析成磁盘绝对路径：`@zhai/` 与 `/` 开头按存储根解析，其余相对源文档所在目录。
     * 关键约束：外链、data URI 与越出存储根的路径一律返回 null，由调用方保持原写法。
     */
    private resolveBodyImageSource(raw: string, sourceDocPath: string, rootPath: string): string | null {
        const normalized = normalizeImageUrl(raw)
        if (isZhaiPath(normalized)) {
            const relative = readZhaiRelativePath(normalized)
            return relative === null ? null : path.join(rootPath, ...relative.split('/'))
        }
        const location = locateWechatImage(normalized, sourceDocPath, rootPath)
        return location.kind === 'local' ? location.filePath : null
    }

    /** 插入文章并同步图文计数，返回新文章 id */
    private insertArticle(input: {
        newsId: string
        title: string
        author: string
        digest: string
        body: string
        coverPath: string | null
        allowComment: number
        sourceKind: 'manual' | 'note' | 'press'
        sourcePath: string | null
        filePath: string
    }): string {
        const id = `art-${randomUUID().replace(/-/g, '').slice(0, 10)}`
        insertWechatArticle(this.deps.db, {
            id,
            newsId: input.newsId,
            title: input.title,
            author: input.author.length > 0 ? input.author : null,
            digest: input.digest.length > 0 ? input.digest : null,
            body: input.body,
            bodyHash: contentHash(input.body),
            wordCount: countWords(input.body),
            coverPath: input.coverPath,
            allowComment: input.allowComment,
            sourceKind: input.sourceKind,
            sourcePath: input.sourcePath,
            filePath: input.filePath,
        })
        syncWechatNewsArticleCount(this.deps.db, input.newsId, new Date().toISOString())
        return id
    }

    /** 行 → 图文摘要：文章数取实际条数，冗余列仅作校验外的兜底；图文无标题，摘要也不带标题 */
    private toNewsSummary(news: WechatNewsRow, articles: WechatArticleSummary[]): WechatNewsSummary {
        return {
            id: news.id,
            accountId: news.account_id,
            status: readIssueStatus(news.status),
            articleCount: articles.length,
            articles,
            updatedAt: news.updated_at,
            ...(news.scheduled_at === null ? {} : { scheduledAt: news.scheduled_at }),
            ...(news.published_at === null ? {} : { publishedAt: news.published_at }),
            ...(news.article_id === null || news.article_id.length === 0 ? {} : { articleId: news.article_id }),
            ...(news.article_url === null || news.article_url.length === 0 ? {} : { articleUrl: news.article_url }),
            ...(news.error_hint === null ? {} : { errorHint: news.error_hint }),
        }
    }

    /** 校验账号存在：图文挂在账号下，账号被删后不能再建图文 */
    private requireAccount(accountId: string): WechatAccountRow {
        const row = findWechatAccount(this.deps.db, accountId)
        if (row === null) {
            throw new Error('公众号账号不存在，可能已被删除')
        }
        return row
    }

    /** 取图文行，不存在即抛错 */
    private requireIssue(id: string): WechatNewsRow {
        const row = findWechatNews(this.deps.db, id)
        if (row === null) {
            throw new Error('推送图文不存在，可能已被删除')
        }
        return row
    }

    /** 图文显示名：图文没有标题，提示文案统一取首篇文章标题 */
    private readNewsLabel(newsId: string): string {
        const [first] = listWechatArticles(this.deps.db, newsId)
        return first === undefined ? '无文章图文' : first.title
    }

    /** 取文章行，不存在即抛错 */
    private requireArticle(id: string): WechatArticleRow {
        const row = findWechatArticle(this.deps.db, id)
        if (row === null) {
            throw new Error('文章不存在，可能已被删除')
        }
        return row
    }

    /** 取文章详情（含正文），供写操作回传最新快照 */
    private requireArticleDetail(id: string): WechatArticleDetail {
        return toArticleDetail(this.requireArticle(id))
    }

    /** 行 → 详情：有图文文件时用文件正文覆盖镜像，文件缺失或不可读时沿用镜像 */
    private async toArticleDetailFromFile(row: WechatArticleRow): Promise<WechatArticleDetail> {
        const detail = toArticleDetail(row)
        if (row.file_path === null || row.file_path.length === 0) {
            return detail
        }
        const doc = await readWechatArticleDoc(resolveStorageRoot(), row.file_path)
        return doc === null ? detail : { ...detail, body: doc.body }
    }

    /**
     * 规整封面路径：空串视为清除（返回 null），其余只做扩展名与相对形式检查。
     * 关键约束：绝对路径放行，由素材服务在推送时统一做「是否落在存储根内」的最终校验。
     */
    private readCoverPath(value: string | undefined): string | null {
        const trimmed = value?.trim() ?? ''
        if (trimmed.length === 0) {
            return null
        }
        if (!COVER_EXTENSIONS.has(path.extname(trimmed).toLowerCase())) {
            throw new Error('封面只支持 jpg / png')
        }
        return path.isAbsolute(trimmed) ? trimmed : trimmed.replace(/^\.\//, '')
    }

    /** 校验正文长度：超出公众号编辑器上限时提前阻断，避免推送阶段才发现 */
    private assertBodyLength(body: string): void {
        if (body.length > WECHAT_ARTICLE_BODY_MAX) {
            throw new Error(
                `正文 ${String(body.length)} 字，超过公众号 ${String(WECHAT_ARTICLE_BODY_MAX)} 字上限，请精简后再导入`,
            )
        }
    }

    /**
     * 取图文目录：旧图文（建库时还没有目录）按创建时间补建并回写，
     * 保证同一图文的所有正文文件始终落在同一个目录里。
     */
    private async ensureIssueDirectory(news: WechatNewsRow): Promise<string> {
        if (news.dir_path !== null && news.dir_path.length > 0) {
            return news.dir_path
        }
        const createdAt = new Date(news.updated_at)
        const now = Number.isNaN(createdAt.getTime()) ? new Date() : createdAt
        const dirPath = await createWechatNewsDirectory(resolveStorageRoot(), now)
        updateWechatNewsDirPath(this.deps.db, news.id, dirPath)
        return dirPath
    }

    /**
     * 新建图文只落盘第 1 个文章位：标题取「未命名文章1」，文件与记录同时写入。
     * 关键约束：先写文件再插库，任一步失败会让整个新建失败，不留下半套文章位；
     * 其余文章位由 requireEmptyArticleSlot 按需要创建，不在新建时预建满 8 位。
     */
    private async initializeArticleSlots(newsId: string, dirPath: string): Promise<WechatArticleRow[]> {
        return [await this.createArticleSlot(newsId, dirPath, 1)]
    }

    /**
     * 按指定序号创建文章位：路径拼当前图文目录 + 序号标题。
     * 关键约束：写入前必须确认目标文件不存在——同名文件属于另一篇文章或历史副本，
     * 直接覆盖会让那篇文章变成这个新标题的空文，表现为「文章串到其他图文」，故显式阻断。
     */
    private async createArticleSlot(newsId: string, dirPath: string, slot: number): Promise<WechatArticleRow> {
        const title = buildWechatDefaultArticleTitle(slot)
        const filePath = `${dirPath}/${buildWechatDocFileName(slot, title)}`
        const target = buildStorageUri(resolveStorageRoot(), toSafeSegments(filePath, '文章'))
        if (await isPathExisting(target)) {
            throw new Error(`图文内已存在同名文章文件：${filePath}，请先整理图文目录后再添加`)
        }
        await this.writeArticleDoc({ filePath, title, body: '' })
        const id = `art-${randomUUID().replace(/-/g, '').slice(0, 10)}`
        insertWechatArticle(this.deps.db, {
            id,
            newsId,
            sortIndex: slot,
            title,
            author: null,
            digest: null,
            body: '',
            bodyHash: contentHash(''),
            wordCount: 0,
            coverPath: null,
            allowComment: 0,
            sourceKind: 'manual',
            sourcePath: null,
            filePath,
        })
        const row = findWechatArticle(this.deps.db, id)
        if (row === null) {
            throw new Error('文章位创建后未能读取，请重试')
        }
        syncWechatNewsArticleCount(this.deps.db, newsId, new Date().toISOString())
        return row
    }

    /** 找第一个空文章位：标题仍是模板、正文为空且没有封面 */
    private findEmptyArticleSlot(newsId: string): WechatArticleRow | null {
        const rows = listWechatArticles(this.deps.db, newsId)
        const found = rows.find((row) =>
            isWechatEmptyArticleSlot(row.title, row.body, row.sort_index, row.cover_path !== null),
        )
        return found ?? null
    }

    /**
     * 取可用文章位：优先复用空位，没有空位时在群发上限内新建下一位。
     * 关键约束：达到 8 位仍无空位时明确报错，不静默丢弃用户输入。
     */
    private async requireEmptyArticleSlot(newsId: string): Promise<WechatArticleRow> {
        const empty = this.findEmptyArticleSlot(newsId)
        if (empty !== null) {
            return empty
        }
        const rows = listWechatArticles(this.deps.db, newsId)
        if (rows.length >= WECHAT_ARTICLE_SLOT_COUNT) {
            throw new Error(`图文内 ${String(WECHAT_ARTICLE_SLOT_COUNT)} 个文章位已满，请先清空一篇再添加`)
        }
        const news = this.requireIssue(newsId)
        if (news.dir_path === null) {
            throw new Error('图文目录不存在，无法添加文章')
        }
        const taken = await readWechatDirectoryNames(resolveStorageRoot(), news.dir_path)
        const nextSlot = readNextFreeArticleSlot(
            rows.map((row) => row.sort_index),
            taken,
        )
        return this.createArticleSlot(newsId, news.dir_path, nextSlot)
    }

    /**
     * 填充空文章位：重建 `序号-标题.md` 文件并更新记录，序号与记录身份不变。
     * 关键约束：旧模板文件先删除再写，避免目录里残留同序号的两份文件；
     * 正文与元信息整体覆盖（含来源），避免上一篇的封面或摘要残留。
     */
    private async fillArticleSlot(
        slot: WechatArticleRow,
        input: {
            title: string
            body: string
            author: string
            digest: string
            coverPath: string | null
            allowComment: number
            sourceKind: 'manual' | 'note' | 'press'
            sourcePath: string | null
        },
    ): Promise<string> {
        const news = this.requireIssue(slot.news_id)
        const dirPath = await this.ensureIssueDirectory(news)
        const root = resolveStorageRoot()
        if (slot.file_path !== null && slot.file_path.length > 0) {
            await removeWechatArticleDoc(root, slot.file_path)
        }
        const filePath = `${dirPath}/${buildWechatDocFileName(slot.sort_index, input.title)}`
        await this.writeArticleDoc({ filePath, title: input.title, body: input.body })
        updateWechatArticle(this.deps.db, {
            id: slot.id,
            title: input.title,
            author: input.author.length > 0 ? input.author : null,
            digest: input.digest.length > 0 ? input.digest : null,
            body: input.body,
            bodyHash: contentHash(input.body),
            wordCount: countWords(input.body),
            coverPath: input.coverPath,
            allowComment: input.allowComment,
            filePath,
        })
        syncWechatNewsArticleCount(this.deps.db, slot.news_id, new Date().toISOString())
        return slot.id
    }

    /** 分配文章文件路径：按文章位序号生成 `序号-标题.md`，序号已占用时顺延 */
    private async allocateArticleFilePath(news: WechatNewsRow, title: string, slot: number): Promise<string> {
        const root = resolveStorageRoot()
        const dirPath = await this.ensureIssueDirectory(news)
        const taken = await readWechatDirectoryNames(root, dirPath)
        return `${dirPath}/${buildFreeSlotFileName(slot, title, taken)}`
    }

    /** 行 → 落盘字段：文件只有标题与正文，元信息留在库里 */
    private toDocInput(row: WechatArticleRow): { title: string; body: string } {
        return { title: row.title, body: row.body }
    }

    /**
     * 确保正文文件存在：旧文章没有路径或文件被删时按当前元信息补建并回写路径。
     * 关键约束：文件已存在时原样返回，绝不覆盖——用户可能正在编辑器里改它。
     */
    private async ensureArticleFile(article: WechatArticleRow): Promise<string> {
        const root = resolveStorageRoot()
        if (article.file_path !== null && article.file_path.length > 0) {
            const existing = await readWechatArticleDoc(root, article.file_path)
            if (existing !== null) {
                return article.file_path
            }
            await this.writeArticleDoc({ ...this.toDocInput(article), filePath: article.file_path })
            return article.file_path
        }
        const filePath = await this.allocateArticleFilePath(
            this.requireIssue(article.news_id),
            article.title,
            article.sort_index,
        )
        await this.writeArticleDoc({ ...this.toDocInput(article), filePath })
        updateWechatArticleFilePath(this.deps.db, article.id, filePath)
        return filePath
    }

    /** 落盘正文：文件只有一级标题与正文（与笔记同构），写盘失败直接抛错由调用方中止入库 */
    private async writeArticleDoc(input: { filePath: string; title: string; body: string }): Promise<void> {
        await writeWechatArticleDoc(
            resolveStorageRoot(),
            input.filePath,
            buildWechatArticleContent(input.title, input.body),
        )
    }

    /**
     * 让文件名跟随标题：保留原文章位序号，只替换标题部分。
     * 关键约束：序号是显示顺序的唯一真相源，改名不得改变它；
     * 解析不出序号的文件不是文章位文件，原样返回，避免把无关文件拉进命名体系。
     */
    private async renameArticleFile(filePath: string, title: string): Promise<string> {
        const separator = filePath.lastIndexOf('/')
        if (separator <= 0) {
            return filePath
        }
        const root = resolveStorageRoot()
        const dirPath = filePath.slice(0, separator)
        const currentName = filePath.slice(separator + 1)
        const slot = readWechatDocSlot(currentName)
        if (slot === null) {
            return filePath
        }
        const fileName = buildWechatDocFileName(slot, title)
        if (fileName.toLowerCase() === currentName.toLowerCase()) {
            return filePath
        }
        const targetPath = `${dirPath}/${fileName}`
        await renameWechatArticleDoc(root, filePath, targetPath)
        return targetPath
    }

    /** 删除图文目录：库已删，目录删不掉只记日志，不影响后续操作 */
    private async removeIssueDirectory(news: WechatNewsRow): Promise<void> {
        if (news.dir_path === null || news.dir_path.length === 0) {
            return
        }
        await removeWechatNewsDirectory(resolveStorageRoot(), news.dir_path)
    }
}
