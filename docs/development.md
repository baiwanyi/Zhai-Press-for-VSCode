# 宅写作 开发指南

> 项目：`zhai-vscode` / 宅写作 v0.1.0
> 技术栈：VSCode Extension API + React 19 + TypeScript 7 + Tailwind CSS 4 + shadcn/ui + Lucide Icons + SQLite + CodeBuddy（`@tencent-ai/agent-sdk`）
> 文档定位：面向开发者的当前实现速查。历史排期、工时估算与阶段验收记录已移除，模块设计见 [docs/modules/](./modules/)，产品路线见 [docs/roadmap.md](./roadmap.md)。

---

## 1. 快速开始

### 1.1 环境要求

- Node.js 与 pnpm（本项目所有脚本统一使用 pnpm，不使用 npm / yarn）
- VSCode（扩展宿主，侧边栏 Webview + 命令面板）

### 1.2 常用命令

| 命令 | 用途 |
|------|------|
| `pnpm install` | 安装依赖 |
| `pnpm run compile` | 类型检查 + esbuild 宿主产物 + Vite Webview 构建 |
| `pnpm run watch` | 监听模式：类型检查、宿主、Webview 三路并行 |
| `pnpm run typecheck` | `tsc --noEmit`，仅类型检查 |
| `pnpm run lint` | ESLint 全仓检查 |
| `pnpm run lint:fix` | ESLint 自动修复 |
| `pnpm run test` | Vitest 全量测试 |
| `pnpm run verify` | 类型检查 + lint + 测试 + 审计 + Prettier 格式检查 |
| `pnpm run package` | 构建并生成 VSIX 包 |
| `pnpm run release` | 版本发布流程 |
| `pnpm run market` | 应用市场发布流程 |

`cloudbase/` 是独立 Node 包，不纳入根 `pnpm-workspace.yaml`，命令需带 `--dir` 前缀：

```bash
pnpm --dir cloudbase install
pnpm --dir cloudbase run build
pnpm --dir cloudbase run test
```

完整云端构建、部署与门禁见 [cloudbase/README.md](../cloudbase/README.md)。

---

## 2. 项目结构

```
zhai-vscode/
├── src/                    # 插件宿主与 Webview 源码
│   ├── extension.ts        # 扩展激活入口
│   ├── bootstrap.tsx       # Webview 启动
│   ├── activation/         # 各层激活装配（AI / 微信等）
│   ├── blocks/             # Webview 通用块组件
│   ├── components/         # shadcn/ui 组件与通用 UI
│   ├── dashboard/          # 仪表盘页面与 hooks
│   ├── editor/             # 富文本编辑器（块、注解、搜索）
│   ├── hooks/              # 跨模块通用 hooks
│   ├── modules/            # 宿主侧业务服务（见下表）
│   ├── shared/             # 前后端共享类型与工具
│   ├── weibo/              # 微博 Webview 页面
│   ├── workflow/           # 工作流页面（press / media / wechat / aichat 等）
│   └── globals.css         # 全局样式
├── cloudbase/              # 微信公众号 API 中转平台（独立包）
├── docs/                   # 本文档目录
├── resources/              # 静态资源
├── scripts/                # 构建与打包脚本
├── __tests__/              # Vitest 测试
└── package.json            # 扩展清单、命令与脚本
```

### 2.1 宿主业务模块（`src/modules/`）

| 模块 | 职责 |
|------|------|
| `ai` | AI 会话、消息、作用域、提示词与额度 |
| `cloudbase` | 云端中转客户端 SDK 与配置 |
| `common` | 配置、存储根、索引库、文件扫描与消息协议底座 |
| `deviceAuth` | 设备鉴权与配对码绑定 |
| `editor` | 编辑器文档、注解与块变更 |
| `imagegen` | 生图请求、提示词构建与画风标签 |
| `markdown` | Markdown 解析与导出管线 |
| `media` | 图片库、媒体命名与参数 |
| `naming` | 取名词库与候选生成 |
| `note` | 笔记服务与目录管理 |
| `press` | 作品、卷章、大纲、设定、快照与导入 |
| `proofread` | 本地规则校对与朱雀语义检测 |
| `stock` | 素材与股票类资料管理 |
| `todo` | 待办清单 |
| `upload` | 上传能力 |
| `wechat` | 公众号业务服务与云端代理 |
| `weibo` | 微博网页端 ajax 协议、登录态与数据仓储 |

---

