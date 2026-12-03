# 宅写作 VSCode 插件

一款面向「写小说 + 写代码」的 VSCode 插件：**Markdown 做主存储，SQLite 只做缓存索引**，让用户在原生编辑器里享受 Git 版本管理与多光标写作，插件在后台提供 AI 辅助、全文检索、写作管理与内容发布能力。

## 技术栈

- **前端**：React 19 + TypeScript 7
- **UI**：Tailwind CSS 4 + Shadcn/UI + Lucide Icons
- **数据库**：SQLite (Drizzle ORM)
- **宿主**：VSCode Extension API（Webview 侧边栏 + FileSystemWatcher + SecretStorage）
- **AI**：CodeBuddy 通道（`@tencent-ai/agent-sdk`，流式，模型可在 AI 面板模型菜单中选择或自定义）

## 文档索引

| 文档 | 说明 |
|------|------|
| [docs/development.md](docs/development.md) | 开发指南：工程结构、命令、编码与安全规范 |
| [docs/roadmap.md](docs/roadmap.md) | 产品路线图：当前版本能力与演进原则 |
| [docs/modules/common.md](docs/modules/common.md) | 通用：存储架构、增量索引、FTS5 检索、配置与密钥、消息协议 |
| [docs/modules/ai-chat.md](docs/modules/ai-chat.md) | AI Chat：写作 / 对话双模式、diff 逐段接受、`@` 上下文、流式协议 |
| [docs/modules/notes.md](docs/modules/notes.md) | 笔记：目录笔记本、双向链接、修订快照、模板与网页剪藏 |
| [docs/modules/press.md](docs/modules/press.md) | 小说写作（Press）：作品-卷-章结构、设定、大纲、AI 副驾、伏笔、快照与导出 |
| [docs/modules/proofread.md](docs/modules/proofread.md) | 校对：本地规则与朱雀语义检测、词库维护 |
| [docs/modules/imagegen.md](docs/modules/imagegen.md) | 生图：提示词、画风、比例与生成链路 |
| [docs/modules/media.md](docs/modules/media.md) | 媒体：图片库、命名与参数 |
| [docs/modules/stock.md](docs/modules/stock.md) | 素材：资料管理与统计 |
| [docs/modules/weibo.md](docs/modules/weibo.md) | 微博浏览器：网页端同源 ajax 的时间线 / 热门 / 热搜浏览与互动 |
| [docs/modules/wechat.md](docs/modules/wechat.md) | 微信公众号：经云端中转的素材、草稿、菜单、粉丝、统计与发布 |
| [docs/modules/dashboard.md](docs/modules/dashboard.md) | 仪表盘：视图组合与统计卡片 |
| [CloudBaseONE](https://github.com/baiwanyi/CloudBaseONE) | 微信公众号 API 云开发服务器（独立仓库）：云函数、网关、安全设计与默认函数同步 |

## 功能需求

### 通用

> 详细设计：[docs/modules/common.md](docs/modules/common.md)

- SQLite 仅做缓存，Markdown 做主存储
    - Markdown（主存储）：正文、章节标题、角色设定、大纲，用户直接用 VSCode 打开编辑，享受 Git 版本管理、多光标与沉浸式写作
    - SQLite（缓存索引）：只存元数据（文件路径、标题、字数、标签、角色、摘要、mtime），**不存正文全文**，随时可删库重建
    - 增量同步：`createFileSystemWatcher('**/*.md')` 监听增 / 改 / 删，防抖 500ms 后 `INSERT OR REPLACE`；批量变更（如 Git Pull）走队列批处理，避免卡顿
    - 全量重建：激活时检测索引库缺失、或用户手动执行「重建索引」命令时全量扫描；100 章节 / 50MB 全量索引 < 3s
    - 索引库存放于 `workspaceStorage`，不参与用户 Git 同步

- 检索与跳转
    - 全文检索：SQLite FTS5（含中文分词），支持 `tag:标签` / `notebook:笔记本` / `created:>2026-01-01` 限定语法
    - 全局搜索：`Ctrl+K` 一次检索笔记 / 章节 / 书籍 / 媒体，结果按模块分组、关键词高亮、回车直达
    - 搜索历史：保留最近 20 条，支持快速重搜

- 配置与密钥
    - AI API Key 存放于 VSCode `SecretStorage`，前端脱敏显示（`••••••••`），禁止明文写入 `settings.json` 或仓库
    - 配置项：模型、上下文长度、最大生成长度、存储目录、自动保存间隔
    - 分级限流：AI 请求与目录扫描类操作单独限流，避免额度刷爆与磁盘 I/O 打满

- 交互承载
    - 侧边栏容器（笔记 / 写作 / 阅读 / 知识库）+ Webview 面板 + 命令面板（`Zhai: ...`）
    - 状态栏：索引状态、当前 AI 模型、今日 Token 用量、保存状态
    - 统一快捷键映射表，与 VSCode 默认键位不冲突

- 数据安全
    - 删除进回收站，可配置保留天数（默认 30 天），超期自动清理
    - Markdown 文件本身即备份，索引库可一键重建；每日首次启动自动备份配置与索引

### AI Chat

> 详细设计：[docs/modules/ai-chat.md](docs/modules/ai-chat.md)

- 模式选择：写作 / 对话
- 写作模式：对话框输入提示词命令，直接对编辑区内容进行修改和生成
    - 生成内容以「淡蓝斜体」插入，支持接受 / 拒绝 / 重新生成
    - 改动以 diff 视图呈现，支持逐段（hunk 级）接受
    - 选中文本后触发润色 / 扩写 / 缩写 / 翻译，`Alt+Enter` 续写
- 对话模式：对话结果在侧边栏里显示
    - 会话管理：新建 / 重命名 / 删除，会话可关联到具体笔记或章节
    - SSE 流式输出，首字 < 500ms；`AbortController` 可中途取消
    - 展示通道回传的思维链，消息状态 pending → streaming → completed/failed
    - Token 与费用记录，按日 / 月统计，超阈值提醒
- @添加下文（`@` 上下文提及）
    - 支持 `@当前文件` `@选中内容` `@笔记标题` `@章节` `@最近N章` `@角色名` `@图库图片` `@网页链接`
    - 上下文检索走 SQLite 索引（先按 mtime / 角色提及定位章节，再按需读取对应 `.md` 文件），既省 Token 又保证 AI 不丢前文
- 上下文参数面板：前文范围 500–4000 token、最大生成长度、CodeBuddy 模型切换（含自定义模型 id）、设定自动注入开关

### 笔记

> 详细设计：[docs/modules/notes.md](docs/modules/notes.md)

- 组织：以 `notes/YYYYMM/UUID.md` 为笔记（年月目录 + 32 位十六进制 UUID，设想④）；标签系统（Frontmatter `tags` 或正文 `#标签`）；笔记置顶
- 编辑：Markdown 所见即所得（复用 VSCode 原生编辑器 + 预览），5 秒防抖自动保存，切换 / 关闭时强制保存
- 双向链接：`[[笔记标题]]` 输入自动补全，出链 / 入链面板、引用计数、关系图谱可视化
- 版本历史：本地修订记录，差异对比 + 一键恢复，至少保留 30 个历史版本
- 检索：FTS5 全文搜索 + 结果高亮 + 高级限定语法
- 素材采集
    - 图片粘贴 / 拖拽自动落盘为相对路径附件
    - 网页剪藏：截图 OCR（Tesseract `chi_sim+eng`）/ 选中文本 / 整页采集（Readability + Turndown），统一 Markdown 模板并附来源 URL 与采集时间
- 模板系统：会议记录 / 读书笔记 / 周报，支持用户自定义保存模板
- 视图：列表 / 看板（按标签列，拖拽移动）/ 日历（按创建更新时间）
- AI 增强：摘要生成、改写 / 扩写 / 缩写 / 翻译、批量标签建议

### 小说写作（Press）

> 详细设计：[docs/modules/press.md](docs/modules/press.md)

- 结构：作品 → 卷 → 章两级树，对应目录 `press/【小说名】/README.md` + `Chapter/01-章节名.md`（分卷 `Chapter/01-卷名/`）；设定以扁平独立文档（角色设定.md / 大纲.md / 设定.md）承载（设想⑤⑥）
- 章节文档体：每章含本章介绍、出场角色及 `[[角色设定#名]]` 链接、金手指设定（设想⑦）
- 拖拽排序（跨卷 / 卷内）、分章与合并、状态徽章（草稿 / 待修改 / 待发布 / 已发布）
- 编辑器：MDX 编辑器，章节元信息（标题 / 状态 / 写作便签 / 关联角色 / 字数目标）、多标签页、专注模式、主题（亮色 / 暗色 / 墨绿 / 暖黄）
- AI 副驾：续写、润色改写、对话生成、描写展开、大纲生成、智能校对、AI 写评、情感 / 节奏分析、AI 智能起名、自定义指令
- 角色管理：角色卡（基础信息 / 外貌 / 性格 / 背景 / 能力）、关系图谱、标签分组（主角 / 反派 / 配角 / 龙套）、出场统计
- 世界观设定：地理 / 组织势力 / 时间线 / 种族 / 文化宗教 / 魔法科技 六类
- 大纲管理：树形 / 卡片 / 时间线三视图，章节摘要内联编辑，AI 辅助生成卷-章结构
- 伏笔与情节线：伏笔 CRUD + 状态（未回收 / 已回收 / 已废弃）+ 待回收预警看板；多情节线（主线 / 感情线 / 暗线 / 支线）并行并关联章节
- 版本快照：手动 / 自动快照，diff 对比，一键恢复，自动清理超期快照
- 统计与激励：日 / 周写作目标进度、连更天数、创作热力图、写作日历、番茄钟（25 分钟写作 + 5 分钟休息）
- 导入导出：导入 .md / .docx / .txt；导出 .md / .docx / EPUB / PDF，支持单章 / 多章 / 整部

### 微博浏览器

> 详细设计：[docs/modules/weibo.md](docs/modules/weibo.md)
> 采用微博网页端同源 ajax 协议与登录态 Cookie 鉴权，不依赖开放平台 OAuth2。

- 浏览：首页时间线、热门、热搜与话题，瀑布流布局与媒体懒加载
- 互动：评论、回复、点赞、转发与发布，失败不重试、由用户手动重发
- 媒体归档：图片 / 视频直链下载，按统一规范命名落盘
- 凭证：仅保存网页登录 Cookie，历史 AppSecret 字段已清理

### 微信公众号

> 详细设计：[docs/modules/wechat.md](docs/modules/wechat.md)
> 客户端不直连微信开放平台、不保存 AppSecret，全部业务动作经云端统一中转。

- 写作即排版：Markdown → 公众号 HTML，支持封面、摘要与原创声明
- 素材资产化：图片 / 语音 / 视频上传为永久素材，支持分组与复用
- 发布管理：草稿箱、发布与已发布管理
- 运营管理：自定义菜单、自动回复、粉丝检索与标签、数据统计
- 设备绑定：通过配对码绑定设备，凭证由云端持有并定期刷新

### 校对与生图

> 详细设计：[docs/modules/proofread.md](docs/modules/proofread.md)、[docs/modules/imagegen.md](docs/modules/imagegen.md)、[docs/modules/media.md](docs/modules/media.md)

- 校对：本地规则与朱雀语义检测，支持错误写法词库与一键写回
- 生图：按作品出图，支持画面风格、比例、提示词库与角色设定图
- 媒体：图库浏览、筛选、设为封面与批量操作
