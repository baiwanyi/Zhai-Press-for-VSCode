/**
 * 作品文档模板：README、大纲、角色设定与设定分组文档的初始内容。
 * 复用约定：文档名取 project.constants，默认章节/卷名取 project.naming。
 * 关键约束：大纲段落标题必须与 workspaceWriter 的落点表、Webview 解析端关键词完全一致。
 */
import type { PressAudience } from '@shared/types/press'
import {
    PROJECT_CHAPTER_DIR,
    PROJECT_FACTION_DOC_NAME,
    PROJECT_ITEM_DOC_NAME,
    PROJECT_PLACE_DOC_NAME,
    PROJECT_POWER_DOC_NAME,
    PROJECT_README_NAME,
    PROJECT_WORLD_DOC_NAME,
} from './project.constants'
import { DEFAULT_CHAPTER_TITLE, DEFAULT_VOLUME_NAME } from './project.naming'

/** 骨架文档：relativePath 相对作品目录，content 为落盘全文 */
export interface ProjectSkeletonFile {
    relativePath: string
    content: string
}

/** 作品根文档：目标读者与目标字数写进正文的「作品设定」段，正文留给用户补背景与风格 */
export function buildReadmeContent(name: string, audience: PressAudience): string {
    return [
        `# ${name}`,
        '',
        '## 简介',
        '',
        '## 写作风格',
        '',
        '## 作品设定',
        '',
        '### 目标读者',
        '',
        audience,
        '',
        '### 目标字数',
        '',
        '0',
        '',
    ].join('\n')
}

/**
 * 大纲骨架：结构纲三阶段（激励事件 / 中点 / 高潮）、卷纲与章节内容两分区、伏笔线索与主线一次铺开。
 * 关键约束：段落标题必须与 workspaceWriter 的落点表、Webview 解析端的段落关键词完全一致，
 * 改名会让回写落到新段落、旧内容留在原地，表现为「保存后大纲消失」；
 * 卷在两段里各写一次三级标题（`### 第N卷`），卷序与作品列表的默认卷目录（01-默认卷）同一序号，
 * 首章与骨架里的章节文件一一对应（第1章 未命名章节），打开大纲即有可编辑的卷纲与章纲；
 * 故事核、人物纲、设定纲、节奏情绪与时间线都不铺段落——故事核与设定由作品设定承载，
 * 人物由角色设定（人物卡）承载，节奏类型写在章块里，时间线需要时由作者自行加段。
 */
function buildOutlineContent(): string {
    return [
        '# 大纲',
        '',
        '## 结构纲',
        '',
        '### 激励事件',
        '',
        '- 类型：激励事件',
        '- 卷位：',
        '- 叙事作用：打破平衡',
        '- 事件：',
        '- 主角变化：',
        '',
        '### 中点',
        '',
        '- 类型：中点',
        '- 卷位：',
        '- 叙事作用：赌注升级',
        '- 事件：',
        '- 主角变化：',
        '',
        '### 高潮',
        '',
        '- 类型：高潮',
        '- 卷位：',
        '- 叙事作用：迫使选择',
        '- 事件：',
        '- 主角变化：',
        '',
        '## 卷纲',
        '',
        `### ${DEFAULT_VOLUME_NAME}`,
        '',
        '#### 预计章节数',
        '',
        '1',
        '',
        '#### 核心事件',
        '',
        '本卷核心事件：主角要得到什么，谁 / 什么在阻碍，代价是什么',
        '',
        '#### 主要情节',
        '',
        '- 因为 A，所以 B，但 C 导致 D。',
        '',
        '#### 关键转折',
        '',
        '- 关键转折：意料之外但合理的变化',
        '',
        '#### 卷末结果',
        '',
        '卷末结果：目标达成 / 失败 / 付出的代价，以及留下的新问题',
        '',
        '## 章节内容',
        '',
        `### ${DEFAULT_VOLUME_NAME}`,
        '',
        // 卷名与章名只写纯名称：卷序与章序由块的位置决定，界面上再补编号
        `#### ${DEFAULT_CHAPTER_TITLE}`,
        '',
        '- 状态：待写',
        '- POV：主角',
        '- 目标：本章目标：他此刻想得到什么',
        '- 阻碍：阻碍：谁 / 什么阻止他',
        '- 转折：转折：意料之外但合理的变化',
        '- 结果：结果：达成 / 失败 / 代价',
        '- 情绪：情绪：紧张 / 爽 / 疑 / 悲',
        '- 钩子：suspense',
        '- 节奏：setup',
        '- 张力：3',
        '- 字数：0/0',
        '- 地点：',
        '',
        '##### 计划梗概',
        '',
        '本章梗概：一句话说清这一章发生了什么',
        '',
        '##### 节拍',
        '',
        '- [ ] 主角因「开端」被卷入新的阻碍',
        '- [ ] 推进过程中暴露一条新线索',
        '',
        '## 伏笔线索',
        '',
        '## 主线',
        '',
    ].join('\n')
}

/**
 * 生成作品级文档：README、大纲、角色设定、设定，以及设定页按标签页拆分的
 * 世界观、金手指与势力 / 地点 / 物品三份条目文档。
 * 新建作品与导入作品共用同一份内容来源，避免两处模板分叉；不含任何章节文件。
 */
export function buildProjectDocuments(name: string, audience: PressAudience): ProjectSkeletonFile[] {
    return [
        { relativePath: PROJECT_README_NAME, content: buildReadmeContent(name, audience) },
        { relativePath: '大纲.md', content: buildOutlineContent() },
        {
            relativePath: '角色设定.md',
            content:
                '# 角色设定\n\n> 每个角色以二级标题起条，字段按三级分组（身份档案 / 外貌形象 / 性格与能力 / 背景与关系）与四级标题承载，便于以 [[角色设定#角色名]] 引用。\n',
        },
        { relativePath: '设定.md', content: '# 设定\n\n## 世界观\n\n## 地理\n\n## 组织势力\n' },
        // 分组文档只留一级标题：设定页首次保存时才由 writer 追加「提取设定」段落
        { relativePath: PROJECT_WORLD_DOC_NAME, content: '# 世界观\n' },
        { relativePath: PROJECT_POWER_DOC_NAME, content: '# 金手指\n' },
        // 条目文档：一级标题是文件抬头，每个条目以二级标题起条，块内字段用三级标题，逐块合并时按二级标题匹配
        {
            relativePath: PROJECT_FACTION_DOC_NAME,
            content: '# 势力\n\n> 每个势力以二级标题起条，字段用三级标题承载，便于以 [[势力#势力名]] 引用。\n',
        },
        {
            relativePath: PROJECT_PLACE_DOC_NAME,
            content: '# 地点\n\n> 每个地点以二级标题起条，字段用三级标题承载，便于以 [[地点#地点名]] 引用。\n',
        },
        {
            relativePath: PROJECT_ITEM_DOC_NAME,
            content: '# 物品\n\n> 每个物品以二级标题起条，字段用三级标题承载，便于以 [[物品#物品名]] 引用。\n',
        },
    ]
}

/** 重新导出章节目录名，供骨架模块拼装默认首章路径 */
export { PROJECT_CHAPTER_DIR }