## 3. 架构约定

### 3.1 存储分层

- **Markdown 做主存储**：正文、章节、设定、大纲等用户内容以 `.md` 落盘，可直接用 VSCode 编辑并纳入 Git。
- **SQLite 做缓存索引**：各模块按职责维护独立缓存库（AI 会话、Press、公众号、索引等），可删库重建，不进 Git。
- **缓存目录**：`globalStorage` 同级的 `zhai.vscode/`，由 `src/modules/common/config.ts` 统一解析。
- **公众号密钥**：客户端不采集、不保存 AppSecret，由云端中转平台持有；本地仅保留历史密钥清理逻辑。

### 3.2 交互承载

- 侧边栏容器分「仪表盘」与「工作流」两视图。
- Webview 与宿主通过请求-响应消息协议通信，AI 流式增量走同一通道。
- 命令面板入口由 `package.json` 的 `contributes.commands` 注册，当前实际命令如下。

### 3.3 当前注册命令

| 命令 ID | 用途 |
|---------|------|
| `zhai.openDashboard` | 打开仪表盘 |
| `zhai.openAiChat` | 打开 AI 对话 |
| `zhai.note.new` | 新建笔记 |
| `zhai.rebuildIndex` | 重建索引 |
| `zhai.showIndexStatus` | 查看索引状态 |
| `zhai.ai.addToChat` | 添加到 AI 对话 |
| `zhai.ai.loginCodebuddy` | 登录 CodeBuddy |
| `zhai.ai.logoutCodebuddy` | 退出 CodeBuddy |
| `zhai.openSettings` | 打开设置 |
| `zhai.proofread.setZhuqueKey` | 设置朱雀检测密钥 |
| `zhai.exportDiagnostics` | 导出诊断信息 |
| `zhai.editor.openRich` | 以富文本方式打开文档 |
| `zhai.editor.openText` | 以文本方式打开文档 |
| `zhai.cloudbase.bindDevice` | 云开发设备绑定 |
| `zhai.cloudbase.createPairingCodeAndBind` | 创建配对码并绑定 |
| `zhai.cloudbase.revokeDevice` | 解除设备绑定 |
| `zhai.cloudbase.enable` | 启用云开发能力 |

### 3.4 云端中转

`cloudbase/` 以 **12 个平台端点 + 57 个业务动作**对外服务，业务动作经 `/v1/invoke` 单入口复用。插件侧只持有设备身份，不直连微信开放平台。详见 [cloudbase/README.md](../cloudbase/README.md)。

---

## 4. 编码规范

- TypeScript 严格类型，禁止双重断言；类型不兼容时通过泛型、类型收窄或调整函数返回类型解决。
- 缩进 4 个空格，禁止 Tab。
- import 按 `import-x/order` 排序：builtin → external → internal → sibling → index → type，组内按路径字母序（忽略大小写），组间无空行。
- 所有源文件首部保留 3–8 行 JSDoc 模块注释，说明职责、复用约定与关键约束。
- 优先复用 `src/shared/` 与项目已有 utils，不重复造轮子。
- 禁止 `eslint-disable` 注释；遇规则冲突通过 `useReducer` 或纯异步函数等结构性调整解决。
- 禁止已弃用 API；第三方密钥一律置于服务端，前端不得硬编码。

---

## 5. 安全约束

- 数据库连接信息与第三方 API Key 通过环境变量或云端配置提供，仓库内不得出现真实值；`.env` 加入 `.gitignore`。
- SQL 使用参数化查询，禁止拼接；富文本注入需经 DOMPurify 清洗。
- 后端 API 必须实现认证与权限校验，响应经 DTO 白名单过滤，日志脱敏 Token、密码与密钥。
- 分级限流覆盖 API 账单、暴力破解与 DDoS；高成本接口设置配额与费用预警。
- 涉及用户数据的功能须配套隐私政策，遵循最小必要原则。

---

## 6. 验证与提交

- 提交前执行 `pnpm run verify`；任一子项失败不得提交。
- 测试按功能域组织于 `__tests__/`，每项验证结果单独列出，不以汇总统计替代。
- Git 提交信息使用中文，保留 Conventional Commits 英文类型前缀（如 `feat:`、`fix:`、`refactor:`），正文为中文。
- 中文提交信息通过 UTF-8 文件以 `git commit -F` 传入，避免终端编码问题。

变更记录见 [CHANGELOG.md](../CHANGELOG.md)。
