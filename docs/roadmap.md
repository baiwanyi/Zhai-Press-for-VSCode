# 宅写作 产品路线图

> 当前版本：v0.1.0
> 本文描述当前版本已具备的能力与后续演进原则，不含历史排期、工时估算与阶段验收记录。
> 开发命令与工程约定见 [docs/development.md](./development.md)，模块设计见 [docs/modules/](./modules/)。

---

## 1. 当前版本能力

### 1.1 通用底座

- Markdown 做主存储，SQLite 做缓存索引，索引库可删库重建且不进 Git。
- 增量文件监听与全量重建，FTS5 全文检索与跨模块搜索。
- 配置与密钥统一收口，AI 凭证存放于 VSCode `SecretStorage`。
- 仪表盘承载笔记、待办与云开发信息卡片。

### 1.2 笔记与编辑

- 目录笔记本、置顶、标签筛选、批量删除与回收站。
- 富文本编辑器支持块结构、注解与内联搜索；文档变更即时自动保存。
- TXT 作品导入可识别分章分卷与编码。

### 1.3 AI 辅助

- 对话 / 写作双模式，CodeBuddy 通道流式输出，模型菜单可切换或自定义。
- 会话按作品隔离，支持历史续接与作用域归并。
- `@` 上下文提及、提示词增强、Token 用量圆环与账单明细。
- 本地规则校对 + 朱雀语义检测，支持词库维护与一键写回。

### 1.4 小说写作

- 作品-卷-章结构，设定、人物、大纲、伏笔与成长线工作台。
- 章节与作品快照自动留版，支持一键恢复。
- 角色封面与设定图生成，多图选取与书名叠字排版。
- 分类批量取名，支持 AI 生成与每日次数限制。

### 1.5 生图与媒体

- 按作品出图、图库浏览、类型与角色筛选、图片详情。
- 画面风格与比例选择，提示词库三级分类与预览。
- 批量删除、设为封面、取消生成与配额控制。

### 1.6 内容分发

- **微博**：网页端同源 ajax 时间线 / 热门 / 热搜浏览，评论、点赞、转发与发布，登录态 Cookie 鉴权。
- **公众号**：经云端统一中转，客户端不直连开放平台、不保存 AppSecret；支持设备绑定、素材、草稿、菜单、粉丝、统计与图文发布。

### 1.7 云端中转

- 独立 `cloudbase/` 包：12 个平台端点 + 57 个业务动作，经 `/v1/invoke` 单入口复用。
- 固定出口 IP、access_token 云端唯一持有、AppSecret 云端密文存储。
- 六字段响应包络、统一错误归一、分级限流与完整安全响应头。

---

## 2. 架构现状

| 维度 | 现状 |
|------|------|
| 宿主 | VSCode Extension API，侧边栏 Webview + 命令面板 |
| 前端 | React 19 + TypeScript 7 + Tailwind CSS 4 + shadcn/ui |
| 存储 | Markdown 主存储 + 多模块 SQLite 缓存 + CloudBase 文档数据库 |
| AI | CodeBuddy（`@tencent-ai/agent-sdk`） |
| 分发 | 微博网页 ajax + 公众号云端中转 |

---

## 3. 演进原则

- **主存储不变**：用户内容始终以 Markdown 落盘，缓存与索引可随时重建。
- **密钥不上客户端**：第三方凭证一律留在服务端或 `SecretStorage`，前端仅持有配置标识。
- **能力按模块收敛**：新增能力优先落入 `src/modules/` 对应业务域，共享类型与工具归入 `src/shared/`。
- **云端分层清晰**：`middleware/` 只做 HTTP 传输，`shared/` 只放跨函数契约，业务规则留在云函数 `lib/`。
- **验证先行**：功能改动须通过 `pnpm run verify`，安全机制须附安全设计说明。

---

## 4. 文档索引

| 文档 | 内容 |
|------|------|
| [development.md](./development.md) | 当前工程结构、命令、编码与安全规范 |
| [modules/common.md](./modules/common.md) | 通用底座：存储、索引、检索、配置与协议 |
| [modules/ai-chat.md](./modules/ai-chat.md) | AI 对话与写作模式 |
| [modules/notes.md](./modules/notes.md) | 笔记模块 |
| [modules/press.md](./modules/press.md) | 小说写作模块 |
| [modules/proofread.md](./modules/proofread.md) | 校对模块 |
| [modules/imagegen.md](./modules/imagegen.md) | 生图模块 |
| [modules/media.md](./modules/media.md) | 媒体模块 |
| [modules/stock.md](./modules/stock.md) | 素材模块 |
| [modules/weibo.md](./modules/weibo.md) | 微博浏览器 |
| [modules/wechat.md](./modules/wechat.md) | 微信公众号 |
| [modules/dashboard.md](./modules/dashboard.md) | 仪表盘 |
| [cloudbase/README.md](../cloudbase/README.md) | 云端云开发服务器总览 |
