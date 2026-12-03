/**
 * 作品文档与目录命名常量：骨架生成、导入、工作台与宿主落盘共用同一份口径。
 * 关键约束：文档名与目录名改动会让索引库路径和回写落点一起漂移，不能在单个模块里私自改名。
 */

/** 作品根文档名：作品被打开时的落点，同时承载背景与风格设定 */
export const PROJECT_README_NAME = 'README.md'

/** 世界观文档名：设定页世界观分组手动保存的落点 */
export const PROJECT_WORLD_DOC_NAME = '世界观.md'

/** 金手指文档名：设定页金手指分组手动保存的落点 */
export const PROJECT_POWER_DOC_NAME = '金手指.md'

/** 势力文档名：设定页势力分段的条目落点，每个势力以二级标题起条 */
export const PROJECT_FACTION_DOC_NAME = '势力.md'

/** 地点文档名：设定页地点分段的条目落点 */
export const PROJECT_PLACE_DOC_NAME = '地点.md'

/** 物品文档名：设定页物品分段的条目落点 */
export const PROJECT_ITEM_DOC_NAME = '物品.md'

/** 章节目录名：其下的文档计入章节数，新建作品与新增章节统一写在这里 */
export const PROJECT_CHAPTER_DIR = 'Chapters'

/** 旧版章节目录名：早期版本用 `Chapter`，读取须兼容、写入前先整体迁移 */
export const LEGACY_PROJECT_CHAPTER_DIR = 'Chapter'

/** 章节目录的两种写法：路径第三段命中任一即视为章节，兼容尚未迁移的旧作品 */
export const CHAPTER_DIR_NAMES: readonly string[] = [PROJECT_CHAPTER_DIR, LEGACY_PROJECT_CHAPTER_DIR]

/** 作品名字符数上限：兼顾侧栏展示与文件系统路径长度 */
export const MAX_PROJECT_NAME_LENGTH = 60
