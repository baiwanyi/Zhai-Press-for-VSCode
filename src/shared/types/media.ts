/**
 * 媒体库契约：媒体条目、引用关系、年月聚合与各协议的出入参模型。
 * 复用约定：条目分类沿用 ./press 的 PressLoreKind，基址目录与标识/路径校验见 ./mediaPath，
 * 出图参数的比例与画风直接取 ./imageRatio、./imageStyle 的白名单类型，不另立字符串口径；
 * 条目 id 即文件名主干，前端只持有 id，落盘路径由宿主查表得出。
 * 关键约束：语义不进文件名，出处（作品 / 角色 / 条目）写入后不再改写，引用为一行一条、天然一对多；
 * 手工放入的图片允许不符合命名规范，但路径必须落在 images/{YYYYMM}/ 下。
 */
import type { ImageRatio } from './imageRatio'
import type { PortraitStyle } from './imageStyle'
import type { PressLoreKind } from './press'

/** 媒体来源作用域：作品、笔记、公众号与通用 */
export type MediaScope = 'press' | 'note' | 'wechat' | 'general'

/**
 * 入库方式：出图产出，或用户主动上传（含手工放入后由扫描补录）。
 * 历史值 import / migrate 在索引升级时统一折算为 upload，筛选只有这两档。
 */
export type MediaOrigin = 'generate' | 'upload'

/**
 * 条目分类：仅用于展示标签，不参与筛选。
 * 角色图、设定图、普通图与无法判定的图片（手工放入）四种。
 */
export type MediaKind = 'portrait' | 'lore' | 'photo' | 'unknown'

/** 引用方类型：三类封面 + 四类正文文档（章节 / 笔记 / 公众号文章 / 根外文档） */
export type MediaRefType =
    'press_cover' | 'character_cover' | 'lore_cover' | 'chapter' | 'note' | 'article' | 'external'

/** 引用路径的定位基准：存储根相对路径或绝对路径（存储根外的文档） */
export type MediaRefScope = 'storage' | 'absolute'

/**
 * 媒体条目：一次列举返回 webview 可直接渲染的最小集合。
 * usageCount 为引用条数，出处处字段为生成时的快照，对象被删除后依旧保留。
 */
export interface MediaItem {
    /** 媒体 id：文件名主干 */
    id: string
    /** 相对存储根的路径：images/202610/20261029153045aB3xK9.png */
    path: string
    /** webview 可访问的完整 URL，仅本次会话有效 */
    url: string
    ext: string
    byteSize: number
    /** 年月：YYYY-MM，本地时区 */
    month: string
    createdAt: string
    scope: MediaScope
    origin: MediaOrigin
    kind: MediaKind
    /** 出处：所属作品相对路径 press/{作品名} */
    pressPath: string | null
    pressName: string | null
    characterId: string | null
    characterName: string | null
    loreKind: PressLoreKind | null
    loreId: string | null
    loreName: string | null
    /** 引用条数：一行一条，同一文档内多次引用同一张图只算一条 */
    usageCount: number
    /** 索引有记录但磁盘文件已不在 */
    missing: boolean
    /**
     * 出图参数：来源是同目录 images/{YYYYMM}/settings.json，只有详情接口回传真实值，列表接口一律为 null。
     * 提示词体积可达数 KB，全量列举时带上会让列表消息膨胀数倍；索引库不再保存这四项；
     * 比例与画风已在读取时收窄到白名单，非法记录不会流到这里。
     */
    prompt: string | null
    ratio: ImageRatio | null
    style: PortraitStyle | null
    enhancedFrom: string | null
}

/** 引用条目：详情面板按类型分组展示 */
export interface MediaUsageItem {
    refType: MediaRefType
    refPath: string
    refScope: MediaRefScope
    refId: string | null
    refTitle: string | null
    refAnchor: string | null
    seenAt: string
}

/** 年月聚合：下拉选项与分组头共用 */
export interface MediaMonthCount {
    /** YYYY-MM */
    month: string
    count: number
}

/** 列举结果：默认全量按月分组，前端按组懒挂载 */
export interface MediaListResult {
    items: MediaItem[]
    months: MediaMonthCount[]
    total: number
}

/** 关联归属类型：作品、具体笔记、公众号图文与存储根外文档 */
export type MediaOwnerType = 'press' | 'note' | 'wechat' | 'external'

/**
 * 关联归属：同一作品下的章节与封面合并成一条，笔记精确到某一篇，公众号精确到某一图文。
 * refs 为该归属下的具体引用行，供详情面板展开到章节 / 文章。
 */
export interface MediaOwner {
    type: MediaOwnerType
    /** 归属标识：press/{作品名} · notes/{YYYYMM}/{文件}.md · wechat/{appid}/post/{图文} */
    id: string
    /** 展示名：作品名 · 笔记标题 · 图文目录名 */
    label: string
    /** 该归属下的引用行数 */
    refCount: number
    refs: MediaUsageItem[]
}

/** 详情结果：条目本身 + 全部引用（平铺与按归属分组两种形态） */
export interface MediaDetailResult {
    item: MediaItem
    usages: MediaUsageItem[]
    /** 按归属聚合后的引用：前端据此展示「作品《X》/ 笔记《Y》/ 公众号图文 Z」 */
    owners: MediaOwner[]
}

/** 删除单条结果：usages 回传被清掉的引用，供前端提示 */
export interface MediaDeleteResult {
    removed: boolean
    usages: MediaUsageItem[]
    /** 删除后作品封面回退到的 id；非作品封面时为 null */
    coverSelectedId: string | null
    /**
     * 角色封面回退：键为角色 id，值为该角色剩余最新一张图的 id（null 表示已无图）。
     * 只在被删图是该角色出处图时出现——人物卡封面字段由前端写回，宿主只给候选。
     */
    characterCoverFallbacks: Record<string, string | null>
    /** 条目封面回退：语义与角色一致，键为条目 id */
    loreCoverFallbacks: Record<string, string | null>
}

/** 批量删除结果：逐条回执 + 最新年月聚合 */
export interface MediaBatchDeleteResult {
    removals: { id: string; removed: boolean }[]
    months: MediaMonthCount[]
    total: number
}

/** 设为作品封面结果 */
export interface MediaSetCoverResult {
    coverSelectedId: string | null
}

/** 插入到编辑器结果：reason 区分无光标、未保存、非 Markdown 与写入失败 */
export interface MediaInsertResult {
    inserted: boolean
    reason?: 'no-editor' | 'unsaved' | 'not-markdown' | 'failed'
    /** 写入正文的图片引用：形如 @zhai/images/{YYYYMM}/{id}.png */
    refPath?: string
    /** true 表示该文档已引用过同一张图，本次未重复插入 */
    duplicated?: boolean
}

/** 复制到剪贴板结果 */
export interface MediaCopyResult {
    copied: boolean
    reason?: 'unsupported' | 'failed'
}

/** 对账结果：补录、标记丢失与路径纠正的数量 */
export interface MediaRescanResult {
    /** true 表示落在节流窗口内，本次没有真正扫描，前端不必刷新列表 */
    skipped: boolean
    indexed: number
    missing: number
    corrected: number
    stale: number
}
