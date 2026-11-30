# 微信公众号 API 中转平台实施方案

**版本**：1.14
**日期**：2026-11-30
**状态**：M2 已实施并回写（M3 客户端改造进行中；未闭合事项见 11.4）

### 变更记录

| 版本 | 变更摘要 |
|------|----------|
| 1.1 | 补充「文档目录」与「13. 代码目录规划」 |
| 1.2 | 云函数改用 TypeScript 7（源码 TS + TS7 类型检查 + esbuild 产 CJS） |
| 1.3 | 深化安全策略（12 节 + 安全自检表）与分级限流（四道闸门 + 令牌桶参数 + 配额四档 + 熔断） |
| 1.4 | 新增登录认证策略（一次性配对 + 短期会话 + 设备级吊销），请求模型拆为签名 / 会话 / 配对三类，集合由 7 个增至 9 个 |
| 1.5 | 统一响应格式（六字段恒定、单一出口、12 种 HTTP 状态映射、非 JSON 边界处理） |
| 1.6 | 补全 API 设计（端点清单、单入口 vs REST 取舍、二进制契约、幂等键适用、版本演进、分页批量、客户端封装） |
| 1.7 | 新增附录 E：接口总表（平台端点 + 业务动作 54 + 预留 15），含逐条说明 |
| 1.8 | 新增 11.3 方案自评（必然选择 / 权衡项 / 已知弱点 / 判据表），采纳四项补强：新增 `GET /v1/actions` 自省端点、非幂等动作强制幂等键（缺失即 400）、云函数地域固定华南、明确方案 C 切换条件 |
| 1.9 | 论证「全 POST 是否最优」，引入 `X-Wx-Action` 冗余日志标记与 `actionMismatch` 观测字段 |
| 1.10 | 补安全性与性能评估，9.5 增加最小实例数与并发上限配置项 |
| 1.11 | 新增 5.2.7「IP 访问控制与自动封禁」，新增 `wx_ip_guard` 集合、`IP_BLOCKED` 错误码、`ipGuard.ts` 模块 |
| 1.12 | 第 12 章扩为「开发计划」：里程碑与阶段门、任务分解、关键路径、MVP 切分、完成定义 |
| 1.14 | **实施回写**：(1) T-12 实测——`@cloudbase/js-sdk` 无法被 esbuild 内联（Node 入口用 `createRequire(import.meta.url)`，打成 CJS 后为 `undefined`，产物加载即抛 `ERR_INVALID_ARG_VALUE`），9.5 部署产物与 13.2 承载方式统一为 external + 随带 `dist/node_modules`，L-4 闭合；(2) T-01 结案——采用方案 A（云函数 + VPC/NAT/EIP），D8 写入结论，方案 C 的 M1 任务从计划划除；(3) 9.4 补 `CLOUDBASE_CLIENT_IP_FIELD`（T-38 落点）与 `CLOUDBASE_OPS_MODE`（管理脚本在环境外直连数据库）；(4) 5.4 访问封装补 `queryDocs`（设备列表与 IP 名单两个分页端点必需）；(5) **取消灰度并存**：9.8 删除 `zhai.wechat.transport` 开关与 direct/proxy 双模式，改为一次性切到中转，并新增中转平台地址配置项；T-32 改为「一次性切换 + 全动作回归」，T-45 改为「升级即清除本地 AppSecret」；(6) 11.1 单点故障改为「没有直连兜底」；(7) 修正 6.12 标题重复与 6.5 表格错位；(8) 12.2 任务表以 `✅` 标记已实施完成的任务（29 项），未标记项需外部资源或尚未实施 |
| 1.13 | **评审修订**：(1) 成本决策双轨——新增 2.4，明确 T-01 为 M0 出口，M1 按方案 A / C 分列（T-38、T-39）；(2) 重写 5.3.3 Token 刷新为「先抢刷新权再调微信」，新增 `WECHAT_TOKEN_MODE`、`CLOUDBASE_REFRESH_LOCK_TIMEOUT_MS`，如实声明对第三方工具的局限；(3) 幂等补全——键派生规则表、`failed` 状态、超时占位不自动重占、`_id` 统一为 `sha256(clientId:action:key)`、回放只存 `replayFields`；(4) IP 封禁改两阶段判定，补来源 IP 取值与信任边界，阶梯阈值统一；(5) 新增 `delivery` 三态判定与对应重试规则；(6) 超过 4 MiB 的素材与直连应急开关本期不交付，AC-9 暂缓；(7) 运行时改 Node.js 24.11；(8) 体积上限拆为文件上限与请求体上限；(9) 二进制按上游 `Content-Type` 动态判定；(10) 熔断状态落库（新增 `wx_circuits`，集合 11 个）、数据库不可用时只读缓存兜底、日志异步批量、客户端超时 65 秒；(11) 预留动作不登记生产动作表，裸 `*` 判非法，初始化数据改显式授权；(12) 新增 1.4 成功指标、6.2.8 管理端、6.2.4 重用检测、6.11 隐私政策、5.4 关键字段定义、第 14 章测试策略、11.4 评审遗留项；(13) 开发计划重估为 16.9 + 5.0 人日，新增 T-22、T-38、T-39、T-41 ~ T-45，修正 MVP 切分与阶段门；(14) 全文数字统一为 12 端点 / 54 现用动作 / 15 预留动作 / 81 接口，安全自检 22 项，验收 32 项；变更记录改为表格；(15) 明确 SDK 选型前提——`@cloudbase/js-sdk` v3 且不低于 3.1（3.1 起内置 Node.js 适配器，兼容 v2、与 HTTP API 对齐），禁止引入已停维的 `@cloudbase/node-sdk`，版本下限写入 5.4 / 6.9 / 9.5 / 13.2 / 13.5 |
**关联代码**：`src/modules/wechat/endpoints.ts`（接口总表）、`src/modules/wechat/client.ts`（网络与错误归一）、`src/modules/wechat/tokenService.ts`（Token 缓存）
**部署位置**：`cloudbase/`（CloudBase 环境，云函数 + 文档数据库）

---

## 0. 摘要

本方案把「VSCode 插件直连微信开放平台」改为「插件经云端统一中转」。三个核心痛点在云端一次性解决：

| 痛点 | 云端对策 |
|------|----------|
| 家庭动态 IP 撞白名单（`40164`） | 云端经固定出口 IP 访问微信，白名单只配一次 |
| 多端刷新 Token 互相踢下线（`40001`/`42001`） | access_token 由云端唯一持有，进程内 singleflight + 抢刷新权（先 CAS 再调微信）串行刷新 |
| AppSecret 落在每台设备 | AppSecret 只存云端 AES-256-GCM 密文，客户端改持有可撤销的设备凭据与短期会话 |

对外接口形态：**12 个端点 + 54 个动作**，覆盖当前项目所需的菜单、粉丝标签、数据统计、素材、草稿、发布、留言、二维码全部接口；新增接口只需登记动作表。另有 15 个预留动作列于附录 E.3，本期不登记。

**当前状态：评审修订完成，但有两件事要先定。**

| 事项 | 状态 | 归属 |
|------|------|------|
| 成本决策：云函数 + NAT 网关（约 300~400 元/月，免运维），还是轻量服务器（约 40~80 元/月，需自己维护） | **未决策**。本文主文按前者编写，M1 为两条路径各备了一套任务 | ✅ T-01 |
| 网关与 SDK 的几项能力（请求体上限、响应头透传、来源 IP 字段、SDK 能否打成单文件） | 没有实测依据 | T-38、T-12 |

其余未闭合的事项见 11.4。**在 T-01 给出结论之前，M1 及之后的排期都只是假设。**

**工时**：约 22 人日（16.9 + 约 30% 缓冲），详见第 12 章。

---

## 文档目录

| 章节 | 内容 | 阅读建议 |
|------|------|----------|
| [0. 摘要](#0-摘要) | 三个痛点与对策、接口规模、**未决事项**、工时 | 决策者先读 |
| [1. 背景与问题](#1-背景与问题) | 动态 IP、Token 互踢、密钥落地；现状盘点、目标、**成功指标** | 全员 |
| [2. 关键前提：固定出口 IP](#2-关键前提固定出口-ip) | 为什么必须固定、实现路径、四种选型成本对比、**成本决策尚未闭环** | **决策前置，先定这一项** |
| [3. 总体架构](#3-总体架构) | 四层职责、部署拓扑、请求时序、与成熟模式对应 | 全员 |
| [4. 接口覆盖范围](#4-接口覆盖范围) | 54 个动作清单、命名规则、扩展机制、特殊接口 | 开发 |
| [5. 分层详细设计](#5-分层详细设计) | 接入（端点清单、单入口取舍、安全与性能评估、**幂等键派生规则**、版本演进）/ 鉴权（限流配额 + **IP 两阶段闸门**）/ 转发（**抢刷新权**、`delivery` 判定、**幂等三状态**）/ 存储（**字段定义**） | **开发主读** |
| [6. 安全策略](#6-安全策略) | 威胁模型、**登录认证与会话生命周期**、**管理端**、授权、密钥管理、输入校验、响应头、**熔断**、**隐私政策**、供应链、安全自检表 | 评审 |
| [7. 错误处理与重试](#7-错误处理与重试) | 错误分类矩阵、重试策略、幂等与重复防范 | 开发 |
| [8. 日志与可观测](#8-日志与可观测) | 日志字段与脱敏、指标与告警阈值 | 运维 |
| [9. 部署步骤](#9-部署步骤) | 9 步落地流程、环境变量、初始化数据、改造点、验收 | **实施主读** |
| [10. 运维手册](#10-运维手册) | 日常巡检、故障处置、成本构成 | 运维 |
| [11. 风险与备选](#11-风险与备选) | 风险登记、决策记录、**方案自评（必然 / 权衡 / 弱点 / 判据）**、**评审遗留项** | 评审 |
| [12. 开发计划](#12-开发计划) | 5 个里程碑 + 阶段门、45 项任务分解（WBS）、关键路径、MVP 切分、DoD | **实施主读** |
| [13. 代码目录规划](#13-代码目录规划) | cloudbase 目录树、模块职责、依赖约束、扩展步骤 | **开发主读** |
| [14. 测试策略](#14-测试策略) | 分层、框架与环境、单元与集成测试清单、覆盖率门禁、**只能人工确认的验收项** | **测试主读** |
| [附录 A](#附录-a动作表完整结构示例) | 动作表完整结构示例 | 开发 |
| [附录 B](#附录-b客户端签名参考实现) | 客户端签名参考实现 | 开发 |
| [附录 C](#附录-c集合初始化要点) | 集合初始化要点 | 运维 |
| [附录 D](#附录-d常见坑位提示) | 13 个常见坑位 | 全员排障 |
| [附录 E](#附录-eapi-接口总表) | **全部 81 个接口总表**（平台端点 12 + 业务动作 54 + 预留 15） | 开发 / 评审 |

---

## 1. 背景与问题

### 1.1 三个必须解决的问题

**问题一：动态 IP 与白名单的硬冲突**

公众号绝大多数接口需要 `access_token`，而换取和使用 `access_token` 都会校验调用方公网 IP 是否在后台白名单内。家庭宽带重播后 IP 变化，全站立刻返回 `40164`。白名单上限约 20 条，无法跟随动态 IP 频繁追加。

**问题二：access_token 全局唯一**

同一公众号的 `access_token` 全局唯一，有效期 7200 秒，**签发新值会让旧值立即失效**。本地插件、其它工具、脚本任意两方同时刷新，就会出现交替失效的死循环。项目当前的 `WechatTokenService` 已做进程内 singleflight，但无法跨进程、跨设备协调。

**问题三：密钥落地面过大**

客户端直连微信就必须持有 AppSecret。每装一台设备、每开一个工作区，密钥的落盘副本就多一份。密钥轮换时还要逐台更新。

### 1.2 现状盘点

| 能力 | 现有实现 | 中转后变化 |
|------|----------|------------|
| 接口地址 | `endpoints.ts` 集中声明 54 个端点 | 基址改为中转域名，端点常量转为动作名 |
| Token 换取 | `client.ts` 的 `requestWechatToken` + `tokenService.ts` 缓存 | 整体移除，改由云端持有 |
| 请求发送 | `client.ts` 的 `postWechatJson` / 各专用函数 | 增加签名头与包络解包 |
| 错误归一 | `client.ts` 的 `ERROR_HINTS` 等四张提示表 | 文案迁至云端，客户端直接透传 `message` |
| 账号凭据 | `credentials.ts` + `accountRepository.ts` | AppSecret 不再必填，账号改为登记别名 |

### 1.3 目标与非目标

**目标**

1. 所有公众号请求统一出口，本地不再直连 `api.weixin.qq.com`。
2. 出口公网 IP 固定，白名单配置一次长期有效。
3. AppSecret 只存在云端，客户端仅持有可撤销凭据。
4. Token 云端唯一持有、串行刷新，杜绝**本插件各设备之间**的互踢。公众号若另有第三方工具刷新 Token，仍会顶掉云端 Token——本方案只能检测并告警（见 8.2），不能杜绝。
5. 当前项目所需的全部接口**语义零改造**（请求体、响应体与微信一致）。这里的「零改造」仅指接口语义；插件侧仍需改造传输、鉴权与会话，改造点见 9.8。
6. 新增接口只改一处配置表，不改转发与鉴权逻辑。
7. 每次调用可追溯：谁、何时、调了什么、结果如何、耗时多少。

**非目标**

- 不做多租户 SaaS、不做计费、不做公众号后台页面代理。
- 不做请求体内容改写（除注入 token 与 query 白名单透传）。
- 不做业务层语义校验（如草稿标题长度），交由微信返回并由错误表解释。
- 不做超过文件上限（默认 4 MiB）的素材上传：所需的云存储直传通道本期不设计、不交付（见 11.4 遗留项 L-1）。
- 不做跨实例严格一致的限流与计数：接受「实例数 × 单实例阈值」的放大（见 5.2.6）。
- 不处理第三方工具刷新 Token 造成的失效，只做检测与告警。

### 1.4 成功指标

| 指标 | 目标值 | 度量方式 |
|------|--------|----------|
| 出口稳定性 | 上线后连续 30 天 `40164` 为 0 | 8.2 告警记录 |
| 端到端延迟 | 读动作 P95 ≤ 1000ms（热实例） | `wx_request_logs.durationMs` |
| 非幂等动作重复执行 | 0 次 | 幂等回放计数与后台实体数比对 |
| 不可用时长 | 月累计 ≤ 30 分钟 | 云函数错误率告警 |
| 月成本 | 方案 A / C 各自的上限由 T-01 给出 | 云费用账单 |

指标未达标时不进入下一里程碑；指标本身在 M0 随 T-01 一并确认。

---

## 2. 关键前提：固定出口 IP

### 2.1 为什么必须固定

云函数默认使用共享出口 IP 池，随实例调度变化。若不做固定，白名单仍需跟着变，等于没有解决问题。因此**固定 EIP 是本方案能否成立的物理前提**，必须最先落地。

### 2.2 实现路径

```
云函数（绑定私有网络 VPC）
   └─► 子网
        └─► NAT 网关（出公网）
             └─► 弹性 IP（EIP，固定不变）
                  └─► api.weixin.qq.com
                       └─ 该 EIP 写入公众号「设置与开发 → 基本配置 → IP 白名单」
```

步骤：

1. 创建 VPC 与子网（与云函数同地域）。
2. 购买 NAT 网关（小型规格即可满足家庭用量），绑定该子网。
3. 申请 EIP，绑定 NAT 网关。
4. 云函数配置「网络访问 → 私有网络」，选择该 VPC/子网。
5. 部署临时验证函数访问 `https://ifconfig.me`，确认返回的就是该 EIP。
6. 公众号后台填入该 EIP，**此后不再改动**。

> 注意：云函数绑定 VPC 后默认不能访问公网，必须经 NAT 网关出网。这是最常见的配置遗漏，表现为云函数全部超时。

### 2.3 选型权衡

| 方案 | 出口 IP | 月成本量级 | 满足「云函数 + NoSQL」 | 结论 |
|------|---------|------------|------------------------|------|
| A 云函数 + VPC/NAT/EIP | 固定 | 约 300~400 元起 + 流量 | 完全满足 | **推荐，主方案** |
| B 云托管 + VPC/NAT/EIP | 固定 | 更高（另加常驻实例） | 部分（容器非函数） | 需要常驻或长连接时选 |
| C 轻量服务器反代 + CloudBase 存日志 | 固定 | 约 40~80 元 | 部分 | 成本优先时的降级路径 |
| D 云函数不固定 IP，手工跟随白名单 | 不固定 | 近零 | 满足 | **不可行**，问题未解决 |

降级路径 C 的复用度：客户端协议、签名算法、集合结构、动作表**全部复用**，只把宿主适配（`index.ts`）与出口方式换掉，改造量约 1~2 人日。因此先按 A 落地不会产生废工。

### 2.4 成本决策尚未闭环（T-01 是 M0 的出口）

本方案的定位是「自己的一到几台设备访问自己的公众号」。按 11.3 的判据表，这个场景下方案 C 的总成本最低，而本文的 M1、9.2、9.5 目前都按方案 A 编写。**在 T-01 给出结论之前，任何排期都只是假设。**

| 决策项 | 方案 A（云函数 + VPC/NAT/EIP） | 方案 C（轻量服务器反代） |
|--------|-------------------------------|--------------------------|
| 固定出口 | NAT 网关绑定 EIP | 服务器自带的固定公网 IP |
| M1 任务 | T-04 ~ T-09 | T-04、T-39、T-38 |
| 月成本量级 | 约 300~400 元起 | 约 40~80 元 |
| 复用范围 | 全部 | 除 `index.ts` 宿主适配与出口配置外的全部模块 |
| 运维负担 | 免服务器运维 | 需自行打补丁、续证书、看磁盘 |

T-01 需要回答的只有一句：**接受每月约 300 元换取免服务器运维，还是接受服务器运维换取成本降到约五分之一。** 结论写入本文 11.2 决策记录（新增 D8），未使用的路径任务从计划中划掉。

---

## 3. 总体架构

### 3.1 四层职责

```
┌───────────────────────────────────────────────────────────────────┐
│ 接入层 Access                                                     │
│ CloudBase 云函数 HTTP 访问服务 · POST /wechat/v1/invoke           │
│ 职责：HTTP 适配、CORS、body 体积闸门、请求解析、统一响应包络、      │
│       requestId 生成、顶层异常兜底                                │
│ 不做：业务判断、密钥解密、上游调用                                │
├───────────────────────────────────────────────────────────────────┤
│ 鉴权层 Auth                                                       │
│ HMAC-SHA256 签名 · 时间窗 · nonce 防重放 · 动作/账号双授权         │
│ 未认证流量 IP 闸门 · 分级限流（QPS + 日配额）                      │
│ 不做：拼装上游请求                                                │
├───────────────────────────────────────────────────────────────────┤
│ 转发层 Forward                                                    │
│ 动作白名单映射 · access_token 集中管理 · 上游调用 · 重试退避        │
│ 错误归一 · 二进制/多部分适配 · 响应收敛 · 熔断                     │
│ 不做：落库日志（交存储层）、鉴权判定                              │
├───────────────────────────────────────────────────────────────────┤
│ 存储层 Store                                                      │
│ NoSQL 11 个集合：客户端 / 账号 / 配对 / 会话 / Token / nonce /     │
│ 幂等 / 配额 / IP 名单 / 熔断 / 日志                                │
│ 职责：唯一数据来源；TTL 自动清理；乐观锁 CAS                      │
└───────────────────────────────────────────────────────────────────┘
```

分层原则：**向下的依赖单向**。接入层只依赖鉴权层与响应包络；鉴权层只依赖存储层与密码学原语；转发层只依赖存储层、动作表与错误归一；存储层不感知任何业务。

幂等键的数据动作（占位、回写、回放）实现在 `guard.ts`，调用编排由 `index.ts` 在鉴权通过之后、转发之前完成——归属以 13.3 为准，本图不重复标注。

### 3.2 部署拓扑

```
VSCode 插件宿主进程
   │ HTTPS + HMAC 签名
   ▼
CloudBase 云函数 HTTP 访问域名  https://<env>.service.tcloudbase.com/wechat
   │
   ▼
云函数 wechat（Node.js 24 · 256MB · 60s）
   ├──► 文档数据库（同环境内网，不走公网）
   └──► VPC 子网 ──► NAT 网关 ──► 固定 EIP ──► api.weixin.qq.com
```

方案 C 下拓扑仅出口一行不同：转发层进程运行在带固定公网 IP 的轻量服务器上，直接出网到 `api.weixin.qq.com`。

### 3.3 请求时序（写操作示例 `draft.add`）

```
客户端                接入层          鉴权层         转发层            微信
  │ 签名请求 ────────►│
  │                   │ 解析/体积校验 │
  │                   │──────────────►│
  │                   │               │ 验签+时间窗+nonce
  │                   │               │ 动作/账号授权
  │                   │               │ 配额与 QPS
  │                   │               │ 幂等占位(pending)
  │                   │               │──────────────►│
  │                   │               │               │ 取 token(内存→库→抢刷新权)
  │                   │               │               │ POST draft/add ────►│
  │                   │               │               │◄──── media_id ─────│
  │                   │               │               │ 幂等写回(done / failed)
  │                   │               │               │ 落日志(脱敏)
  │◄── {ok,data} ─────────────────────────────────────│
```

时序中的鉴权步骤之前还有一步未认证流量 IP 闸门（5.2.7 阶段一），为保持图面简洁未画出。

### 3.4 与成熟实践的对应

| 本方案机制 | 参考的成熟模式 |
|------------|----------------|
| 云端唯一持有 access_token | 微信官方推荐的「中控服务器（central control server）」模式 |
| 单一入口 + 动作映射 | API Gateway / BFF 模式：外部契约与内部实现解耦 |
| HMAC 签名 + 时间戳 + nonce | 云服务 OpenAPI 通用签名规范 |
| Idempotency-Key | Stripe / 支付网关的幂等键约定 |
| 令牌桶 + 日配额 | 经典两级限流，兼顾突发与总量 |
| 刷新权 CAS（先抢权再调微信） | 乐观锁互斥，避免分布式锁组件依赖 |

---

## 4. 接口覆盖范围

### 4.1 命名与转发规则

**动作名 = 微信路径去掉 `/cgi-bin/` 或 `/datacube/` 前缀后把 `/` 换成 `.`**

| 上游路径 | 动作名 |
|----------|--------|
| `/cgi-bin/draft/add` | `draft.add` |
| `/cgi-bin/tags/members/batchtagging` | `tag.members.tag` |
| `/cgi-bin/comment/reply/add` | `comment.reply.add` |
| `/cgi-bin/material/add_material` | `material.add_material` |
| `/datacube/getusersummary` | `datacube.getusersummary` |
| `/cgi-bin/showqrcode` | `showqrcode` |

**三条硬规则**

1. `/cgi-bin/token` **永不对外暴露**。凭证只能由云端换取，客户端拿到即等于密钥泄露。
2. 路径只来自服务端配置表，**不接受客户端传入 path 或 host**，否则平台变成任意地址代理（SSRF）。
3. 上游 query 走**键白名单透传**（`type`、`ticket`、`openid`、`lang`、`next_openid`），其余一律丢弃。

### 4.2 全量接口清单（54 个对外动作）

#### 菜单（3）

| 动作名 | 上游路径 | 方法 | 参数位置 | 幂等 |
|--------|----------|------|----------|------|
| `menu.get` | `/cgi-bin/menu/get` | GET | — | 是 |
| `menu.create` | `/cgi-bin/menu/create` | POST | body | 是（覆盖语义） |
| `menu.delete` | `/cgi-bin/menu/delete` | GET | — | 是 |

#### 粉丝与标签（12）

| 动作名 | 上游路径 | 方法 | 参数位置 | 幂等 |
|--------|----------|------|----------|------|
| `user.get` | `/cgi-bin/user/get` | GET | `next_openid`(query) | 是 |
| `user.info.batchget` | `/cgi-bin/user/info/batchget` | POST | body | 是 |
| `user.info.updateremark` | `/cgi-bin/user/info/updateremark` | POST | body | 是 |
| `tag.list` | `/cgi-bin/tags/get` | GET | — | 是 |
| `tag.create` | `/cgi-bin/tags/create` | POST | body | 否 |
| `tag.update` | `/cgi-bin/tags/update` | POST | body | 是 |
| `tag.delete` | `/cgi-bin/tags/delete` | POST | body | 是 |
| `tag.members.tag` | `/cgi-bin/tags/members/batchtagging` | POST | body | 是 |
| `tag.members.untag` | `/cgi-bin/tags/members/batchuntagging` | POST | body | 是 |
| `tag.members.blacklist` | `/cgi-bin/tags/members/batchblacklist` | POST | body | 是 |
| `tag.members.unblacklist` | `/cgi-bin/tags/members/batchunblacklist` | POST | body | 是 |
| `tag.members.getblacklist` | `/cgi-bin/tags/members/getblacklist` | POST | body | 是 |

#### 数据统计（21，全部 POST + body，全部幂等）

`datacube.getusersummary`、`datacube.getusercumulate`、`datacube.getarticlesummary`、`datacube.getuserreadhour`、`datacube.getusersharehour`、`datacube.getuserread`、`datacube.getusershare`、`datacube.getarticletotal`、`datacube.getbizsummary`、`datacube.getarticleread`、`datacube.getarticleshare`、`datacube.getarticletotaldetail`、`datacube.getupstreammsg`、`datacube.getupstreammsghour`、`datacube.getupstreammsgweek`、`datacube.getupstreammsgmonth`、`datacube.getupstreammsgdist`、`datacube.getupstreammsgdistweek`、`datacube.getupstreammsgdistmonth`、`datacube.getinterfacesummary`、`datacube.getinterfacesummaryhour`

对应上游路径 `/datacube/{同名}`，参数为 `{"begin_date":"YYYY-MM-DD","end_date":"YYYY-MM-DD"}`。多数接口单次跨度上限 30 天，超限返回 `61501`，**代理层不做二次切分**（切分会掩盖调用方的传参问题）。

#### 素材（3）

| 动作名 | 上游路径 | 方法 | 参数位置 | 幂等 | 备注 |
|--------|----------|------|----------|------|------|
| `material.add_material` | `/cgi-bin/material/add_material` | POST | `type`(query) + multipart | 否 | 超时放宽至 45s |
| `material.del_material` | `/cgi-bin/material/del_material` | POST | body | 是 | — |
| `material.get_material` | `/cgi-bin/material/get_material` | POST | body | 是 | 可能返回二进制流 |

#### 草稿与发布（5）

| 动作名 | 上游路径 | 方法 | 幂等 | 备注 |
|--------|----------|------|------|------|
| `draft.add` | `/cgi-bin/draft/add` | POST | 否 | 重复调用产生多条草稿 |
| `draft.update` | `/cgi-bin/draft/update` | POST | 是 | 按 `media_id` 覆盖 |
| `draft.batchget` | `/cgi-bin/draft/batchget` | POST | 是 | — |
| `freepublish.submit` | `/cgi-bin/freepublish/submit` | POST | 否 | 异步任务，重复即多次群发 |
| `freepublish.get` | `/cgi-bin/freepublish/get` | POST | 是 | 查询发布结果 |

#### 留言（8）

| 动作名 | 上游路径 | 方法 | 幂等 |
|--------|----------|------|------|
| `comment.list` | `/cgi-bin/comment/list` | POST | 是 |
| `comment.open` | `/cgi-bin/comment/open` | POST | 是 |
| `comment.close` | `/cgi-bin/comment/close` | POST | 是 |
| `comment.reply.add` | `/cgi-bin/comment/reply/add` | POST | 否 |
| `comment.reply.delete` | `/cgi-bin/comment/reply/delete` | POST | 是 |
| `comment.markelect` | `/cgi-bin/comment/markelect` | POST | 是 |
| `comment.unmarkelect` | `/cgi-bin/comment/unmarkelect` | POST | 是 |
| `comment.delete` | `/cgi-bin/comment/delete` | POST | 是 |

#### 二维码（2）

| 动作名 | 上游路径 | 方法 | 参数位置 | 幂等 | 备注 |
|--------|----------|------|----------|------|------|
| `qrcode.create` | `/cgi-bin/qrcode/create` | POST | body | 否 | 每次生成新 ticket |
| `showqrcode` | `/cgi-bin/showqrcode` | GET | `ticket`(query) | 是 | **免 token**，返回图片二进制 |

> `showqrcode` 用 ticket 定位、不需要 `access_token`，因此**不受 IP 白名单约束**，是唯一可以直连的例外。为统一出口仍走中转。

#### 内部（不对外，1）

`/cgi-bin/token` — 仅转发层使用，是唯一不走动作表的内部调用。换取方式由 `WECHAT_TOKEN_MODE` 决定：`standard` 调 `/cgi-bin/token`，`stable` 调 `/cgi-bin/stable_token`（`force_refresh=false`，微信在有效期内返回同一个值且不使旧值失效）。两种模式的刷新都必须**先抢刷新权再调用**（见 5.3.3）；`stable` 与第三方工具刷新的相互影响须在 M0 实测确认后才能切换为默认值。

**合计：3 + 12 + 21 + 3 + 5 + 8 + 2 = 54 个对外动作。**

### 4.3 扩展机制

新增接口 = 配置表增一行，无需改动接入、鉴权、转发、日志任何代码：

| 动作名 | 上游路径 | 幂等 | 用途 |
|--------|----------|------|------|
| `draft.get` / `draft.delete` / `draft.count` | `/cgi-bin/draft/*` | 读是 / 写是 | 草稿箱完整 CRUD |
| `freepublish.delete` / `freepublish.batchget` | `/cgi-bin/freepublish/*` | 写是 / 读是 | 已发布管理 |
| `material.batchget` / `material.count` | `/cgi-bin/material/*` | 是 | 素材列表与计数 |
| `user.info` | `/cgi-bin/user/info` | 是 | 单个粉丝详情 |
| `mass.sendall` / `mass.send` / `mass.get` / `mass.delete` | `/cgi-bin/message/mass/*` | 否 / 否 / 是 / 是 | 群发（需认证主体） |
| `message.custom.send` | `/cgi-bin/message/custom/send` | 否 | 客服消息 |
| `message.template.send` | `/cgi-bin/message/template/send` | 否 | 模板消息 |
| `shorturl.create` | `/cgi-bin/shorturl` | 否 | 短链生成 |

扩展动作自动继承鉴权、限流、日志、重试策略，只需在客户端授权配置里追加动作名。

**预留动作不登记进生产动作表。** 上表 15 个动作只是候选清单，`actions.ts` 在本期只登记 4.2 的 54 个。原因：一旦登记，任何持有 `["*"]` 形式或宽通配授权的设备都能调用群发、客服消息等高危动作。启用某个预留动作时按 13.6 的流程逐条登记，并同时收紧对应设备的授权列表。

### 4.4 特殊接口处理

| 场景 | 处理方式 |
|------|----------|
| 上传（multipart） | 客户端以 `{name, mime, dataBase64}` 提交；云函数用 `FormData` + `Blob` 重建后转发，字段名固定 `media` |
| 下载（二进制） | 上游返回 `arrayBuffer`，云函数转 base64，响应置 `isBase64Encoded: true` 并回传原始 `Content-Type`。**是否为二进制按上游响应的 `Content-Type` 动态判定**，不以动作表的静态标记为准：`material.get_material` 取图片返回二进制、取视频返回 JSON，`showqrcode` 出错时返回 JSON 错误体 |
| 体积上限（两层） | `file` 解码后原始文件 ≤ `WECHAT_MAX_MEDIA_BYTES`（默认 4 MiB）；整个 JSON 请求体 ≤ `CLOUDBASE_MAX_BODY_BYTES`（默认 5.5 MiB）。base64 膨胀约 33%，4 MiB 文件对应约 4.3 MiB 的请求体，留有余量。网关的实际请求体上限须在 M1 实测（T-38），若低于默认值则同步下调文件上限 |
| 大素材（>4MB） | **本期不交付。** 需要「客户端直传云存储 + 服务端内网下载」通道，涉及上传凭证端点、`storageFileId` 请求字段与文件归属校验，现有端点均未覆盖（见 11.4 遗留项 L-1）。本期超限直接返回 413 `PAYLOAD_TOO_LARGE` 并提示压缩 |
| 免 token 动作 | `showqrcode` 跳过 Token 注入，仅透传 `ticket` |

---

## 5. 分层详细设计

### 5.1 接入层

接入层对外只有 **12 个端点**：1 个业务入口 + 6 个认证与设备端点 + 3 个访问控制端点 + 1 个动作清单 + 1 个独立健康检查（`/health`，由 `health` 云函数承载）。54 个业务动作通过 `action` 字段复用同一入口，而不是展开成 54 条 REST 路径。

#### 5.1.1 端点清单

| 方法 | 路径 | 鉴权类型 | 幂等 | 用途 |
|------|------|----------|------|------|
| POST | `/v1/auth/pair` | C 配对码 | 否（一次性） | 首次绑定设备，换 `clientId` / `clientSecret` |
| POST | `/v1/auth/session` | A 签名 | 是 | 用设备凭据换会话令牌 |
| POST | `/v1/auth/refresh` | A 签名 | 是 | 续期，轮换 session 与 refresh |
| POST | `/v1/auth/logout` | B 会话 | 是 | 吊销当前会话 |
| GET | `/v1/auth/devices` | B 会话 | 是 | 列出本组设备与会话状态 |
| DELETE | `/v1/auth/devices/{clientId}` | B 会话 | 是 | 吊销指定设备（其全部会话） |
| POST | `/v1/invoke` | B 会话（敏感动作可要求 A 签名） | 视 action | **唯一业务入口** |
| GET | `/v1/security/ips` | B 会话（owner） | 是 | 分页列出封禁与白名单：哈希前缀、级别、原因、到期时间、最后活跃 |
| POST | `/v1/security/ips` | B 会话（owner） | 否 | 加入名单：`{ ip, level: 'block' \| 'allow', durationSeconds?, reason }`；写审计事件 |
| DELETE | `/v1/security/ips/{ip}` | B 会话（owner） | 是 | 解封或移除白名单；明文 IP 入参，服务端哈希后定位 |
| GET | `/v1/actions` | B 会话 | 是 | 返回动作清单：名称、上游路径、方法、参数位置、幂等标记，供客户端自省与调试 |
| GET | `/health` | 无 | 是 | 独立 health 云函数；存活、`serverTime`、`windowSeconds`、`apiVersion`、动作数量 |

约束：

- 认证端点同样只走 HTTPS，不参与业务配额，但受来源 IP 限流（配对码爆破防护）。
- 配对码放请求体字段 `pairingCode`，**不放请求头**：网关访问日志可能记录请求头，一次性配对码不应在那里留痕。
- `/health` 由独立 `health` 云函数承载，不经过 wechat 的守卫链；不回显密钥、环境 ID、数据库信息，只返回 `{ ok, serverTime, windowSeconds, apiVersion, actionCount, isConfigReady }`，配置缺失时仍返回 200 并通过 `isConfigReady=false` 表达。

#### 5.1.2 为什么是单入口而非 54 个 REST 端点

| 维度 | 单入口 `/v1/invoke` + `action` | 54 个 REST 端点 |
|------|-------------------------------|-----------------|
| 新增接口成本 | 动作表加一行，路由零改动 | 路由表 + 动作表双维护，容易漂移 |
| 鉴权 / 限流 / 日志 | 一处统一，无法绕过 | 每个端点都要记得挂，漏一个就是缺口 |
| 客户端 | 一个函数 + `action` 参数 | 54 个方法或手工拼路径 |
| 可观测性 | 按 `action` 聚合，天然对齐业务 | 需按路径正则归并 |
| HTTP 方法语义 | 不承载业务语义，幂等性由动作表声明 | GET / POST / DELETE 语义清晰 |
| 网关缓存 | 无 | GET 可缓存 |

**为什么方法语义在本场景全面失效**

| HTTP 方法承载的语义 | 本场景是否需要 | 原因 |
|---------------------|----------------|------|
| 缓存 | 不需要，且有害 | 全部请求需鉴权；`datacube` 当日数据随生成进度变化，隐式缓存只会产生脏读 |
| 安全方法（GET 无副作用） | 不需要 | 客户端是 VSCode 宿主进程，不存在浏览器预取与爬虫误触发 |
| 幂等性 | 需要，但方法表达不了 | 微信存在大量「POST 但幂等」接口：`draft.update`、`tag.update`、`tag.delete`、`comment.open`、`comment.close`、`comment.markelect`、`material.del_material`。按方法推幂等会把可安全重试的接口错标为不可重试；反之 `qrcode.create`、`draft.add` 又确实不安全 |

结论：最优形态不是「全 POST」本身，而是——**业务载荷统一走 POST body，HTTP 方法不承载业务语义，幂等性由动作表 `idempotent` 字段显式声明**。全 POST 是这句话的必然推论，不是偏好。

上游那一跳没有选择权：微信规定的方法必须照做（`menu.get` 是 GET、`draft.add` 是 POST），这也是动作表必须保留 `method` 字段的原因——它描述的是「平台→微信」这一跳，不是「客户端→平台」。

若未来对外开放给第三方，再加一层薄适配（`/v1/rest/{resource}/{action}` → 内部转 `action`），内核不动。

**安全性评估**

| 相对 GET 的实质收益 | 机制 |
|---------------------|------|
| 参数不进 URL | `openid`、正文、`ticket` 不出现在访问日志、Referer 与代理缓存键中；GET 会一路留痕 |
| 签名天然覆盖动作 | `sha256(rawBody)` 覆盖 `action` / `account` / `query`，改动作即验签失败；GET 需对 query 规范化排序才能签，易出「顺序不同则签名不同」 |
| 无缓存串号风险 | 中间层若缓存鉴权后的 GET 响应，可能把 A 的响应返回给 B；POST 无缓存语义，这条路径不存在 |

新增的攻击面及其覆盖：JSON 解析炸弹（体积 + 深度 + 键数三重限制，见 6.5）、CSRF（**天然不成立**——客户端是宿主进程、凭据走 `Authorization` 头而非 Cookie）、CORS 预检（默认关闭）、request smuggling（托管网关处理连接，函数内不二次解析原始流）。

**一个必须承认的弱点**：B 类（Bearer 会话）请求**没有 nonce，理论上可重放**，窗口为 session 有效期（2 小时）。三层缓解叠加后危害有限：

1. TLS 保证传输不可窃听——重放前提是拿到完整请求；
2. session 2 小时过期且可即时吊销——拿到也用不了多久；
3. **幂等键兜底副作用**——同一 key 重放只回放首次结果，不会二次建草稿或二次群发。

第 3 条是设计上的顺带收益：幂等键本为「网络超时重发」而设，同时吸收了「重放危害」。若需更强，可要求写操作强制走 A 类签名（已作为 5.2.2 的可选强化保留）。

**性能评估**

方法选择本身的开销差异可以忽略：

| 项 | POST + body | GET + query |
|----|-------------|-------------|
| 头部开销 | 多一行 `Content-Length` | — |
| 载荷编码 | JSON 比 form-encoded 多引号括号，百字节级参数差 < 20B | — |
| 解析 | `JSON.parse` 4MB 约 10~30ms | 无需解析 |
| 签名 | 业务请求不签名（仅 A 类签），零开销 | 每请求都要签 |
| 可承载体积 | 请求体约 4 MiB，文件解码后 4 MiB | URL 上限 8~64KB，`draft.batchget` 等直接超限 |

真实延迟预算（估算，热实例）：

| 环节 | 耗时 |
|------|------|
| 客户端 → CloudBase 网关 | 10~30ms |
| 鉴权（会话查库，命中 60 秒缓存） | < 1ms（命中）/ 2~5ms（回源） |
| 取 Token | < 1ms（内存命中）/ 5~15ms（抢刷新权回源） |
| 数据库写入（配额自增、幂等占位与回写） | 5~20ms（仅写请求；请求日志异步落库，不计入） |
| 转发微信（华南同区域） | 30~120ms |
| 上游处理（查询 / 写入） | 100~500ms |
| **合计** | **约 170~700ms** |
| 冷启动（若命中） | **额外 300~800ms** |

**冷启动的量级已超过方法选择带来的全部差异。** 因此性能优化顺序是：地域对齐（已定华南）> 最小实例数预热 > 缓存命中率 > 方法选择（不在列表内）。

**唯一性能代价**：全 POST 无缓存，每个请求都穿透到函数。家庭场景 QPS < 1，吞吐无影响；但冷启动无法被缓存掩盖，**实例预热比方法选择重要得多**（配置见 9.5）。

**小结**

| 维度 | 评价 |
|------|------|
| 安全 | 略优于 GET（参数不进 URL、签名覆盖更自然、无缓存串号），未引入高危面 |
| 安全代价 | body 解析攻击面，已由三重限制覆盖 |
| 安全弱点 | B 类无 nonce，靠「短 session + 可吊销 + 幂等键」三层缓解 |
| 性能 | 与方法无关（差异 < 1%）；瓶颈是冷启动与上游耗时 |
| 性能风险 | 无缓存 → 冷启动无遮挡，靠预热实例解决 |

#### 5.1.3 请求契约

```json
{
  "account": "zhai-main",
  "action": "draft.add",
  "query": {},
  "body": { "articles": [] },
  "file": { "name": "cover.png", "mime": "image/png", "dataBase64": "..." }
}
```

- `account`：账号别名，非 appid。别名到 appid 的映射只在云端，客户端看不到真实 appid 与密钥。
- `action`：动作名，必须在配置表内。
- `query`：仅 `upload` 类动作需要（如 `type=image`），其余动作传空。
- `body`：原样透传给上游的 JSON 体，代理不做字段改写。
- `file`：仅上传类动作使用。

#### 5.1.4 统一响应契约

所有响应——成功、业务失败、鉴权拒绝、限流、熔断、路由不存在、服务内部异常——**响应体都是同一个 JSON 结构**，`Content-Type: application/json; charset=utf-8`。客户端只需一套解析逻辑：读 body → 看 `ok` → 再决定重试或提示，不依赖 HTTP 状态码做分支。

成功：

```json
{
  "ok": true,
  "requestId": "8f3a1c2b",
  "action": "draft.add",
  "data": { "media_id": "..." },
  "error": null,
  "meta": { "attempts": 1, "durationMs": 320, "tokenRefreshed": false, "replayed": false }
}
```

失败：

```json
{
  "ok": false,
  "requestId": "8f3a1c2b",
  "action": "draft.add",
  "data": null,
  "error": {
    "code": "RATE_LIMITED",
    "errcode": 45009,
    "message": "接口调用超过当日额度，请稍后再试",
    "retryable": false,
    "retryAfterSeconds": 3600
  },
  "meta": { "attempts": 1, "durationMs": 12, "tokenRefreshed": false, "replayed": false }
}
```

**字段规则（六个字段恒定存在，不允许缺省）**

| 字段 | 类型 | 规则 |
|------|------|------|
| `ok` | boolean | **唯一业务分支依据** |
| `requestId` | string | 必填；在解析 body 之前生成，请求非法时也存在 |
| `action` | string \| null | 已解析出动作时填充，否则为 `null` |
| `data` | object \| null | 成功时必有，失败时恒为 `null` |
| `error` | object \| null | 失败时必有，成功时恒为 `null` |
| `meta` | object | 必有；`attempts`、`durationMs` 恒定，`tokenRefreshed`、`replayed`、`binary` 按需出现 |

`error` 子结构：

| 字段 | 必填 | 说明 |
|------|------|------|
| `code` | 是 | 平台错误码枚举（见下表） |
| `errcode` | 否 | 上游 errcode；**网络层失败为 `null`** |
| `message` | 是 | 中文可执行提示，不透出英文 `errmsg` |
| `retryable` | 是 | 客户端是否可安全重试 |
| `retryAfterSeconds` | 否 | 建议等待秒数，仅限流、配额、熔断给出 |

**HTTP 状态码与业务结果的分离**

| 状态码 | 含义 | `ok` | 典型 `code` |
|--------|------|------|-------------|
| 200 | 平台处理完成 | 可能 true，也可能 false | 成功 / `UPSTREAM_UNAVAILABLE`（上游业务错误） |
| 400 | 请求结构非法 | false | `BAD_REQUEST`、`IDEMPOTENCY_KEY_REQUIRED` |
| 401 | 未认证或凭据失效 | false | `AUTH_INVALID`、`AUTH_REVOKED` |
| 403 | 已认证但无权限 / 来源 IP 被封禁 | false | `AUTH_FORBIDDEN`、`IP_BLOCKED` |
| 404 | 动作未登记或路径不存在 | false | `ACTION_UNKNOWN`、`NOT_FOUND` |
| 405 | 方法不允许 | false | `METHOD_NOT_ALLOWED` |
| 409 | 幂等键并发冲突 | false | `IDEMPOTENT_INFLIGHT` |
| 413 | 请求体超限 | false | `PAYLOAD_TOO_LARGE` |
| 429 | 平台侧限流或配额耗尽 | false | `RATE_LIMITED` |
| 500 | 平台内部故障 | false | `INTERNAL_ERROR`、`CREDENTIAL_INVALID`、`CONFIG_MISSING` |
| 502 | 上游不可达 | false | `UPSTREAM_UNAVAILABLE` |
| 503 | 熔断中，或等待其他实例完成 Token 刷新超时 | false | `CIRCUIT_OPEN`、`TOKEN_REFRESH_BUSY` |

**为什么业务失败仍用 200**：上游 errcode 有几十个，逐一映射成 HTTP 状态会丢失信息；代理的语义是「转发成功，上游返回业务错误」。HTTP 状态码只表达「传输与准入」层面的结果。

**单一出口原则**：所有分支必须经同一个 `renderResponse(status, payload)` 返回，禁止在 handler 内直接返回裸 body 或字符串。参数校验、鉴权、限流、熔断、上游错误、未知异常，全部走它——这是「格式统一」能被代码保证的唯一方式。

**必测分支（每项都必须返回同构 JSON）**

| 分支 | 触发方式 |
|------|----------|
| 404 路径不存在 | 请求 `/v1/unknown` |
| 405 方法不允许 | `GET /v1/invoke` |
| 400 body 非法 JSON | 发送 `{bad` |
| 413 体积超限 | 发送超过 `CLOUDBASE_MAX_BODY_BYTES` 的 body；或 `file` 解码后超过 `WECHAT_MAX_MEDIA_BYTES` |
| 401 缺凭据 / session 失效 | 省略 `Authorization` |
| 403 越权动作 | 调用未授权的 `draft.add` |
| 429 超 QPS | 循环调用超过 5 QPS |
| 503 熔断 | 制造 `40164` 后立即重试 |
| 500 内部异常 | 测试环境注入一个未捕获异常 |
| 200 + `ok: false` | 用超额度账号调 `freepublish.submit` |

**边界说明（代码无法保证的部分）**：云函数冷启动失败、执行超时被平台强制中断、网关层 5xx 等情况下，平台可能返回非 JSON（HTML 错误页或空 body）。客户端**必须**对「非 JSON 响应」降级为网络错误提示，不得因解析失败而崩溃。这是应用层唯一无法统一的分支，需在客户端显式处理。

**体积闸门**：解析前先按 `Content-Length` 与原始字节长度双重判断，超 `maxBodyBytes` 直接 413（同构 JSON），不进入 JSON 解析，避免大包打爆实例内存。

#### 5.1.5 二进制与上传契约

**上传**：二进制不走 `body`，单独用 `file` 字段。

```json
{
  "account": "zhai-main",
  "action": "material.add_material",
  "query": { "type": "image" },
  "file": { "name": "cover.png", "mime": "image/png", "dataBase64": "iVBORw0..." }
}
```

为什么不把 base64 塞进 `body`：上游要求 `multipart/form-data`，而 `body` 的语义是「原样透传的 JSON」，混进二进制会让两类载荷互相污染，也让转发层的分支判断变得含糊。

**下载**：二进制一律 base64 放进 `data`，不返回裸流。

```json
{
  "ok": true,
  "requestId": "8f3a1c2b",
  "action": "material.get_material",
  "data": { "contentType": "image/jpeg", "base64": "/9j/4AAQ..." },
  "error": null,
  "meta": { "attempts": 1, "durationMs": 210, "binary": true }
}
```

代价是体积膨胀约 33%，但二维码与素材缩略图都在可接受范围；换来的是「所有响应同一个结构」这条硬约束不被破例。

#### 5.1.6 幂等键（非幂等动作强制）

| 动作 | 要求 | 缺失时 | 原因 |
|------|------|--------|------|
| 非幂等写（`draft.add`、`material.add_material`、`freepublish.submit`、`comment.reply.add`、`tag.create`、`qrcode.create`、`mass.*`、`message.*`） | **必须** | 400 `IDEMPOTENCY_KEY_REQUIRED` | 重发会产生重复实体或二次群发 |
| 覆盖类写（`draft.update`、`tag.update`、`comment.open`） | 可选 | 正常执行 | 天然幂等，重发结果一致 |
| 只读动作 | 不需要 | 正常执行 | 传了也会被忽略 |

**为什么从「建议」升级为「强制」**：客户端是否传 key 完全靠自觉，而这类动作的重复后果不可撤销（多一条草稿、二次群发）。由服务端按动作表的 `idempotent: false` 判定并硬性拦截，把「靠人」变成「靠机制」——这是本方案唯一能在服务端强制保障的重复防范手段。

**键的存储标识**：云端存储 `_id = sha256(clientId + ':' + action + ':' + key)`。`clientId` 隔离设备，`action` 隔离动作，跨设备、跨动作都不会碰撞，因此同一设备在不同动作上使用相同键值不会互相干扰。键值长度 8~128 个可打印 ASCII 字符，不满足即 400。

**键必须稳定派生，禁止随机生成。** 幂等键的去重前提是「同一次业务操作重试时带同一个键」。随机键在每次重试时都是新键，去重完全失效。客户端 `invoke()` 按下表在内部派生键，业务代码不手写键：

| 动作 | 键派生规则 | 效果 |
|------|-----------|------|
| `draft.add` | `sha256(account + 规范化后的 articles)` | 正文完全一致视为同一次提交；内容一改即新键 |
| `material.add_material` | `sha256(account + type + 文件内容摘要)` | 同一文件 24 小时内不重复上传 |
| `qrcode.create` | `sha256(account + 规范化后的二维码参数)` | 相同参数 24 小时内返回同一票据 |
| `comment.reply.add` | `sha256(account + 留言标识 + 回复内容)` | 同一留言同一回复不重复追加 |
| `tag.create` | `sha256(account + 标签名)` | 与微信重名错误 `45157` 的语义一致 |
| `freepublish.submit` | `sha256(account + media_id + 操作 ID)` | 操作 ID 由插件在发起发布前生成并**持久化**到本地操作记录，重试时读取 |
| `mass.*` / `message.*`（预留） | 同 `freepublish.submit`，使用持久化的操作 ID | 无业务主键的操作一律走操作 ID |

规范化定义：JSON 键按字典序排列、无多余空白、UTF-8 编码。派生算法属于跨端契约，客户端与云端各有一份实现，并以同一组测试向量校验（见第 14 章）。

#### 5.1.7 版本演进与废弃

| 变更 | 是否升版本 | 处理 |
|------|------------|------|
| 新增 action | 否 | 直接发布，客户端按需使用 |
| 新增可选字段 | 否 | 向后兼容 |
| 修改已有字段语义 | **是** | 开 `/v2/`，`/v1/` 至少保留一个版本周期 |
| 删除 action | **是**（破坏性变更） | 先标 `deprecated: true`，日志告警满 30 天，在下一个大版本移除；`/v1/` 内不移除 |
| 新增错误码 | 否 | 客户端必须对未知 `code` 有兜底分支 |

`GET /health` 返回 `apiVersion` 与 `actionCount`，客户端据此提示升级，但不做自动降级——自动降级会在语义变更时产生静默错行为。

#### 5.1.8 分页与批量

- **分页完全透传上游**：`draft.batchget`、`comment.list`、`material.batchget` 的 `offset` / `count` / 日期区间原样进 `body`，响应原样返回。代理不重新设计分页，否则「语义零改造」目标破产。
- **批量优先用上游原生批量接口**：`user.info.batchget`、`tag.members.tag` 等。**不在代理层做多请求聚合**——聚合会放大失败面，且「部分成功」难以用现有包络表达。
- 唯一自研分页是 `/v1/auth/devices`，用 `limit` + `cursor`（按 `lastSeenAt` 倒序），因为它是平台自有数据，无上游可透传。

#### 5.1.9 客户端封装建议

客户端只需两个模块即可覆盖全部接口：

| 模块 | 职责 |
|------|------|
| `proxySession` | `pair()` / `login()` / `ensureSession()` / `logout()` / `revokeDevice()`，内部处理静默续期与凭据失效 |
| `invoke(action, payload)` | 统一注入 `account`、`action`，附 `Authorization`；按 5.1.6 的派生规则为非幂等动作**稳定派生**幂等键（同一业务操作重试时复用同一键）；统一解包 `ok` / `error` |

业务 Service 只调 `invoke`，不接触 HTTP 细节；这样后续新增动作在客户端也只需一处调用。启动时可调 `GET /v1/actions` 做能力探测，提前发现「客户端已知动作」与「服务端已登记动作」不一致的版本漂移。

**客户端超时约定**：插件侧对 `/v1/invoke` 的请求超时固定为 65 秒（云函数超时 60 秒 + 5 秒）。超时短于云函数超时会出现「客户端已放弃、云端仍在执行」——对非幂等动作，客户端会把一次实际成功的调用误判为失败并重发。非 JSON 响应与超时统一降级为网络错误提示（见 5.1.4 边界说明）。


### 5.2 鉴权层

鉴权分两阶段：**建立会话**（用长期设备凭据签名一次）与 **调用业务**（用短期会话令牌）。登录、配对、会话生命周期的完整策略见 6.2 节，本节只描述请求层的格式与校验顺序。

#### 5.2.1 请求类型与请求头

**A. 签名请求**（`/v1/auth/session`、`/v1/auth/refresh`，以及可选开启强化的敏感写动作）

```
X-Wx-Client-Id:       dev-a1b2c3
X-Wx-Timestamp:       1764374400
X-Wx-Nonce:           9f2c8a...（32 位十六进制，每次唯一）
X-Wx-Signature:       hex(HMAC-SHA256(clientSecret, canonical))
X-Wx-Idempotency-Key: （可选，仅写操作需要）
Content-Type:         application/json
```

**B. 会话请求**（全部业务动作）

```
Authorization:        Bearer <sessionToken>
X-Wx-Action:          draft.add（仅日志标记，不参与路由）
X-Wx-Idempotency-Key: （非幂等动作必填，其余可选）
Content-Type:         application/json
```

**C. 配对请求**（`/v1/auth/pair`，此时尚无任何凭据）

```
Content-Type:         application/json

{ "pairingCode": "<8 位配对码>", "deviceName": "台式机" }
```

配对码放请求体而非请求头，原因见 5.1.1 的约束。

**为什么业务请求不再签名**：`sessionToken` 是 32 字节高熵随机串，经 TLS 传输后其保密强度已等同签名密钥；再对每个请求做 HMAC 只是把同一份秘密多算一次，不增加实际防护。签名真正必要的地方是「长期凭据被直接使用的场景」——换会话与续期，那两处必须绑定 body 防重放。

#### 5.2.2 签名算法

仅用于 5.2.1 的 A 类请求：

```
canonical = clientId + "\n" + timestamp + "\n" + nonce + "\n" + sha256Hex(rawBody)
signature = hex(HMAC-SHA256(clientSecret, canonical))
```

设计要点：

- `rawBody` 用**原始字节**做摘要，不是重新序列化的 JSON，避免键序差异导致签名飘。
- `action`、`account`、`query` 全在 body 内，因此 body 摘要天然覆盖动作与账号，客户端无法改动作冒用权限。
- 服务端用 `timingSafeEqual` 比较，禁止 `===`，防时序侧信道。`timingSafeEqual` 要求两个缓冲区等长，实现时先比较十六进制串长度，不等直接判失败，再进入常量时间比较。
- 敏感写动作若开启强化校验，签名密钥**不由 `sessionToken` 直接充当**，而用 `HMAC-SHA256(sessionToken, 'zhai-request-signing-v1')` 派生，避免令牌本身被当密钥复用。

#### 5.2.3 校验顺序

**A 类（签名请求）**

| 序号 | 校验 | 失败响应 |
|------|------|----------|
| 1 | 四个签名头齐全且格式合法 | 400 `BAD_REQUEST` |
| 2 | 时间戳与服务器相差 ≤ 300 秒 | 401 `AUTH_INVALID`（提示检查本机时间） |
| 3 | 签名与重算值一致 | 401 `AUTH_INVALID`（粗粒度，不区分「密钥错」与「签名错」） |
| 4 | nonce 首次出现 | 401 `AUTH_INVALID`（判为重放） |
| 5 | 客户端 `status === 'active'` 且未过期 | 403 `AUTH_FORBIDDEN` |
| 6 | 该 `clientId` 与来源 IP 的组合未因签名失败被锁定 | 429 `RATE_LIMITED`（锁定 15 分钟） |

**锁定维度为什么是「clientId + 来源 IP」**：`clientId` 是公开标识（明文放在请求头里）。若只按 `clientId` 锁定，任何人拿他人的 `clientId` 发 5 次错误签名，就能让合法设备被锁 15 分钟——这是一个成本极低的拒绝服务。按组合计数后，攻击者只能锁住「受害者 clientId + 攻击者自己的 IP」，对受害者没有影响。代价是持有正确密钥的合法用户在换网络后不受旧锁定影响，这正是想要的结果。

**状态存放**：失败计数与锁定到期时间都放在实例内存（与 5.2.6 的 L1 令牌桶、5.2.7 的 IP 滑动窗口同口径），多实例时按实例数放大，不在 `wx_clients` 写单值 `lockedUntil`——单值字段无法表达组合维度，写库会丢掉 IP 约束并造成合法设备被锁死。需要跨实例一致的状态只放在 `wx_circuits`（见 6.8）等集合中。

**B 类（会话请求）**

| 序号 | 校验 | 失败响应 |
|------|------|----------|
| 1 | `Authorization` 为 Bearer 且格式合法 | 401 `AUTH_INVALID` |
| 2 | `sha256(sessionToken)` 命中 `wx_sessions` | 401 `AUTH_INVALID` |
| 3 | session 未过期且 `status === 'active'` | 401 `AUTH_INVALID`（客户端应静默续期） |
| 4 | 所属客户端 `status === 'active'` | 403 `AUTH_FORBIDDEN`（设备已被停用） |
| 5 | 动作命中客户端 `actions` | 403 `AUTH_FORBIDDEN` |
| 6 | 账号命中客户端 `accounts` | 403 `AUTH_FORBIDDEN` |
| 7 | 非幂等动作已带幂等键 | 400 `IDEMPOTENCY_KEY_REQUIRED` |
| 8 | 限流与配额 | 429 `RATE_LIMITED` |

**`X-Wx-Action` 的定位**：它是**冗余日志标记**。服务端只信 body 的 `action`，该头不参与路由、鉴权与授权判定。两者不一致时以 body 为准，并记一条 `actionMismatch` 事件用于发现客户端实现错误，但**不因此拒绝请求**——拒绝会让一个纯日志字段变成新的错误来源。

**为什么错误信息要粗粒度**：若区分「签名错」与「密钥错」，攻击者可据此判断 clientSecret 是否猜对，形成探测通道。

#### 5.2.4 nonce 防重放

仅作用于 A 类签名请求（会话请求不带 nonce，其抗重放依赖 TLS 与短有效期）：

- 以 `wx_nonces` 主键 `clientId:nonce` **插入占位**，写入冲突即重放。
- 必须先占位后执行：先查后写会留出并发竞态窗口，同一 nonce 的两次请求可同时通过。
- 记录带 `expireAt = now + 2 × 时间窗 + 60s`，由 TTL 索引自动清理，覆盖时钟漂移。

#### 5.2.5 授权模型

```
客户端（clientId）
  ├── actions:  ["draft.*", "material.*", "menu.*", "datacube.*", "comment.*",
  │              "user.*", "tag.*", "qrcode.*", "showqrcode"]
  └── accounts: ["zhai-main", "zhai-backup"]
```

- **动作级**：支持通配 `draft.*`；读-only 客户端可剔除 `draft.add`、`freepublish.submit`、`mass.*`。
- **账号级**：`account` 必须在该客户端绑定列表内，越界即 403。
- **不支持裸 `*`**：只接受 6.3 定义的尾部 `.*` 前缀通配。`actions: ["*"]` 在加载客户端记录时直接判为非法配置，按未授权处理并告警。
- **默认拒绝**：动作未登记、动作未授权、账号未绑定，一律拒绝，不做「宽松兜底」。

#### 5.2.6 分级限流与配额

四道闸门依次生效，前一道拦下就不再进入下一道：

| 层级 | 位置 | 手段 | 拦截目标 |
|------|------|------|----------|
| L0 体积闸门 | 接入层，JSON 解析前 | `Content-Length` + 实际字节双重判断；请求体 ≤ `CLOUDBASE_MAX_BODY_BYTES`（默认 5.5 MiB），`file` 解码后 ≤ `WECHAT_MAX_MEDIA_BYTES`（默认 4 MiB） | 大包打爆实例内存 |
| L1 实例令牌桶 | 云函数实例内存 | 每客户端 QPS + 突发容量 | 瞬时高频（误触、死循环、脚本跑飞） |
| L2 分布式日配额 | `wx_quota` 原子自增 | 读 / 写 / 上传 / 发布四档独立计数 | 总量失控、上游额度耗尽 |
| L3 上游额度预判 | 转发层前置 | 群发、素材等硬额度单列 | 不可逆的额度消耗 |

**L1 令牌桶参数**

| 客户端类型 | QPS | 突发容量 | 说明 |
|------------|-----|----------|------|
| 家庭主客户端 | 5 | 10 | 单人在面板上操作的实际峰值 |
| 只读 / 巡检客户端 | 2 | 4 | 仅查询类动作 |
| 批处理客户端（粉丝同步） | 8 | 20 | 拉取型任务，需要短时爆发 |

实例内算法（无锁、无外部依赖）：

```
tokens = min(burst, tokens + elapsedMs * qps / 1000)
if (tokens < 1) 拒绝（429）
tokens -= 1
```

**L2 日配额**

| 维度 | 主客户端默认 | 计数时机 | 超限行为 |
|------|--------------|----------|----------|
| `read` | 5000 / 日 | 每次只读动作 | 429 |
| `write` | 300 / 日 | 每次写动作（不含上传与发布） | 429 |
| `upload` | 100 / 日 | `material.add_material` | 429 |
| `publish` | 5 / 日 | `freepublish.submit`、`mass.sendall` | 429，并提示额度由公众号主体决定 |

**严格计数与允许超发**

- `read` / `write`：先 `inc` 后读判断，允许超发至多「并发数 − 1」条。家庭场景并发低，误差可接受，换来无锁实现。
- `upload` / `publish`：额度稀缺且不可逆，改用「预留 → 执行 → 回滚」——先以唯一键插入预留记录，插入失败即视为额度已占满；执行失败则回滚计数。预留记录带 `expireAt`（次日 0 点后 1 小时）：若实例在执行途中被平台强制终止而来不及回滚，预留随 TTL 清理；当日额度不返还，属于可接受的少量泄漏。

**配额按逻辑请求计，不按物理尝试计**

Token 刷新与内部重试产生的额外上游调用**不重复扣配额**。否则一次网络抖动会吃掉 3 份额度，与「限制用户意图」的初衷背离。配额在鉴权通过后扣一次，后续内部重试不再扣。

**限流响应**

```json
{
  "ok": false,
  "requestId": "8f3a1c2b",
  "action": "draft.add",
  "data": null,
  "error": {
    "code": "RATE_LIMITED",
    "errcode": null,
    "message": "调用过于频繁，请 30 秒后重试",
    "retryable": true,
    "retryAfterSeconds": 30
  },
  "meta": { "attempts": 0, "durationMs": 1 }
}
```

HTTP 状态 `429` 并带 `Retry-After` 头，响应体仍是 5.1 的统一契约（六字段齐全）。`attempts` 为 0 表示请求在到达上游之前就被拦下。

**429 不参与重试**——它属于「预期内的拒绝」，重试只会放大压力。

**多实例一致性**：L1 是实例级（每实例独立桶），全局总 QPS 上限约等于「实例数 × 单实例 QPS」。家庭场景实例数通常为 1~3，可接受。若需全局严格 QPS，把桶状态迁到 `wx_quota` 的秒级键（用成本换精度），当前不启用。IP 滑动窗口计数（5.2.7）同为实例级，放大倍数相同；熔断状态不在此列——它落在 `wx_circuits` 集合，跨实例一致（见 6.8）。

#### 5.2.7 IP 访问控制与自动封禁

**先划清能力边界（不夸大）**

| 攻击类型 | 应用层能否防 | 说明 |
|----------|--------------|------|
| 应用层滥用：签名爆破、配对码爆破、接口扫描、死循环客户端 | **能** | 本节机制 |
| 流量型 DDoS：SYN flood、UDP 放大、带宽打满 | **不能** | 发生在网关之前，需云厂商高防；应用层只能减少「到达函数的请求数」 |
| 费用型攻击：海量格式合法的请求 | 部分 | 靠并发上限 + 日配额 + 预算告警（见 10.3） |

三层结构，处置对象不同：

| 层 | 处置对象 | 手段 | 存储位置 |
|----|----------|------|----------|
| 接入闸门 | **未认证**来源 IP | 滑动窗口计数 + 软封禁 | 实例内存（超阈值才落库） |
| 身份闸门 | 已知客户端 | 失败计数 + 客户端停用 | `wx_clients.failedAttempts` |
| 手动名单 | 任意 IP | 黑名单 / 白名单 | `wx_ip_guard` |

**来源 IP 的取值与信任边界**

整个 IP 闸门建立在「能拿到可信的客户端 IP」之上，因此先把它划清：

- **只取网关注入的来源地址**（云函数事件上下文中的来源 IP 字段；确切字段名以 M1 的 T-38 实测为准）。**不读取** `X-Forwarded-For`、`X-Real-IP` 等客户端可写的请求头——否则攻击者可以伪造来源，让任意地址被封禁，或每个请求换一个 IP 绕过限流并撑爆内存计数。
- IPv4 与 IPv6 分别规范化为标准写法后再哈希；哈希输入带命名空间前缀 `ip:v1:`，避免与其它摘要键碰撞。
- **取不到来源 IP 时按「未知来源」处理**：只受阶段一的频率闸门约束，**不写入**任何 IP 名单，避免把空值键封禁后波及所有未知来源。
- 局限如实声明：经运营商级地址转换出口的多个用户共享同一公网 IP，IP 只是辅助信号，不能作为身份依据。

**两阶段判定**

IP 判定被鉴权动作切成两段：鉴权之前只能依据「请求是否携带凭据」这种不查库就能得到的信息；鉴权之后才能确认请求确实未通过认证。已通过认证的请求不进入阶段二，因此「已认证流量永不被 IP 封禁」由流程本身保证，不依赖任何例外分支。

```
阶段一 · 鉴权之前
1. allow 白名单命中                 → 跳过全部 IP 判定
2. 请求未携带任何凭据（无 Authorization、无签名头）
   且该 IP 的未认证计数触发软封      → 429 RATE_LIMITED
3. 其余（携带了凭据头的请求）       → 进入鉴权层

阶段二 · 鉴权之后，仅对未通过认证的请求执行
4. 按来源 IP 记一次未认证失败
5. block 黑名单命中且未过期         → 403 IP_BLOCKED
6. 未认证累计触发硬封阈值           → 写入 block 并返回 403 IP_BLOCKED
7. 其余                              → 返回原鉴权失败结果（401 / 403 / 429）
```

阶段一的软封只会拦下「没有携带任何凭据」的请求，这类请求本来就不可能通过鉴权。携带凭据的请求一律进入鉴权层，由鉴权结果决定后续。

白名单仍然排在最前：它既是运维的逃生通道（防止把自己锁死），也是误封时的临时解法。

**阶梯封禁策略**

| 触发条件 | 处置 | 时长 | 升级依据 |
|----------|------|------|----------|
| 单 IP 60 秒内 > 60 次（未携带凭据的请求） | 软封 | 60 秒 | 频率 |
| 单 IP 10 分钟内 > 300 次（未携带凭据的请求） | 软封 | 5 分钟 | 持续频率 |
| 签名失败累计 10 次 / 10 分钟（单 IP） | 硬封 | 10 分钟 | 认证失败 |
| 配对码错误累计 5 次 / 10 分钟（单 IP） | 硬封 | 15 分钟 | 认证失败 |
| 未携带凭据访问任意路径（含不存在的路径）累计 > 100 次 / 10 分钟 | 硬封 | 1 小时 | 明确的扫描特征 |
| 24 小时内被硬封累计 3 次 | 硬封 | 6 小时 | 累犯升级 |
| 24 小时内被硬封累计 5 次 | 硬封 | 24 小时 | 累犯上限 |
| 管理端手动加入 | 硬封 | 按参数，默认 7 天 | 人工判断 |

**关键原则：已通过认证的流量永不因 IP 被封禁。** 已鉴权请求的异常一律按 `clientId` 处置（限流、停用），绝不升级为 IP 封禁——家庭动态 IP 会被运营商复用到其他用户，按 IP 封禁会误伤无关的人。

已认证请求调用了未登记动作（`ACTION_UNKNOWN`）也属于这种情况：只记日志与计数告警（8.2），不触发 IP 封禁。

**误封保护（针对动态 IP 场景）**

| 风险 | 保护措施 |
|------|----------|
| CGNAT 共享出口 IP 被他人连累 | 只封「未认证且行为异常」的源；携带有效凭据的请求不进入阶段二，也不计入阶段一的软封计数 |
| 自家 IP 变更后撞上旧封禁 | 封禁记录带 `blockedUntil`，最长 24 小时自动失效 |
| 运维把自己锁死 | `allow` 白名单优先级最高，且名单变更必须持已认证会话 |
| 攻击者试探阈值 | 响应不透露阈值与剩余次数，只给统一文案 + `retryAfterSeconds` |

**存储与性能**

- 集合 `wx_ip_guard`，`_id = sha256('ip:v1:' + 规范化 IP)`：只存哈希不存明文 IP——IP 属个人信息，仅用于安全目的，哈希后仍可精确命中，泄露时不可还原。代价是运维需借助日志中的 `clientIp` 配合排查。
- 字段：`level`（`allow` / `block`）、`strikeCount`、`blockedUntil`、`reason`、`firstSeenAt`、`lastSeenAt`、`expireAt`。`allow` 记录不带 `expireAt`（长期有效）；`block` 记录必须带。
- 计数在**实例内存**做滑动窗口（`Map<ip, { count, windowStart }>`），阶段一与阶段二各自计数，**只有超过阈值才写库**——否则每个请求都要一次数据库写，代价远高于收益。多实例时每个实例各计各的，触发阈值所需的请求总量按实例数放大；落库后的黑名单对全部实例生效。
- 黑名单读取做 **30 秒进程内缓存**，避免每请求查库。因此解封最迟 30 秒生效。
- 内存 Map 必须设上限（如 1 万条）并做 LRU 淘汰：攻击者可用海量随机 IP 把内存撑爆，这是该机制自身的攻击面。

**管理端点**

| 方法 | 路径 | 用途 |
|------|------|------|
| GET | `/v1/security/ips` | 分页列出封禁与白名单（`level`、`limit`、`cursor`），返回哈希前缀与最后活跃时间 |
| POST | `/v1/security/ips` | 加入名单：`{ ip, level: 'block' \| 'allow', durationSeconds?, reason }` |
| DELETE | `/v1/security/ips/{ip}` | 解封或移除白名单（明文 IP 入参，服务端哈希后定位） |

三个端点均需 B 类会话，且只允许 `group` 内的 owner 客户端调用（`role` 字段见 5.4）；每次增删都写审计事件（谁、何时、对哪个 IP、原因），审计事件落在 `wx_request_logs`，以 `eventType: 'audit'` 与普通请求日志区分。

### 5.3 转发层

#### 5.3.1 动作表结构

每个动作一条不可变记录，类型定义在 `src/types.ts`：

```ts
/** 单条转发规则：不可变，表内即白名单 */
interface ActionRule {
    /** 上游相对路径，唯一来源 */
    readonly path: string
    readonly method: 'GET' | 'POST'
    /** token：注入 access_token；none：跳过（showqrcode） */
    readonly auth: 'token' | 'none'
    /** 决定是否允许自动重试 */
    readonly idempotent: boolean
    /** 允许从客户端透传的 query 键白名单 */
    readonly query: readonly string[]
    /** default（8s）或 upload（45s） */
    readonly timeout: 'default' | 'upload'
    /** 上游可能返回二进制（仅作提示；实际以响应 Content-Type 判定） */
    readonly binary: boolean
    /** multipart 上传 */
    readonly upload: boolean
    /** 参与写入配额与更严限流 */
    readonly write: boolean
    /** 非幂等动作回放时保留的业务标识字段；幂等动作为空数组 */
    readonly replayFields: readonly string[]
    /** 已标记废弃：仅记告警，仍可调用 */
    readonly deprecated: boolean
}
```

`write`、`idempotent`、`replayFields` 三项在动作表里**必填、不设默认值**：把写动作误标成只读会让它按更宽松的配额和重试策略执行，是失败方向朝着不安全一侧的默认值。

表内即白名单，未登记动作一律 404 `ACTION_UNKNOWN`，**不做路径透传**。`readonly` 修饰符让「动作表不可变」由编译器保证，运行期再用 `Object.freeze` 兜一层。

#### 5.3.2 上游请求构造

```
params = new URLSearchParams()
if (action.auth === 'token') params.set('access_token', token)
for (key of action.query)
    if (clientQuery[key] !== undefined) params.set(key, clientQuery[key])
url = CONFIG.wechatApiOrigin + action.path
if (params.size > 0) url += '?' + params.toString()
```

参数统一经 `URLSearchParams` 拼接：分隔符与编码由它负责，免 token 动作（`showqrcode`）也能得到正确的 `?ticket=` 形式。

约束：

- 基址固定取自配置，路径只来自动作表，二者都不接受客户端输入。
- Token 只出现在 query，**不写日志、不进错误消息**。
- `access_token` 由服务端覆盖写入，客户端即便在 `query` 里传了也会被丢弃。

#### 5.3.3 access_token 集中管理

```
getToken(account)
  ├─ 1 进程内 Map 命中且未进入提前刷新窗口 → 返回
  ├─ 2 进程内 singleflight 命中 → 复用同一 Promise
  ├─ 3 读 wx_tokens/{appid}
  │     ├─ 有效（expiresAt > now + 300s）→ 回填内存缓存并返回
  │     └─ 无效 / 不存在 → 进入第 4 步
  └─ 4 抢刷新权（先 CAS，抢到才有资格调微信）
        updateWhere({ _id: appid, version: oldVersion },
                    { refreshTokenAt: now, refreshedBy: instanceId, version: oldVersion + 1 })
        ├─ 抢到（updated === 1）
        │     ├─ 调微信换取 Token（模式见下）
        │     ├─ 成功 → 写入 { accessToken, expiresAt, refreshTokenAt: null, version: oldVersion + 2 }
        │     └─ 失败 → 清除 refreshTokenAt（释放刷新权）并抛错；不写 Token、不缓存
        └─ 没抢到（updated === 0）→ 等待他人刷新结果
              ├─ 每 100ms 重读 wx_tokens/{appid}，最多等 5 秒
              ├─ 读到有效 Token → 采用
              ├─ refreshTokenAt 距今超过 15 秒（持有者已死）→ 回到第 4 步重新抢权
              └─ 超时 → 抛 TOKEN_REFRESH_BUSY（retryable = true，不扣配额）
```

换取模式由 `WECHAT_TOKEN_MODE` 决定：`standard` 调 `GET /cgi-bin/token?grant_type=client_credential&appid=…&secret=…`；`stable` 调 `POST /cgi-bin/stable_token`（body `{ grant_type: 'client_credential', appid, secret, force_refresh: false }`）。

**为什么必须先抢权再调微信**：`/cgi-bin/token` 每调用一次就签发一个新值，旧值立即失效。如果两个实例都先调微信、再写库，微信侧已经签发了两次，先签发的那一个此刻已经作废；后写的库值即便被 CAS 采纳，也是一个无效 Token。互踢发生在微信那一侧，写库顺序管不到它。因此顺序必须是「先用 CAS 抢到唯一调用权，抢到的实例才去调微信」，其余实例等库里的结果。刷新权带 15 秒时效，持有者中途死掉不会把所有人卡死。

**有效期策略**：微信给 7200 秒，提前 300 秒视为过期，为在途请求留余量。

**失效重试**：收到 `40001` / `40014` / `42001` 时，作废该账号缓存 → 重新取 token → 重试**一次**。仅一次，防死循环。

**对第三方工具的局限（如实声明）**：抢刷新权只能保证**本平台内部**不互相顶掉。公众号若另有第三方工具在刷新 Token，云端持有的值仍会被对方顶掉，表现为周期性的 `40001`。这种情况靠 8.2 的 `tokenRefreshed` 频次告警发现，处置方式见 10.2；`stable_token` 模式能否与第三方工具共存，须在 M0 实测后才能下结论。

#### 5.3.4 重试状态机

```
for attempt in 1..maxAttempts:
    result = callUpstream(action, token, body)      // 网络错误也归入 result，带 delivery 标记
    if result.ok: return result
    cls = classify(result.errcode, result.delivery)
    if (!cls.retryable) throw
    if (!action.idempotent && result.delivery !== 'notDelivered') throw   // 非幂等：仅确定未送达才可重试
    if (attempt === maxAttempts) throw
    if (cls.refreshToken) { invalidateToken(appid); token = getToken() }
    sleep(backoff(attempt) * jitter)                // 200ms, 600ms, ±20%
throw last
```

**`delivery` 的判定**（每次调用上游后都会给出，三者取一）：

| 失败形态 | `delivery` | 含义 | 非幂等动作 |
|----------|-----------|------|-----------|
| DNS 解析失败、连接被拒绝、TLS 握手失败 | `notDelivered` | 请求没有发到上游业务逻辑 | 可重试 1 次 |
| 已拿到上游 HTTP 响应（含业务错误码、4xx、5xx） | `delivered` | 上游已处理 | 按错误分类决定 |
| 请求发出后读响应超时、连接中途断开、响应不是 JSON | `uncertain` | 无法判断上游是否执行 | **不重试** |

**为什么非幂等动作超时不重试**：读写超时无法判断上游是否已执行。`draft.add` 重试会凭空多一条草稿，`freepublish.submit` 重试会二次群发，这两类事故都不可撤销。此类场景由幂等键兜底（见 5.3.5）。

#### 5.3.5 幂等键

```
占位：insertDoc(wx_idempotency, { _id: sha256(clientId + ':' + action + ':' + key),
                                  status: 'pending', expireAt, createdAt })
  ├─ 插入成功 → 执行
  │     ├─ 成功 → 写回 { status: 'done', result: 回放字段, completedAt }
  │     └─ 失败 → 写回 { status: 'failed', errorCode, completedAt }
  └─ 主键冲突 → 读记录
        ├─ done     → 回放首次结果（meta.replayed = true），不再调用上游
        ├─ failed   → CAS 把 failed 改回 pending 后重新执行（允许同键重试）
        ├─ pending 且创建未满 10 分钟 → 409 IDEMPOTENT_INFLIGHT（客户端退避后重试）
        └─ pending 且已满 10 分钟     → 不自动重占，见下方「超时占位」
```

**三个状态缺一不可**：只有 `pending → done` 两态时，首次执行失败（微信返回 `45009`、网络错误）会让记录停在 `pending`，客户端在 10 分钟内的每次重试都收到 409。`failed` 状态让失败的键可以被同一个键重新执行，这才是客户端重试时期待的语义。

**回放只存业务标识，不存正文**：`result` 只保留动作表 `replayFields` 列出的字段（如 `draft.add` 的 `media_id`、`freepublish.submit` 的 `publish_id`、`material.add_material` 的 `media_id` 与 `url`）。回放时 `data` 由这些字段组成；若动作没有任何回放字段，回放 `data: null` 并带 `meta.replayed: true`。这与 8.1「不落正文」一致——幂等集合不会成为业务响应的副本库。

**超时占位**：`pending` 满 10 分钟意味着首次执行的结果未知（执行实例可能在上传途中被平台终止）。此时**不自动重新占位**：自动重占会在首次其实已成功的情况下产生重复草稿或二次群发。处置方式是继续返回 409 并带 `retryAfterSeconds`，同时写一条 `IDEMPOTENCY_STUCK` 告警事件；人工到公众号后台核对是否已产生实体，再由管理脚本把该记录改为 `failed`（允许重试）或 `done`（已成功，作废该键的后续请求）。

#### 5.3.6 错误归一

统一为 `ProxyError { code, status, errcode, message, retryable, retryAfterSeconds, kind }`：

- `errcode` 为 `null` 表示**网络层失败**（没拿到平台响应），此时按 `delivery` 区分 `notDelivered`（未送达）与 `uncertain`（不确定）两类，`retryable` 取值见 5.3.4，且不刷新 token。
- 平台错误码按表映射中文文案，**不透出英文 errmsg**。
- 文案表与项目现有 `client.ts` 的四张提示表（通用 / 菜单 / 留言 / 素材 / 草稿 / 发布）合并为一份，避免两处口径漂移。

### 5.4 存储层

**访问封装**：所有集合操作收敛为 `getDoc / setDoc / insertDoc / updateDoc / updateWhere / incField / removeDoc / queryDocs` 八个显式动作，业务层不持有 db 实例。

> `queryDocs` 是实施阶段补的第 8 个动作：`/v1/auth/devices`（按 `group` 列出本组设备）与 `/v1/security/ips`（按 `level` 分页列名单）都是平台自有数据、无上游可透传，靠主键读取无法实现。它的条件对象只接受固定字段名与值，不拼接表达式，与 6.5「不拼接 where 条件」一致。

**为什么 `insertDoc` 要独立**：nonce 与幂等记录依赖「主键冲突」语义实现先占位后执行，不能先查后写。

**为什么 `updateWhere` 返回受影响条数**：这是 version CAS 的唯一判据——抢刷新权、幂等记录从 `failed` 改回 `pending`、半开探测权都靠它。`updated === 0` 必须被当作「我输了，读别人的」，不能忽略。

**SDK 选择**：云函数内使用 `@cloudbase/js-sdk`（**v3，且不低于 3.1**）访问数据库。v3 是当前最新大版本，兼容 v2 的调用方式并与 HTTP API 全面对齐；**自 3.1 起内置 Node.js 适配器**，云函数环境无需额外安装 `@cloudbase/node-sdk`（该包已停止维护，禁止引入）。版本下限写进 `package.json` 的依赖约束，避免锁文件回退到没有 Node 适配器的旧版本。

**数据库不可用时的只读缓存兜底**：鉴权、会话、配额、幂等全部依赖数据库，数据库一旦抖动就是全站不可用，因此保留一层只读缓存。客户端档案与账号映射在首次读取后缓存 60 秒；数据库回源失败且缓存里有该客户端的有效档案时，放行**会话校验已通过**的请求，同时跳过配额自增、拒绝全部非幂等写动作，并写一条 `eventType: 'alert'` 日志。**实现边界（2026-11-30 核对）**：会话校验在缓存兜底之前用 `getDoc(wx_sessions)` 实时读库，数据库不可用时直接抛 `StoreUnavailableError` → 500 `INTERNAL_ERROR`，不会进入 stale 客户端缓存；A 类签名请求同样先实时读 `wx_clients`。因此原设计中「被吊销会话最长仍可用 60 秒」的缺口在当前实现下不成立。stale 缓存仅用于「鉴权刚通过后客户端档案回源失败」，此时入口跳过配额自增、拒绝非幂等写动作；设备主动停用由 `invalidateClientCache` 即时失效，不受 60 秒 TTL 影响。

**索引与 TTL**：

| 集合 | 索引 | 说明 |
|------|------|------|
| `wx_clients` | 主键 `_id = clientId` + `group + status` 组合 | 主键即查询键；`group` 用于列出本组设备 |
| `wx_pairings` | 主键 `_id = sha256(code)` + `expireAt` TTL | 配对码，10 分钟过期，一次性（`used` 字段 CAS） |
| `wx_sessions` | 主键 `_id = sha256(token)` + `expireAt` TTL + `refreshHash` 唯一 + `clientId + status` 组合 | 会话与刷新令牌都只存哈希；`expireAt` 取 session 与 refresh 两个到期时间中较晚者，判定时分别比较 |
| `wx_accounts` | 主键 `_id = alias` + `appid` 唯一 | 防重复登记同一公众号 |
| `wx_tokens` | 主键 `_id = appid` | `version` 供抢刷新权 CAS；`refreshTokenAt` 为刷新权时效 |
| `wx_nonces` | 主键 + `expireAt` TTL | 自动清理 |
| `wx_idempotency` | 主键 + `expireAt` TTL + `status + createdAt` 组合 | 24 小时；组合索引用于排查超时占位 |
| `wx_quota` | 主键 `_id = clientId + ':' + 日期 + ':' + 档位` + `expireAt` TTL | 35 天；`upload` / `publish` 的预留记录以 `…:reserve:幂等键` 为键 |
| `wx_ip_guard` | 主键 `_id = sha256('ip:v1:' + IP)` + `blockedUntil` + `expireAt` TTL | IP 黑 / 白名单；封禁最长 24 小时自动失效，白名单不过期 |
| `wx_circuits` | 主键 `_id = account + ':' + 动作范围` | 熔断状态，跨实例一致；无 TTL，到期后由下一次请求改回闭合 |
| `wx_request_logs` | 主键 + `createdAt` TTL + `clientId + createdAt` 组合 + `eventType` | 30 天；`eventType` 区分请求日志、审计事件与告警事件 |

**关键字段定义**

此前 `group`、`owner`、`failedAttempts` 等字段散落在各章描述里，初始化数据中又没有对应项。下表作为字段口径的唯一来源；9.7 的初始化数据与本表保持一致。

| 集合 | 字段 |
|------|------|
| `wx_clients` | `_id`（即 `clientId`，形如 `dev-xxxxxx`）、`deviceId`（插件生成的稳定设备标识，用于「同设备多窗口」计数）、`group`（设备分组，默认 `home`）、`role`（`owner` / `member`，仅 `owner` 可调用访问控制端点）、`deviceName`、`status`、`secretCipher`、`secretCipherNext`、`actions`、`accounts`、`qps`、`burst`、`dailyQuota`、`failedAttempts`、`createdAt`、`lastSeenAt` |
| `wx_sessions` | `_id`、`clientId`、`deviceId`、`status`、`refreshHash`、`expiresAt`、`refreshExpiresAt`、`lastSeenAt`、`ua`、`createdAt` |
| `wx_pairings` | `_id`、`group`、`used`、`usedByClientId`、`expiresAt`、`createdAt` |
| `wx_accounts` | `_id`（即别名）、`appid`、`secretCipher`、`verified`、`status`、`note`、`createdAt` |
| `wx_tokens` | `_id`、`accessToken`、`expiresAt`、`version`、`refreshTokenAt`、`refreshedBy`、`updatedAt` |
| `wx_idempotency` | `_id`、`clientId`、`action`、`status`（`pending` / `done` / `failed`）、`result`（仅回放字段）、`errorCode`、`createdAt`、`completedAt`、`expireAt` |
| `wx_quota` | `_id`、`count`；预留记录另含 `expireAt` |
| `wx_circuits` | `_id`、`state`（`open` / `probing`）、`until`、`failures`、`openedAt`、`updatedAt` |
| `wx_request_logs` | 8.1 所列字段 + `eventType`（`request` / `audit` / `alert`） |

**集合权限**：全部设为「仅管理端可读写」，禁止客户端 SDK 直连，只有云函数以服务端身份访问。

**敏感字段只存哈希或密文**：`wx_sessions._id` 与 `wx_pairings._id` 都是摘要，库里没有任何可直接使用的令牌明文；`wx_ip_guard._id` 是 IP 摘要（个人信息不明文留存）；`wx_clients` / `wx_accounts` 的秘密字段是 AES-GCM 密文。

---

## 6. 安全策略

### 6.1 威胁模型与对策

| 威胁 | 场景 | 对策 | 生效层 |
|------|------|------|--------|
| 凭据泄露 | clientSecret 被他人获取 | 动作白名单 + 账号绑定 + 日配额 + 可即时停用；双密钥窗口轮换 | 鉴权层 |
| 重放攻击 | 抓包后重发请求 | 时间窗 ±300s + nonce 主键占位，冲突即拒 | 鉴权层 |
| 篡改请求 | 改草稿正文或目标账号 | body 摘要参与签名，改任何字段即验签失败 | 鉴权层 |
| 中间人 | 链路被劫持 | 全程 HTTPS（TLS ≥ 1.2），客户端校验证书 | 接入层 |
| 越权调用 | 用 A 账号凭据操作 B 账号 | 账号别名绑定校验，appid 不下发客户端 | 鉴权层 |
| 密钥外泄 | 数据库被读 | AppSecret 仅存 AES-256-GCM 密文，主密钥在环境变量 | 存储层 |
| SSRF | 让平台请求任意地址 | 路径只来自服务端动作表，禁止客户端传 host/path | 转发层 |
| 日志二次泄露 | 日志库被读 | 只记元数据，不记正文、token、secret、完整请求头 | 存储层 |
| 费用失控 | 高频调用打满云函数 | 令牌桶 + 日配额 + 并发上限 + 熔断 | 鉴权层 |
| 高频爆破与扫描 | 猜签名、猜配对码、探测动作 | IP 两阶段闸门 + 阶梯封禁 + 黑 / 白名单 | 接入层 |
| 来源伪造 | 伪造 `X-Forwarded-For` 让他人被封，或换 IP 绕过限流 | 只取网关注入的来源地址，不读客户端可写请求头 | 接入层 |
| 重复刷新互踢 | 多实例同时发现 Token 过期 | 先 CAS 抢刷新权，抢到的实例才调微信 | 转发层 |
| 重试造成重复实体 | 超时后重发 `draft.add` / `freepublish.submit` | 强制稳定幂等键 + 不确定送达不重试 | 转发层 |
| 锁定被滥用 | 用他人 `clientId` 发错误签名使其被锁 | 锁定按「clientId + 来源 IP」组合计数 | 鉴权层 |
| 解析炸弹 | 超大嵌套 JSON 打爆实例 | body 体积 + 嵌套深度 + 键数量三重限制 | 接入层 |
| 上传伪装 | 传可执行文件冒充图片 | MIME 白名单 + 文件头魔数校验 | 转发层 |
| 依赖投毒 | 第三方包被植入恶意代码 | 运行时仅 1 个依赖、锁版本、禁 postinstall | 构建层 |
| 内部误操作 | 脚本跑飞连发群发 | 只读客户端拆分 + `publish` 独立日配额 | 鉴权层 |

### 6.2 登录认证与会话生命周期

#### 6.2.1 策略选型

| 方案 | 机制 | 优点 | 缺点 | 结论 |
|------|------|------|------|------|
| A 长期密钥 + 每请求签名 | clientId/secret 直接用于所有请求 | 无状态、无需会话存储、实现最简单 | 长期凭据暴露面大且无吊销粒度（泄露即长期有效）；无法按设备审计；每请求都在使用长期秘密 | 不采用 |
| B 账号密码 + 会话 | 用户名密码登录换 session | 交互熟悉 | 需管理密码、重置流程、撞库防护；单用户场景属于过度设计 | 不采用 |
| C 一次性配对 + 短期会话 | 配对码换设备凭据 → 换短期 session | 无密码；可即时吊销到设备级；泄露窗口仅 2 小时；可审计「哪台设备」 | 需会话存储与续期逻辑 | **采用** |

选型依据：本平台服务对象是「自己的一到几台设备访问自己的公众号」，不需要多用户体系，但确实需要**设备级吊销**与**短泄露窗口**——这两点正好是方案 C 相对 A 的增量价值。

#### 6.2.2 三层凭据

| 层级 | 凭据 | 有效期 | 存储位置 | 用途 |
|------|------|--------|----------|------|
| L1 配对码 | 8 位字母数字 | 10 分钟，一次性 | 不入库明文，只存 `sha256` | 换取设备凭据 |
| L2 设备凭据 | `clientId` + `clientSecret`（32 字节） | 长期，可吊销 | 客户端 `SecretStorage`（OS 密钥链） | 建立会话、续期 |
| L3 会话令牌 | `sessionToken`（32 字节）+ `refreshToken` | session 2 小时 / refresh 30 天 | `sessionToken` 仅内存；`refreshToken` 存 `SecretStorage` | 业务请求 |

**为什么设备凭据不能直接用于业务请求**：长期凭据一旦被内存转储、日志误打或调试器读取，攻击窗口是永久的；而会话令牌 2 小时过期、可即时吊销，且库里只存哈希。

**为什么 refreshToken 不放 `globalState`**：`globalState` 以明文 JSON 落在磁盘上。`refreshToken` 有效期 30 天，属于长期凭据，放进明文存储等于给「泄露窗口仅 2 小时」开了后门；它与 `clientSecret` 一样进 `SecretStorage`。`sessionToken` 2 小时过期，只留在内存，插件重启后重新登录。

#### 6.2.3 配对流程（首次绑定）

```
管理端（scripts/issue-pairing-code.ts，在运维本机运行）
  │ 生成配对码：8 位、TTL 10 分钟、一次性
  │ 写入 wx_pairings（只存 sha256(code)）
  ▼
插件「绑定设备」对话框
  │ 用户输入配对码 + 设备名
  │ POST /v1/auth/pair  { pairingCode, deviceName }
  ▼
云端
  ├─ 校验码存在、未过期、未使用 → CAS 标记 used=true（冲突即拒绝）
  ├─ 生成 clientId（dev-xxxxxx）与 clientSecret（32 字节随机）
  ├─ 写 wx_clients（secretCipher 密文、group、role、deviceName、status=active）
  └─ 返回 { clientId, clientSecret, accountHints }
  ▼
插件：clientSecret → SecretStorage；clientId / deviceId → globalState

配对请求只提交配对码与设备名，**不采集设备指纹**。设备指纹既不参与任何判定，收集了却不使用的信息不应采集。
```

约束：

- 配对码一次一用，**CAS 更新 `used` 保证原子性**，并发使用同一码只有一个成功。
- 配对码连续错误 5 次 → 该来源 IP 锁定 15 分钟。
- 配对请求不签名（此时还没有凭据），安全依赖「配对码 + 短 TTL + 一次性 + IP 限流」。
- 配对码只显示一次，不落日志、不进审计详情。

#### 6.2.4 会话建立、续期与登出

```
POST /v1/auth/session    （A 类签名请求，用 clientSecret）
  → { sessionToken, sessionExpiresIn: 7200,
      refreshToken, refreshExpiresIn: 2592000 }

业务请求：Authorization: Bearer <sessionToken>

续期：剩余 < 300 秒 → POST /v1/auth/refresh（A 类签名请求，body: { refreshToken }）
  → { sessionToken, sessionExpiresIn, refreshToken, refreshExpiresIn }
     新 sessionToken；refreshToken 一并轮换，旧值立即失效

登出：POST /v1/auth/logout（B 类请求）
  → 吊销当前 session，不影响其他设备
```

会话落库规则：

| 字段 | 说明 |
|------|------|
| `_id` | `sha256(sessionToken)`，**不存明文**——数据库被读也无法直接冒用 |
| `clientId` / `deviceId` | 归属，用于设备级吊销与审计 |
| `expiresAt` / `lastSeenAt` | 过期判定与活跃度；`lastSeenAt` 每次请求更新（可节流到 1 分钟） |
| `status` | `active` / `revoked` |
| `ua` | 客户端标识（`vscode/1.x win32`），仅用于展示 |

**refreshToken 也存哈希**，且轮换时旧的立即置 `revoked`——一次刷新只能用一次，防止被窃取后长期续命。

**refresh 重用检测**：续期时以 `sha256(refreshToken)` 查 `wx_sessions`。命中的记录若已是 `revoked`，说明这个刷新令牌被用了第二次——要么客户端重试时复用了旧值，要么令牌已被窃取。两种情况无法区分，一律按泄露处理：返回 401 `AUTH_REVOKED`，并吊销该设备的**全部**会话与刷新令牌；客户端清除本地会话，用 `clientSecret` 重新建立会话。为避免把网络重试误判为泄露，客户端对续期请求不自动重试。

#### 6.2.5 多窗口与多设备

| 场景 | 策略 |
|------|------|
| 同设备多窗口（VSCode 多开） | 允许同一 `deviceId` 最多 3 个并存 session，超出按 `lastSeenAt` LRU 吊销最旧 |
| 多设备（台式 + 笔记本） | 各自独立 `clientId` 与 session，互不影响；可单独吊销 |
| 同一配对码重复使用 | 拒绝（一次性 + CAS） |
| 设备丢失 / 电脑转手 | 管理端吊销该 `clientId` → 其全部 session 立即失效（`status=revoked`） |
| 整体重置 | 停用 `group` 下全部 `clientId`，客户端收到 403 后清除本地凭据 |

#### 6.2.6 失败与异常处置

| 情况 | 服务端响应 | 客户端动作 |
|------|------------|------------|
| 无 session / 已过期 | 401 `AUTH_INVALID` + `WWW-Authenticate: Bearer` | 静默 refresh；失败则回到「未登录」态 |
| refresh 已被吊销 | 401 `AUTH_REVOKED` | 清除本地凭据，提示重新配对 |
| 设备被停用 | 403 `AUTH_FORBIDDEN` | 提示「设备已被停用」，清除本地凭据 |
| 签名失败累计 5 次（`clientId` + 来源 IP 组合） | 429 `RATE_LIMITED`，该组合锁定 15 分钟 | 停止重试，提示检查系统时间 |
| 配对码错误累计 5 次 | 429 `RATE_LIMITED`，该 IP 锁定 15 分钟 | 提示重新生成配对码 |
| 时钟偏差导致「请求已过期」 | 401 `AUTH_INVALID` | 用 `/health` 的 `serverTime` 校准偏移后重试一次 |

**静默续期**：插件在每次调用前检查「剩余有效期 < 300 秒」，或后台每 30 分钟检查一次，刷新失败才提示，用户全程无感。

**时钟偏差处理**：`GET /health` 返回 `serverTime`（毫秒）与 `windowSeconds`。客户端首次连接或收到「请求已过期」时用它校准本地偏移，不依赖用户机器时间。

#### 6.2.7 签名与完整性

签名只用于 A 类请求（换会话与续期），不用于业务请求，理由见 5.2.1。

| 要素 | 设计 |
|------|------|
| 身份标识 | `X-Wx-Client-Id` 明文（非秘密） |
| 身份证明 | `X-Wx-Signature` = HMAC-SHA256(clientSecret, 规范化串) |
| 完整性覆盖 | 签名含 `sha256(rawBody)`，`action` / `account` / `query` / `body` 全在覆盖范围 |
| 时效性 | `X-Wx-Timestamp` 秒级，±300 秒窗口 |
| 唯一性 | `X-Wx-Nonce`，一次一用，落库冲突即重放 |
| 比较方式 | `timingSafeEqual`，禁止 `===` |
| 敏感动作强化（可选） | 用 `HMAC-SHA256(sessionToken, 'zhai-request-signing-v1')` 派生签名密钥，不直接复用令牌 |

**明确不做**：不做 IP 信任（客户端出口 IP 会变，且与「解决动态 IP」的初衷冲突）；不做短信/邮箱二次验证（单用户家庭场景，成本与收益不匹配）。

#### 6.2.8 管理端

平台没有独立的管理后台。「管理端」指在运维本机运行、以服务端密据直接访问数据库的 `cloudbase/scripts/` 脚本。它们的身份来自运维本机持有的环境密钥，不经过云函数的 12 个端点，也不在任何服务器上常驻。

| 操作 | 脚本 | 说明 |
|------|------|------|
| 生成配对码 | `scripts/issue-pairing-code.ts` | 输出 8 位配对码（只显示一次），写入 `wx_pairings`，10 分钟有效 |
| 初始化账号 | `scripts/init-data.ts` | 写入 `wx_accounts`，以及应急或脚本客户端用的 `wx_clients` 记录 |
| 加密密钥 | `scripts/encrypt-secret.ts` | 输出 `v1:iv:tag:data` 密文 |
| 停用 / 吊销设备 | `scripts/revoke-device.ts` | 置 `wx_clients.status = disabled`，并同时吊销其全部 session |
| 处置超时占位 | `scripts/resolve-idempotency.ts` | 人工核对后把超时 `pending` 记录改为 `failed` 或 `done` |
| 验证出口 | `scripts/verify-egress.ts` | M1 临时使用，验证后即删 |

约束：脚本所需的环境密钥只存在运维本机，不进版本库；每次运行都向 `wx_request_logs` 写一条 `eventType: 'audit'` 记录；脚本执行属于人工操作，结果由用户手工验证（见第 14 章）。

### 6.3 授权与最小权限

三级收敛，任一级不通过即拒绝：

```
客户端（能否调用平台）
  └── 动作（能调用哪些接口）
        └── 账号（能操作哪个公众号）
```

| 规则 | 说明 |
|------|------|
| 只支持 allow 列表，不支持 deny | 无「先授权再排除」的歧义，减少配置错误 |
| 通配仅支持尾部 `.*` | `draft.*` 合法；`*.add`、`dr*ft.add` 非法，避免意外扩大授权 |
| 裸 `*` 非法 | `actions: ["*"]` 不被接受，加载时判为非法配置并告警；需要宽授权时逐个写出前缀（如 `draft.*`、`datacube.*`） |
| 默认拒绝 | 动作未登记、动作未授权、账号未绑定，一律 403 |
| 停用即时生效 | 管理端停用设备时**同时**吊销其全部 session。session 按主键查询、不走缓存，拒绝立即生效；客户端档案的 60 秒缓存只影响该设备能否重新登录 |

**只读客户端示例**（用于脚本巡检、数据导出）：

```json
{
    "actions": ["menu.get", "user.get", "tag.list", "datacube.*", "draft.batchget", "comment.list"],
    "accounts": ["zhai-main"],
    "dailyQuota": { "read": 1000, "write": 0, "upload": 0, "publish": 0 }
}
```

### 6.4 密钥管理

| 对象 | 存储位置 | 形式 | 轮换方式 |
|------|----------|------|----------|
| `clientSecret` | `wx_clients.secretCipher` | AES-GCM 密文 | 双槽 `secretCipher` + `secretCipherNext` 并存，客户端切新值后清空旧槽 |
| 公众号 AppSecret | `wx_accounts.secretCipher` | AES-GCM 密文 | 后台重置后重写密文，并删除 `wx_tokens` 对应记录 |
| 主密钥 | 云函数环境变量 `CLOUDBASE_MASTER_KEY` | 32 字节 base64 | 支持 `MASTER_KEY_NEXT`：解密先试当前、失败试下一个，全量重加密后摘除旧密钥 |
| 客户端本地凭据 | 宿主 `SecretStorage` | 明文（OS 密钥链保护） | 随 clientSecret 轮换同步更新 |

**强约束**

- 主密钥不写代码、不写数据库、不写日志、不进版本库、不进 CI 变量明文。
- 主密钥丢失等于所有 AppSecret 不可解，必须在密码管理器留离线备份。
- 密文格式 `v1:iv:tag:data` 带版本前缀，为算法升级留出兼容分支。
- 客户端凭据**不得**写入 `settings.json` 或任何可被工作区覆盖的配置项（防止恶意仓库注入指向攻击者的凭据）。
- 进阶可选：把主密钥托管到 KMS，云函数运行时解密；当前用环境变量，成本更低，风险可控（环境变量仅运维可见）。

### 6.5 输入校验与注入防护

| 输入点 | 校验 | 失败处理 |
|--------|------|----------|
| `action` | 必须是动作表内的枚举值，不做模糊匹配 | 404 `ACTION_UNKNOWN` |
| `account` | `^[a-z0-9][a-z0-9-]{1,31}$` | 400 `BAD_REQUEST` |
| `query` | 只允许动作声明的键；**显式拒绝** `access_token` | 400 `BAD_REQUEST` |
| `body` | 必须是 JSON 对象；嵌套深度 ≤ 8；键数量 ≤ 200 | 400 `BAD_REQUEST` |
| `file` | MIME 白名单（见下表）+ 文件头魔数校验 + 解码后字节数 ≤ `WECHAT_MAX_MEDIA_BYTES` | 400 `BAD_REQUEST` |
| 幂等键 | 8~128 个可打印 ASCII 字符。云端只做格式校验，键是否按规则稳定派生由客户端负责 | 400 `BAD_REQUEST` |
| 路径 | 无客户端可控路径成分 | 不适用 |
| 日志字段 | 剔除 `\r\n` 与不可见控制字符 | 静默清洗 |

**上传 MIME 白名单**。各类素材的格式与大小限制以微信官方文档为准，由 T-02 核实；在核实之前只放开插件当前实际使用的三种图片格式。

| 类型 | MIME | 魔数（文件头字节） |
|------|------|--------------------|
| JPEG | `image/jpeg` | `FF D8 FF` |
| PNG | `image/png` | `89 50 4E 47 0D 0A 1A 0A` |
| GIF | `image/gif` | `47 49 46 38`（即 `GIF8`） |

语音与视频素材（`mp3` / `amr` / `mp4`）本期不在白名单内：插件没有对应的上传入口，待 T-02 核实微信的格式与大小要求后再逐项放开并补魔数规则。MIME 声明与魔数不一致一律拒绝，以魔数为准。

**注入面说明**

- 无 SQL：NoSQL 只用固定字段名与参数化查询，**不拼接 where 条件**，集合名来自常量。
- 无 HTML 拼接：响应一律 `JSON.stringify` 序列化，不透传上游 HTML 错误页（上游 5xx 返回 HTML 时按网络错误处理，不回传原文）。
- 无命令执行：云函数不调用 `child_process`，不做文件系统写入。

### 6.6 传输与网络安全

- 只暴露云函数 HTTP 访问服务一个入口，关闭其它公网访问方式。
- 数据库仅内网访问，不开放公网连接；集合权限全部「仅管理端可读写」。
- VPC 安全组只放行出站 443（到微信）与内网数据库端口，不开放入站。
- 客户端与平台之间强制 HTTPS，客户端必须校验证书（宿主默认行为，禁止关闭）。
- CORS 默认关闭；确需浏览器直连时，只允许具体来源，禁止 `*`。

**响应头（云函数统一返回）**

| 头 | 值 | 作用 |
|----|-----|------|
| `Content-Type` | `application/json; charset=utf-8` | 所有响应（含错误与限流）统一 JSON |
| `X-Content-Type-Options` | `nosniff` | 禁止内容嗅探 |
| `X-Frame-Options` | `DENY` | 禁止被嵌入框架 |
| `Referrer-Policy` | `no-referrer` | 不外泄来源 |
| `Cache-Control` | `no-store` | 业务响应不缓存（含 token 相关元数据） |
| `Content-Security-Policy` | `default-src 'none'` | JSON 接口不需要任何资源加载 |
| `Strict-Transport-Security` | `max-age=31536000` | 由平台网关层开启（云函数侧无法设置时在访问服务配置） |

**待实测**：云函数设置的响应头能否原样到达客户端、HSTS 能否在网关层配置，目前都没有实测依据，由 T-38 在 M1 验证。若网关会丢弃云函数设置的头，这五项必须改在网关侧配置，否则 S-9 不可能通过。

### 6.7 数据保护与脱敏

| 数据 | 保护方式 |
|------|----------|
| 公众号 AppSecret | AES-256-GCM 密文入库，仅内存中短暂解密 |
| clientSecret | 同上；校验后立即丢弃明文 |
| access_token | 只存 `wx_tokens`，不写日志、不进错误消息、不返回客户端 |
| 粉丝 openid | 属个人信息，**不落日志**；仅在请求体内透传 |
| 文章正文 | 不落日志，只记长度与摘要前 8 位 |
| 错误消息 | 只返回归一后的中文提示，不透出上游英文 `errmsg`（可能含内部标识） |

**TTL 兜底**：`wx_nonces`（约 11 分钟）、`wx_idempotency`（24 小时）、`wx_quota`（35 天）、`wx_request_logs`（30 天）全部依赖集合 TTL 索引自动清理，不写定时清理任务。

### 6.8 熔断与降级

IP 维度的封禁（软封、硬封、黑 / 白名单）见 5.2.7；本节只处理**账号与动作**维度的熔断。两者不互相替代：IP 闸门分鉴权前（软封）与鉴权后（黑名单、硬封）两个阶段，熔断拦在鉴权之后、转发之前。

| 触发条件 | 熔断范围 | 时长 | 恢复方式 |
|----------|----------|------|----------|
| `40164`（IP 不在白名单） | 该账号全部动作 | 60 秒 | 到期半开探测 1 次 |
| `45009` / `45011`（额度耗尽） | 该账号该动作 | `retryAfterSeconds` 或次日 0 点 | 定时到期 |
| 连续 5 次网络错误 | 该账号 | 30 秒 | 半开探测 |
| `CREDENTIAL_INVALID` | 该账号 | 不自动恢复 | 人工修密钥 |
| `48001`（无接口权限） | 该动作（该账号） | 1 小时 | 定期重探 |

**半开语义**：熔断到期后只放行 1 个探测请求，成功则恢复，失败则重新计时。避免恢复瞬间被积压请求打垮。

**状态存放**：熔断状态存放在 `wx_circuits` 集合（`_id = account + ':' + 动作范围`），不放在实例内存。原因是多实例：内存态下每个实例各熔各的，一个实例已经因为 `40164` 熔断，另一个实例仍在向微信发请求；「只放行 1 个探测」也无法保证。半开探测权同样用 CAS 抢占（`state: 'open' → 'probing'`），抢不到的请求继续得到 503。状态带 30 秒进程内缓存，与 IP 黑名单的缓存方式一致。

**熔断期间的行为**：直接返回 `503` + `retryAfterSeconds`，**不向微信发请求**，也**不扣日配额**——熔断的意义就是省掉无意义的额度消耗。

响应体同样遵守 5.1 的统一契约：`ok: false`、`code: "CIRCUIT_OPEN"`、`errcode: null`、`attempts: 0`。客户端据 `retryAfterSeconds` 退避，而不是靠猜。

### 6.9 供应链与依赖安全

| 措施 | 说明 |
|------|------|
| 运行时依赖只有 1 个 | `@cloudbase/js-sdk`（v3 ≥ 3.1，内置 Node 适配器，不引入 `@cloudbase/node-sdk`），其余全部用 Node 内置模块 |
| 锁版本 + 提交 lockfile | 禁止 `^` 浮动到未审计版本（构建依赖可用 `^`，运行时用精确版本） |
| 禁止 postinstall | 云函数包不声明任何安装脚本，杜绝构建期任意代码执行 |
| 不上传 devDependencies | 部署包只有运行时依赖，缩小攻击面 |
| 定期 `pnpm audit` | 构建依赖纳入 CI 检查 |
| 不引入未审计的转发框架 | 不用 Express/Koa，减少中间件链的隐性行为 |

### 6.10 部署与运行安全

| 项 | 要求 |
|----|------|
| 最小权限 | 云函数只授予目标集合的读写权限，不给环境管理权限 |
| 环境隔离 | 测试环境独立 `envId` 与独立 EIP，不与生产共用凭据 |
| 上线验证顺序 | 先只读动作、再写动作、最后上传与发布。这是**开发侧的回归顺序**（AC-12），不是通过开关分阶段放量——插件一次性切到中转，不留 direct 分支 |
| 密钥轮换 | 按 6.4 双槽机制，观察一个时间窗后清空旧槽 |
| 日志合规 | 生产环境禁止 `console.log(process.env)`；启动期只输出「配置项是否存在」 |
| 产物校验 | 部署前确认上传包不含 `src/`、`.env`、`scripts/` |

### 6.11 审计与合规

- 审计字段：`requestId`、`clientId`、`account`、`action`、结果、耗时、时间。可回答「谁在何时对哪个公众号做了什么」。
- 保留期 30 天，过期自动清理，避免长期留存形成新风险面。
- 遵循最小必要原则：不采集与业务无关的信息，不记录正文与粉丝标识。
- **隐私政策**：平台处理三类个人信息——粉丝 openid（请求体透传，不落库）、来源 IP（哈希后用于安全防护）、设备名（用户填写，用于设备列表展示）。插件随版本提供隐私政策说明，逐项列明上述信息的用途、保存位置与保留期；绑定设备对话框在提交前展示该说明。安全防护所必需的来源 IP 处理不单独征得同意，依据是最小必要原则下的安全需要，这一点在隐私政策中如实写明。
- 本地插件在迁移完成后应清除已存的 AppSecret，避免「云端已托管、本地仍残留」的双份风险。

### 6.12 提交前安全自检表

实现完成后逐项勾选，未通过项须附说明：

| 编号 | 检查项 | 通过标准 |
|------|--------|----------|
| S-1 | 密钥零硬编码 | 代码、配置、测试中无任何真实密钥；主密钥仅环境变量 |
| S-2 | 日志无敏感字段 | 按值形态检索均无命中：`access_token=`、`Bearer `、以 `v1:` 开头的密文、32 字节以上的十六进制密钥、openid 值。按字段名检索 `token` 会命中合法字段 `tokenRefreshed`，不作为判据 |
| S-3 | 错误消息无英文原文 | 所有失败响应均为中文可执行提示 |
| S-4 | 路径不可控 | 无任何客户端可控的 host / path 参与上游请求 |
| S-5 | 签名常量时间比较 | 无 `===` 比较签名 |
| S-6 | nonce 先占位后执行 | 无「先查后写」的重放检测 |
| S-7 | 默认拒绝 | 未登记动作、未授权动作、未绑定账号均被拒 |
| S-8 | 配额与熔断不重复扣 | 内部重试不额外消耗配额 |
| S-9 | 响应头齐全 | 6.6 表格中 5 项由云函数返回 |
| S-10 | 上传校验 | MIME 白名单 + 魔数校验 + 体积上限三重生效 |
| S-11 | 依赖最小化 | 运行时依赖仅 1 个，无 postinstall |
| S-12 | 集合权限 | 全部集合为「仅管理端可读写」 |
| S-13 | 无 `any` / 双重断言 | 与 13.4 约定一致 |
| S-14 | 幂等键强制且不可跨动作复用 | 非幂等动作缺键返回 400；键空间包含 `action` 维度 |
| S-15 | 令牌与配对码只存摘要 | `wx_sessions` / `wx_pairings` 主键为 sha256，库内无明文令牌 |
| S-16 | 设备可独立吊销 | 吊销单设备 `clientId` 后其 session 立即失效，不影响其他设备 |
| S-17 | 响应格式统一 | 所有分支经 `renderResponse` 单一出口，无裸 body 返回 |
| S-18 | IP 名单不存明文 | `wx_ip_guard._id` 为 sha256；解封以明文入参哈希后定位 |
| S-19 | 已完成认证的流量不被 IP 封禁 | 已认证请求不进入 IP 阶段二，也不计入阶段一的软封计数 |
| S-20 | 来源 IP 不可伪造 | 代码中不读取 `X-Forwarded-For` / `X-Real-IP`；来源只取网关注入字段 |
| S-21 | Token 刷新先抢权再调微信 | 调用微信换取 Token 的代码路径只能经 CAS 抢到刷新权之后到达 |
| S-22 | 幂等键稳定派生 | 客户端键派生不含随机数；服务端幂等记录含 `failed` 状态；回放只存 `replayFields` |

自检表共 22 项。

---

## 7. 错误处理与重试

### 7.1 错误分类矩阵

| 类别 | 典型码 | 可重试 | 刷新 Token | 处置 |
|------|--------|--------|------------|------|
| Token 失效 | `40001` `40014` `42001` | 是（1 次） | 是 | 作废缓存后重试一次 |
| 平台抖动 | `-1` `45002` `45003` `5xx` | 是（幂等动作） | 否 | 指数退避 |
| 网络不可达（未送达） | 无 errcode，`delivery = notDelivered` | 是（幂等动作 3 次；非幂等动作 1 次） | 否 | 退避后重试 |
| 网络超时 / 连接中断（不确定） | 无 errcode，`delivery = uncertain` | 仅幂等动作 | 否 | 非幂等动作不重试，交幂等键 |
| 配额耗尽 | `45009` `45011` `45029` | 否 | 否 | 返回 `retryAfterSeconds` |
| 权限/白名单 | `48001` `40164` `40125` `40013` | 否 | 否 | 直接抛出 + 告警 |
| 参数错误 | `40007` `45166` `61500` `61501` `88007` | 否 | 否 | 原样返回可执行提示 |
| 内部故障 | 配置缺失、DB 不可用 | 否 | 否 | 500 `INTERNAL_ERROR` |

**`40164` 是特殊信号**：代表 NAT 的 EIP 变了或白名单漏配，必须触发告警。若不做告警，平台会静默全站失效，且表现为「所有接口都失败」，极易误判为代码问题。

### 7.2 重试策略

| 动作类型 | 重试次数 | 说明 |
|----------|----------|------|
| GET 查询（`menu.get`、`user.get`、`tag.list`、`showqrcode`） | 3 | 天然幂等 |
| POST 查询（`datacube.*`、`draft.batchget`、`comment.list`） | 3 | 只读，安全 |
| POST 覆盖写（`draft.update`、`tag.update`、`comment.open`） | 3 | 结果一致 |
| 非幂等写（`draft.add`、`material.add_material`、`freepublish.submit`、`comment.reply.add`、`tag.create`、`qrcode.create`、`mass.*`、`message.*`） | 仅确定未送达时 1 次 | 超时与不确定送达均不重试，交幂等键兜底（判定见 5.3.4） |

**退避策略**：200ms、600ms，带 ±20% 抖动，总预算不超过 3 次尝试。抖动用于打散多客户端同时重试造成的二次峰值。

**重试预算与云函数超时**：上传类动作上游超时 45s，加上首次尝试与一次重试可能触及 60s 函数上限。因此上传类动作**不重试**，只做单次尝试，由客户端侧用幂等键重发。

### 7.3 幂等与重复防范

| 场景 | 风险 | 防护 |
|------|------|------|
| 网络超时后客户端重发 `draft.add` | 后台出现重复草稿 | `Idempotency-Key` + 结果回放 |
| 网络超时后重发 `freepublish.submit` | 二次群发，不可撤销 | `Idempotency-Key` + 永不自动重试 |
| 平台内部重试非幂等动作 | 同上的隐性重复 | 动作表 `idempotent: false` 时禁止内部重试 |
| 并发同一键 | 两条同时执行 | `pending` 占位 + 409 让客户端退避 |
| 客户端漏传幂等键 | 重试无法去重 | 服务端按 `idempotent: false` 直接 400，拒绝执行 |
| 客户端用随机数当幂等键 | 每次重试都是新键，去重失效 | 键按 5.1.6 的规则由业务内容或持久化的操作 ID 派生；跨端用同一组测试向量校验 |
| 首次执行失败 | 记录停在 `pending`，10 分钟内重试全是 409 | 失败写回 `failed`，同键可重新执行 |
| 占位超时 | 首次结果未知，自动重占可能重复执行 | 不自动重占；告警 + 人工核对后由管理脚本处置 |
| 回放记录存整份响应 | 业务响应正文落库 | 只存 `replayFields` 列出的业务标识字段 |

---

## 8. 日志与可观测

### 8.1 日志字段

| 字段 | 说明 |
|------|------|
| `requestId` | 平台生成，贯穿响应与日志 |
| `clientId` / `account` / `action` | 调用方与目标 |
| `ok` / `errcode` / `errorCode` / `httpStatus` | 结果 |
| `durationMs` / `attempts` / `tokenRefreshed` | 性能与重试 |
| `bodyBytes` / `bodyDigest`（前 8 位） | 定位重复请求，不含正文 |
| `clientIp` | 来源 IP（可选，可按隐私要求关闭） |
| `actionMismatch` | 仅当 `X-Wx-Action` 与 body 的 `action` 不一致时为 true |
| `createdAt` / `expireAt` | 时间与 TTL |
| `eventType` | `request`（默认）/ `audit`（名单变更、管理脚本）/ `alert`（需要告警的事件） |

**写入方式**：请求日志在响应发出之后异步批量落库（每 20 条或每 2 秒刷一次），不计入请求延迟；实例在刷出前被回收会丢失少量日志，可接受。审计事件与告警事件同步写入，不参与批量。

`action` 一律以 body 为准；请求头 `X-Wx-Action` 仅用于网关访问日志的快速聚合。若两者不一致，额外记 `actionMismatch: true`，便于定位客户端未同步的调用点。

**禁止写入**：`access_token`、`AppSecret`、`clientSecret`、请求体正文、完整请求头。正文可能含未发布文章，一旦入库即成为新的泄露面。

### 8.2 指标与告警

| 指标 | 阈值 | 含义 |
|------|------|------|
| `40164` 计数 | > 0 立即告警 | EIP 漂移或白名单漏配（最高优先级） |
| `40125` / `40013` | > 0 立即告警 | 密钥配置错误 |
| 5 分钟错误率 | > 5% | 上游异常或平台故障 |
| P95 `durationMs` | > 5000ms | 上游劣化或网络问题 |
| `tokenRefreshed` 频次 | > 10 次/小时 | 有外部工具在互踢 Token |
| `45009` 每日累计 | 接近配额 | 需要压缩调用或拆分账号 |
| `CREDENTIAL_INVALID` | > 0 | 主密钥不匹配或密文损坏 |
| 429 限流命中率 | 持续 1 小时 > 10% | 客户端存在死循环，或配额设置过紧 |
| 日配额水位 | > 80% | 提前预警，避免次日凌晨被动限流 |
| 熔断触发次数 | > 0 / 小时 | 上游异常或白名单漂移的前兆 |
| 单请求 `attempts` > 1 占比 | > 20% | 上游不稳或超时设置过短 |
| IP 硬封次数 | > 0 / 小时 | 有来源在爆破或扫描，需核对客户端实现是否异常重试 |
| 10 分钟内不同 IP 硬封数 | > 5 | 疑似批量扫描，同时核对云函数调用量与费用曲线 |
| `TOKEN_REFRESH_BUSY` | > 0 | 刷新权被长时间占用，或微信 Token 接口变慢 |
| `IDEMPOTENCY_STUCK` | > 0 | 幂等占位超时，需人工核对后台是否已产生实体（见 5.3.5） |
| 只读缓存兜底生效 | > 0 | 数据库回源失败，平台正处于降级状态 |
| `ACTION_UNKNOWN` | > 0 / 小时 | 客户端调用了服务端未登记的动作，多为版本漂移 |
| refresh 重用检测 | > 0 立即告警 | 刷新令牌被重复使用，已吊销该设备全部会话 |

---

## 9. 部署步骤

### 9.1 前置准备

1. 创建 CloudBase 环境，记录 `envId`；开通云函数与文档数据库。
2. 云函数运行时选 **Node.js 24.11**。Node.js 18 已于 2025 年 4 月停止维护，不再接收安全补丁；CloudBase 官方运行环境支持页当前列出 26.x、24.11、22.21、20.19、18.15、16.13。不选 26.x 是因为它在支持页仍标为 Current 而非长期支持版。运行时在创建函数时确定，T-38 负责确认 `@cloudbase/js-sdk` 在 24.11 上正常加载。
3. 准备公众号 `AppID` / `AppSecret`，确认主体是否已认证（决定能否群发）。

### 9.2 固定出口 IP（方案 A 路径；第一步，不可跳过）

本节对应方案 A。若 T-01 选定方案 C，出口由轻量服务器自带的固定公网 IP 提供，按下文 T-39 执行，跳过本节。

1. 创建 VPC 与子网（与云函数同地域）。
2. 购买 NAT 网关（小型规格），绑定子网。
3. 申请 EIP，绑定 NAT 网关。
4. 云函数配置「网络访问 → 私有网络」，选择该 VPC/子网。
5. 部署临时函数访问 `https://ifconfig.me`，确认返回该 EIP。
6. 公众号后台填入该 EIP。

### 9.3 集合与索引

创建 11 个集合：`wx_clients`、`wx_pairings`、`wx_sessions`、`wx_accounts`、`wx_tokens`、`wx_nonces`、`wx_idempotency`、`wx_quota`、`wx_ip_guard`、`wx_circuits`、`wx_request_logs`。

按第 5.4 节配置 TTL 索引、唯一索引与组合索引；所有集合权限设为「仅管理端可读写」。字段以 5.4 的「关键字段定义」为准。

### 9.4 环境变量

| 变量 | 必填 | 默认 | 说明 |
|------|------|------|------|
| `CLOUDBASE_ENV_ID` | 是 | — | 环境 ID |
| `CLOUDBASE_MASTER_KEY` | 是 | — | 32 字节 base64（`openssl rand -base64 32`） |
| `CLOUDBASE_SIGNATURE_WINDOW` | 否 | 300 | 签名时间窗（秒） |
| `CLOUDBASE_TIMEOUT_MS` | 否 | 8000 | 默认上游超时 |
| `WECHAT_UPLOAD_TIMEOUT_MS` | 否 | 45000 | 上传类超时 |
| `CLOUDBASE_MAX_BODY_BYTES` | 否 | 5767168 | 整个请求体上限（5.5 MiB）；须低于网关实测上限（T-38） |
| `WECHAT_MAX_MEDIA_BYTES` | 否 | 4194304 | `file` 解码后的原始文件上限（4 MiB） |
| `WECHAT_TOKEN_EARLY_REFRESH_SECONDS` | 否 | 300 | Token 提前刷新窗口（秒） |
| `WECHAT_TOKEN_MODE` | 否 | `standard` | `standard` 调 `/cgi-bin/token`；`stable` 调 `/cgi-bin/stable_token`（见 5.3.3） |
| `CLOUDBASE_REFRESH_LOCK_TIMEOUT_MS` | 否 | 15000 | 刷新权时效；持有者超过该时长未完成，其他实例可重新抢权 |
| `CLOUDBASE_LOG_RETENTION_DAYS` | 否 | 30 | 日志保留天数 |
| `CLOUDBASE_MAX_ATTEMPTS` | 否 | 3 | 最大尝试次数 |
| `WECHAT_API_ORIGIN` | 否 | `https://api.weixin.qq.com` | 上游基址（仅测试环境改动） |
| `CLOUDBASE_ENABLE_CORS` | 否 | false | 是否允许跨域 |
| `CLOUDBASE_CLIENT_IP_FIELD` | 否 | — | 网关注入的来源 IP 字段名，**T-38 实测后填确定值**；留空时按内建候选 `sourceIp` / `sourceIP` / `clientIp` / `remoteAddress` / `remoteAddr` 探测。该变量是 5.2.7 信任边界的唯一收口点，T-38 出结论后只改这一处 |
| `CLOUDBASE_OPS_MODE` | 否 | false | **仅管理端脚本**：置 1 时才读取 `TENCENTCLOUD_SECRETID` / `TENCENTCLOUD_SECRETKEY`，让 `scripts/` 在环境外以服务端密据直连数据库。云函数内必须保持 false，否则会把运维本机权限带进运行环境 |

### 9.5 云函数配置

| 项 | 值 |
|----|-----|
| 名称 | `wechat` |
| 地域 | **华南（广州）**，与微信服务器同区域，压缩一跳 RTT；VPC/NAT/EIP 必须同地域（**实施现状：实际部署在 `ap-shanghai`**） |
| 运行时 | Node.js 24.11（CJS 加载）；理由见 9.1 |
| 源码 | TypeScript 7，`index.ts` + `lib/*.ts` |
| 构建 | `pnpm --dir cloudbase run build`（prepare-env → esbuild 压缩 → 依赖内联 → 动作快照）+ `run verify:bundle`（部署包自检含隔离加载探针） |
| 部署产物 | `dist/<函数名>/{index.js, package.json, cloudbaserc.json, node_modules}`，`installDependency: false`。**T-12 实测：SDK 不能被内联**——Node 入口用 `createRequire(import.meta.url)` 动态加载，打成 CJS 后为 `undefined`，加载即抛 `ERR_INVALID_ARG_VALUE`，故固定 external、依赖随包。**2026-12-01 修正**：`installDependency: true` 在 Node 22+ 失效（CLI 3.9.5 帮助原文 `Node.js 22 and later runtimes do not support cloud installation`，传 `true` 会被忽略；官方 CLI 参考另注明 HTTP Functions 不支持该字段），改为构建期把 SDK 真实依赖树 dereference 复制进包内（15.09 MiB，剔除 `*.d.ts`/`*.md`/`*.txt`/`*.map` 与 `test/`、`examples/`、`docs/`）。上传范围不含 `src/`、`scripts/`、`test/`、`tsconfig.json` |
| 内存 | 256 MB（**实施现状：1024 MB**） |
| 超时 | 60 s |
| 最小实例数（预置并发） | 建议 1：常驻一个实例消除 300~800ms 冷启；家庭场景可先设 0，观察一周实际冷启频率再决定（见 5.1.2 性能评估） |
| 并发上限 | 保持默认（100）；家庭场景远达不到，无需调整 |
| 最大实例数 | 若平台支持，限制为 2——实例内令牌桶与 IP 计数都按实例数放大，实例越少放大越小；若平台不支持限制，接受放大并记入 11.1 |
| 依赖 | 运行时 `@cloudbase/js-sdk`（v3，不低于 3.1——3.1 起内置 Node.js 适配器）；devDependencies 不上传 |
| 网络 | VPC + 子网（出口经 NAT + EIP） |

**实施回写（2026-12-01）**

1. **依赖承载**：Node 22+ 运行时云端不支持安装依赖，`installDependency` 传 `true` 会被忽略（CLI 3.9.5 帮助原文）；官方 CLI 参考另注明「HTTP Functions 不支持 `installDependency`，需自行打包 `node_modules`」。因此依赖一律随包上传、`installDependency: false`。注意官方文档站 `cli-v1/functions/deploy` 尚未同步该限制——照文档改回 `true` 会重现「整个依赖层缺失」的 500（历史现象：报缺 `@cloudbase/signature-nodejs`，实为依赖整体未上传）。
2. **数据库凭据（已实施）**：`@cloudbase/js-sdk` v3 的凭据解析优先级为 ①`auth.secretId/secretKey/sessionToken/secretType` → ②`accessKey`（CloudBase 服务端 API Key）→ ③顶层 `secretId/secretKey`（v2 兼容）→ ④`context.extendedContext.tmpSecret`（函数上下文）。实测该环境**不注入** `TENCENTCLOUD_SECRETID/SECRETKEY/SESSIONTOKEN`（仅有 `TCB_ENV`、`SCF_NAMESPACE`、`TENCENTCLOUD_REGION`），故云函数内必须显式提供凭据；官方推荐 `api_key` 类型的服务端 API Key 而非 CAM 长期密钥（可撤销、不涉 CAM 策略、专为服务端设计）。
   **落地方式**：创建 `api_key`（名称 `wechat-server`，`role=service_role`，永不过期），值经构建模板 `{{env.CLOUDBASE_APIKEY}}` 注入函数环境变量，`store.ts` 以 `accessKey` 传入 `cloudbase.init`；密钥只存本地 `.env` 与云端环境变量，不入仓库、不入日志。
   **实测效果**：同一请求（假 Bearer 访问 `/v1/actions`）由 `INTERNAL_ERROR 数据存储暂时不可用`（47 ms，`MISSING_CREDENTIALS`）变为 `AUTH_INVALID 会话无效或已过期`（205 ms，完成真实查库）。

### 9.6 HTTP 访问服务

1. 为 `wechat` 开启 HTTP 访问服务，得到 `https://<env>.service.tcloudbase.com`。
2. 绑定路径 `/wechat`，对应函数内全部 `/v1/*` 端点（业务入口、认证与设备管理、动作自省）。
3. 为独立的 `health` 云函数开启 HTTP 访问服务，绑定路径 `/health`，对应 `GET /health` 端点；该端点不参与 wechat 的守卫链，配置缺失时仍可自证存活。
4. 强制 HTTPS，TLS ≥ 1.2。
5. 关闭其它公网访问方式。

### 9.7 初始化数据

1. `wx_clients/home-zhai`：

```json
{
  "_id": "home-zhai",
  "deviceId": "script-home-zhai",
  "group": "home",
  "role": "owner",
  "deviceName": "家庭脚本客户端",
  "status": "active",
  "secretCipher": "v1:...",
  "secretCipherNext": null,
  "actions": ["menu.*", "draft.*", "freepublish.*", "material.*", "datacube.*",
              "comment.*", "user.*", "tag.*", "qrcode.*", "showqrcode"],
  "accounts": ["zhai-main"],
  "qps": 5,
  "burst": 10,
  "dailyQuota": { "read": 5000, "write": 300, "upload": 100, "publish": 5 },
  "failedAttempts": 0,
  "createdAt": 1764374400000,
  "lastSeenAt": null
}
```

授权列表逐个写出前缀，不使用裸 `*`（6.3）；群发、客服消息、模板消息等预留动作不在任何设备的授权列表里，启用时单独登记与授权（4.3）。手工初始化只用于应急或脚本客户端，正常设备走配对流程（6.2.3）。

2. `wx_accounts/zhai-main`：

```json
{
  "_id": "zhai-main",
  "appid": "wx1234567890abcdef",
  "secretCipher": "v1:...",
  "verified": true,
  "status": "active",
  "note": "主号",
  "createdAt": 1764374400000
}
```

`clientSecret` 建议 32 字节随机串，用主密钥按 `v1:iv:tag:data` 加密后写入 `secretCipher`；明文只一次性交付客户端并存入本机 SecretStorage。

### 9.8 项目内改造点

| 文件 | 改造内容 |
|------|----------|
| `src/modules/wechat/endpoints.ts` | 基址改为中转域名；端点常量转为动作名映射依据 |
| `src/modules/wechat/client.ts` | 业务请求改带 `Authorization: Bearer`；包络解包；`errcode` 从 `error` 分支读取 |
| `src/modules/wechat/tokenService.ts` | 移除本地换 Token 逻辑；`invalidate` 仅清理本地提示态 |
| `src/modules/wechat/credentials.ts` | AppSecret 不再必填 |
| `src/modules/wechat/accountRepository.ts` | 存储账号别名与绑定关系，不存密钥 |
| `src/modules/wechat/openapi.ts` 及各 Service | URL 常量替换为动作名，业务逻辑不变 |
| 新增 `src/modules/wechat/proxySession.ts` | 配对、登录、静默续期、登出、凭据失效处置；`clientSecret` 与 `refreshToken` 存 `SecretStorage`，`sessionToken` 只留在内存 |
| 新增 `src/modules/wechat/proxySigner.ts` | `node:crypto` 实现 HMAC，与 5.2.2 规范化串逐字符一致 |
| 新增 `src/modules/wechat/proxyIdempotency.ts` | 按 5.1.6 的规则派生幂等键；无业务主键的操作在发起前生成操作 ID 并持久化到本地操作记录 |
| `src/modules/wechat/client.ts`（超时） | 对 `/v1/invoke` 的请求超时固定 65 秒；非 JSON 响应与超时统一降级为网络错误提示 |
| 新增 `src/dashboard/wechat/layout/WechatDeviceBindDialog.tsx` | 输入配对码绑定设备；提交前展示隐私说明；展示当前设备、最后活跃与吊销入口 |
| 新增 `src/modules/wechat/proxyInvoke.ts` | 统一业务调用封装：注入 `account` / `action`、附 `Authorization`、按 5.1.6 派生幂等键、解包 `ok` / `error`；业务 Service 只调它，不接触 HTTP 细节 |
| 新增配置项 `zhai.cloudbase.envId` | 中转平台基址（如 `https://<env>.service.tcloudbase.com/wechat`）。**此前各章漏列此项**——没有它客户端无法定位平台，属实施阶段必须补的配置 |

**一次性切换，不留直连分支**：插件改为完全走中转，**不保留 `direct` 模式、不设传输开关**。理由有两条：`direct` 依赖本地 AppSecret，与目标 3 及决策 D3 直接冲突，双模式并存只是把密钥落地的窗口延长；且长期维护两条传输路径，任何一处行为差异都会变成新的排障成本。

验证顺序仍是「只读动作 → 写动作 → 上传与发布」，但这是**开发侧的回归顺序**（AC-12 全动作回归），不是通过开关分阶段放量。

**切换与清理同版本发生**：该版本升级时即清除本地残留的 AppSecret，并删除全部直连代码路径（T-45 与 T-32 合并为一次交付）。此后平台不可用不再有直连兜底，应急手段见 11.1——按方案 C 复用同一套模块另起一份部署，不需要改协议层。

### 9.9 验收清单

| 编号 | 验收项 | 通过标准 |
|------|--------|----------|
| AC-1 | 出口固定 | 连续 24 小时、多次家庭网络重播后，`40164` 出现 0 次 |
| AC-2 | 签名 | 篡改 body / 时间戳 / nonce 各一次，均被拒且日志可查 |
| AC-3 | 防重放 | 同一 nonce 重发两次，第二次 401 |
| AC-4 | Token 串行 | 模拟两个互不共享内存的实例同时发现 Token 过期、并发发起 10 个请求：mock 上游的 Token 端点被调用 1 次，10 个请求全部成功，无 `40001` |
| AC-5 | 幂等 | 同一 `Idempotency-Key` 的 `draft.add` 发起 2 次，后台仅 1 条草稿 |
| AC-6 | 重试边界 | 非幂等动作在超时与连接中断时不重试；仅在确定未送达时重试 1 次；查询类可重试 3 次 |
| AC-7 | 错误透传 | `45009` / `48001` / `40164` 均返回中文可执行提示，无英文 errmsg |
| AC-8 | 二进制 | `showqrcode` 与 `material.get_material` 图片可正常渲染（由用户人工确认）；取视频素材时返回 JSON 元信息而不是 base64 |
| AC-9 | 大素材 | **暂缓**——本期不交付，云存储直传通道待设计（11.4 遗留项 L-1）。本期只验收：超过文件上限的请求返回 413 `PAYLOAD_TOO_LARGE` 与中文提示 |
| AC-10 | 日志脱敏 | 按 S-2 的值形态检索日志集合，无命中 |
| AC-11 | 授权 | 越权动作与越权账号均 403；`actions` 为裸 `*` 的客户端记录被判为非法配置 |
| AC-12 | 全接口回归 | 54 个动作各成功调用一次，覆盖所有分区功能 |
| AC-13 | 限流生效 | 超 QPS 与超日配额均返回 429 + `Retry-After`；内部重试不重复扣配额 |
| AC-14 | 熔断生效 | 人为制造 `40164` 后，60 秒内该账号直接 503，且监控中上游请求数为 0；到期后只有 1 个探测请求到达上游 |
| AC-15 | 输入校验 | 超大 body、深层嵌套 JSON、伪装 MIME、MIME 与魔数不一致、客户端自带 `access_token` 全部被拒 |
| AC-16 | 安全自检表 | 6.12 的 22 项逐项核对通过 |
| AC-17 | 配对与登录 | 配对码一次一用（并发同码仅 1 次成功）；session 过期后静默续期，用户无感（由用户人工确认） |
| AC-18 | 设备级吊销 | 吊销某设备 `clientId` 后，该设备全部 session 立即 401，其他设备不受影响 |
| AC-19 | 锁定策略 | 签名连续失败 5 次后该「clientId + 来源 IP」组合被锁 15 分钟（429）；换来源 IP 的同一 `clientId` 不受影响；配对码错误 5 次锁定来源 IP |
| AC-20 | 凭据不落明文 | 检索 `wx_sessions` / `wx_pairings`，只有摘要无明文令牌；插件本机 `globalState` 中不存在 `refreshToken` |
| AC-21 | 响应格式统一 | 5.1「必测分支」10 项逐项验证，返回体字段结构与 5.1 契约完全一致 |
| AC-22 | 非 JSON 降级 | 人为让网关返回 HTML/空 body，客户端给出网络错误提示且不崩溃 |
| AC-23 | 幂等键强制 | 不带 key 调 `draft.add` 返回 400 `IDEMPOTENCY_KEY_REQUIRED`；带上则正常创建 |
| AC-24 | 动作自省 | `GET /v1/actions` 返回 54 项（生产动作表不含预留动作），字段与附录 E.2 逐项一致 |
| AC-25 | IP 自动封禁 | 单 IP 未携带凭据超频触发软封（429）；签名失败 10 次触发硬封（403 `IP_BLOCKED`），10 分钟后自动失效 |
| AC-26 | 误封保护 | 携带有效凭据的请求永不被 IP 封禁；伪造 `X-Forwarded-For` 不改变判定结果；`allow` 白名单优先级最高；解封端点生效不超过 30 秒（缓存 TTL） |
| AC-27 | 刷新权时效 | 持有刷新权的实例在调用微信前崩溃（mock）：15 秒后另一实例能重新抢到刷新权并成功换取 Token |
| AC-28 | 幂等失败可重试 | `draft.add` 首次执行时 mock 上游返回 `45009`：记录为 `failed`；同键重试正常执行；后台最终 1 条草稿。占位超时后不自动重占，返回 409 并产生 `IDEMPOTENCY_STUCK` 告警 |
| AC-29 | 网关能力实测 | 请求体上限、响应头透传、HSTS 配置方式、来源 IP 字段四项均有实测结论，并写回 4.4、6.6、5.2.7 |
| AC-30 | refresh 重用检测 | 用已轮换的旧 `refreshToken` 续期：返回 401 `AUTH_REVOKED`，该设备全部会话失效 |
| AC-31 | 键派生跨端一致 | 客户端与云端对同一组测试向量（不少于 10 组）派生出相同键 |
| AC-32 | 数据库降级 | 数据库不可用时，已缓存的客户端只读请求仍成功、写请求被拒、无缓存的客户端得到 500 |

---

## 10. 运维手册

### 10.1 日常巡检（每周）

1. 查看 `wx_request_logs` 错误率与 `40164` 计数。
2. 查看 `wx_tokens.updatedAt`，判断是否有外部工具互踢。
3. 查看云函数调用次数、错误数、P95 耗时趋势。
4. 核对 NAT 网关绑定的 EIP 是否仍为白名单中的 IP（方案 C 改为核对服务器公网 IP）。
5. 核对各集合容量与 TTL 是否生效（日志是否按期清理）。
6. 检查 `wx_circuits` 是否有长期未恢复的熔断、`wx_idempotency` 是否有超时的 `pending` 占位。

### 10.2 故障处置

| 现象 | 判断 | 处置 |
|------|------|------|
| 全站 `40164` | EIP 变更或白名单被删 | 查 NAT 绑定 EIP → 更新白名单 → 复盘告警为何未提前触发 |
| 大量 `40001` | 有外部工具在同账号换 Token | 下线外部工具；待 M0 实测结论支持后切换 `WECHAT_TOKEN_MODE=stable` |
| 云函数全部超时 | VPC 未绑 NAT 或安全组拦截 | 检查 VPC 配置与 NAT 路由表 |
| 上传类超时 | 素材过大或网络抖动 | 确认文件 ≤ 4 MiB（本期不支持更大文件）；确认上传超时 45s |
| `CREDENTIAL_INVALID` | 主密钥不匹配 | 确认是否轮换过主密钥；用备份密钥回滚 |
| `TOKEN_REFRESH_BUSY` | 刷新权被占用超过 15 秒，或微信 Token 接口变慢 | 查 `wx_tokens.refreshTokenAt`；确认微信 Token 接口是否可达 |
| 幂等键超时 `pending`（`IDEMPOTENCY_STUCK`） | 首次执行结果未知 | 到公众号后台核对是否已产生实体，再用 `scripts/resolve-idempotency.ts` 改为 `failed`（允许重试）或 `done`（已成功）。**不要**直接删记录后重发 |
| 只读缓存兜底生效 | 数据库回源失败，平台处于降级 | 核对数据库状态；降级期间写请求被拒属预期行为 |
| 数据库写入失败 | 配额或连接问题 | 日志降级到 console 保底；核对集合权限与容量 |

### 10.3 成本构成

| 项 | 说明 |
|----|------|
| 云函数 | 家庭使用调用量极低，通常落在免费额度内 |
| 文档数据库 | 日志 + 幂等 + 配额，读写都少，几元量级 |
| **NAT 网关** | **主要成本**，小型规格约 300~400 元/月 + 流量费 |
| EIP | 按带宽或流量另计，低流量下很小 |

---

## 11. 风险与备选

### 11.1 风险登记

| 风险 | 影响 | 缓解 |
|------|------|------|
| 主密钥丢失 | 所有 AppSecret 不可解，需逐个重配 | 离线备份 + 双密钥窗口 |
| 超过 4 MiB 的素材 | 大图、视频无法上传 | 本期不支持，返回 413 并提示压缩；云存储直传通道待设计（11.4 遗留项 L-1） |
| 非幂等写重复执行 | 多草稿、重复群发 | 强制稳定幂等键 + 不确定送达不重试 + 超时占位不自动重占 |
| 出口 IP 与他人共用 | 上游风控 | 独立 EIP，不共享 NAT |
| 客户端凭据泄露 | 越权调用 | 动作白名单 + 账号绑定 + 日配额 + 即时停用 |
| 单点故障（单函数或单台服务器） | 平台不可用，全部公众号功能中断 | **没有直连兜底**：插件完全走中转，本地 AppSecret 已在同一版本清除（见 9.8）。应急手段是把同一套模块按方案 C 部署到一台轻量服务器，预计 1~2 人日——协议层、鉴权、集合与动作表全部复用，只换 `index.ts` 的宿主适配 |
| 第三方工具刷新 Token | 云端 Token 被顶掉，周期性 `40001` | 告警发现；下线外部工具或切换 `stable_token` 模式 |
| 数据库不可用 | 全站不可用 | 只读缓存兜底 60 秒（5.4）；降级期间拒绝写请求 |
| 多实例放大限流 | 实例越多，总 QPS 与 IP 计数阈值越高 | 最大实例数限制为 2（平台支持时）；熔断状态落库不受影响 |
| NAT 网关成本 | 预算超支 | 切换方案 C（轻量服务器），协议层零改动 |

### 11.2 决策记录

| 编号 | 决策 | 结论 |
|------|------|------|
| D1 | 路径是否透传 | 不透传，只走服务端动作表，杜绝 SSRF |
| D2 | Token 是否下发客户端 | 不下发，云端唯一持有 |
| D3 | AppSecret 是否保留客户端 | 不保留，迁移完成后清除本地存储 |
| D4 | 重试是否对写操作用 | 只对幂等动作重试；非幂等靠幂等键 |
| D5 | 日志是否记正文 | 不记，只记体积与摘要 |
| D6 | 是否引入 ORM/中间件框架 | 不引入，保持薄函数，冷启动优先 |
| D7 | 错误响应 HTTP 状态 | 业务失败仍 200，由 `ok` 表达，便于客户端统一处理 |
| D8 | 成本优先还是免运维优先（T-01） | **免运维优先，采用方案 A**（云函数 + VPC/NAT/EIP，约 300~400 元/月）。方案 C 的 M1 任务（T-39）从计划划除；协议层、集合结构、动作表、客户端协议仍全部复用，日后若改判成本优先只换宿主适配与出口 |
| D9 | Token 刷新互斥方式 | 先用 CAS 抢刷新权，抢到的实例才调微信；不再采用「先调微信再 CAS」 |
| D10 | IP 封禁的判定位置 | 两阶段：鉴权前只对未携带凭据的请求做软封；黑名单与硬封在鉴权后、只对未通过认证的请求生效 |
| D11 | 幂等键来源 | 由客户端按业务内容或持久化操作 ID 稳定派生，禁止随机生成；服务端强制校验 |
| D12 | 预留动作是否登记 | 不登记进生产动作表；启用时逐条登记并单独授权 |
| D13 | 运行时版本 | Node.js 24.11（长期支持版），不选已停止维护的 18 |
| D14 | 超过 4 MiB 的素材 | 本期不交付；云存储直传通道列为遗留项 L-1 |

### 11.3 方案自评：必然、权衡与待补强

本节回答「这是不是最优解」。结论：**在「免运维 + 可扩展 + 技术栈统一」的权重下是合理最优；在「总成本最低」的权重下不是。**

#### 必然选择（无更优解）

| 决策 | 为什么没有替代 |
|------|----------------|
| 云端唯一持有 access_token | 微信官方推荐的中控服务器模式；本地缓存必然互踢 |
| 固定 EIP 出网 | 动态 IP 是物理问题，除固定 IP 外无解（除非放弃需要 token 的接口） |
| `/cgi-bin/token` 不对外暴露 | 安全上无取舍空间 |
| 先抢刷新权再调微信 | 微信每调用一次就签发新值并作废旧值，写库的 CAS 管不到微信侧的签发顺序；只有互斥的调用权能防止互踢 |
| 动作白名单 + 路径不可控 | 否则平台退化为任意地址代理 |

#### 权衡项（有替代，按权重取舍）

| 决策 | 更优形态 | 未选原因 |
|------|----------|----------|
| 单入口 POST + `body.action` | GraphQL 单端点（schema 自省、按需返回） | 为一个 54 动作的转发层引入运行时与 schema 维护，冷启动与复杂度不划算；其自省收益已由 `/v1/actions` 以近乎零成本补上 |
| 云函数 + VPC + NAT 网关 | 轻量服务器反代（成本约为其 1/5~1/8，同样固定 IP） | 云函数优在免运维与弹性；家庭场景用不上弹性，因此成本敏感时应切方案 C（见 2.3）。这项取舍尚未由 T-01 定论 |
| HMAC 仅用于会话建立，业务走 Bearer | 全程 HMAC（更强）或 session 绑定设备指纹（更强） | 全程 HMAC 每请求重复使用长期秘密，收益不抵成本；本方案不采集设备指纹，因此也不做指纹绑定 |

#### 已知弱点（不掩盖）

| 弱点 | 影响 | 能否消除 |
|------|------|----------|
| 多一跳延迟 | 家庭 → CloudBase → 微信，跨地域时 RTT 增加 50~100ms | 选同区域（华南）可缓解，不能消除 |
| 基础设施成本占比高 | 40 元级需求配 300~400 元的 NAT | 可切方案 C |
| 限流精度 | L1 为实例级，多实例时总 QPS 被放大；IP 计数同样按实例放大；L2 允许超发 | 家庭场景可接受；严格化需迁到秒级键 |
| 大素材不支持 | 超过 4 MiB 的图片、视频无法上传 | 需补云存储直传通道后才能消除（11.4 遗留项 L-1） |
| 单点故障 | 云函数整体不可用时全站失效 | **没有直连兜底**，只能按方案 C 应急部署。不能消除 |
| 数据库降级边界 | 会话与客户端档案均先实时读库，失败即 500，不进入 stale 缓存；stale 仅用于鉴权通过后的档案读取，且拒绝写动作 | 实现已比原设计更严；主动停用即时失效缓存 |
| 运维面转移 | 从「管 IP 白名单」变为「管云函数 + NAT + 密钥」 | 无法消除，属方案固有 |

#### 判据：什么权重下本方案才最优

| 若权重是 | 最优解 | 说明 |
|----------|--------|------|
| 总成本最低 | 方案 C（轻量服务器）+ 本协议层 | 本方案的协议、鉴权、集合设计可整体复用 |
| 免运维、不碰服务器 | 方案 A（云函数 + NAT） | 当前主文 |
| 未来接第三方或多客户端 | 方案 A | 弹性与并发上限更友好 |
| 只服务自家一到两台设备 | 方案 C | 用不到弹性，为弹性付费不划算 |

#### 本轮已采纳的补强

| 补强 | 落点 | 性质 |
|------|------|------|
| 新增 `GET /v1/actions` 自省端点 | 5.1.1、附录 E.1 | 闭合「单入口无自省」缺口 |
| 非幂等动作**强制**幂等键，缺失即 400 | 5.1.6、5.2.3、7.3 | 从「靠客户端自觉」升级为「靠服务端机制」 |
| 云函数地域固定选华南（广州） | 9.5 | 与微信服务器同区域，压缩一跳 RTT（距离为假设，见 L-9） |
| 明确方案 C 的切换条件与复用边界 | 2.3、11.1 | 成本敏感时不产生废工 |

### 11.4 评审遗留项

以下各项在 v1.13 修订中没有被完全闭合。逐项写明状态与归属，再次评审时不应把它们当作已解决。

| 编号 | 遗留项 | 当前状态 | 归属 |
|------|--------|----------|------|
| L-1 | 超过 4 MiB 的素材上传通道（上传凭证端点、`storageFileId` 字段、文件归属校验） | 未设计，本期不交付 | 待单独立项 |
| L-2 | 成本决策：方案 A 还是方案 C | 未决策；两条路径的任务已就绪 | ✅ T-01 |
| L-3 | 网关能力：请求体实际上限、响应头是否透传、HSTS 配置方式、来源 IP 字段 | 无实测依据 | T-38 |
| ✅ L-4 | `@cloudbase/js-sdk` 能否被 esbuild 内联成单文件 | **已闭合**：不能内联。该包用 `createRequire(import.meta.url)` 动态加载，打成 CJS 后为 `undefined`，产物加载抛 `ERR_INVALID_ARG_VALUE`。结论见 9.5 与 13.2，构建固定 external | T-12（已完成） |
| L-5 | `stable_token` 模式与第三方工具刷新的相互影响 | 未实测；默认仍为 `standard` | T-02 |
| L-6 | 语音、视频素材的格式与大小要求 | 未核实；白名单暂只含三种图片格式 | T-02 |
| L-7 | 平台能否限制最大实例数 | 未核实 | T-38 |
| L-8 | 规范与设计论证仍合在同一份文档里 | 暂不拆分：锚点可能被外部引用，拆分留到方案冻结之后 | 文档维护 |
| L-9 | 华南地域与微信服务器之间的实际网络延迟 | 基于假设 | T-38（顺带记录一次往返耗时） |

---

## 12. 开发计划

**估算前提**：单人串行、每人日按 8 小时计；不含公众号认证等待、不含云资源审批与财务流程；M1 的 24 小时观察为后台进行，不占满工时。

**总量**：**16.9 人日**（任务工时合计，按方案 A 的 M1 计）+ **5.0 人日风险缓冲**（约 30%）= **约 22 人日**。

v1.12 的估算是 11 + 2 = 13 人日。重估的原因有三：范围里原本就存在但没有任务行的部分被补上了（熔断器、管理端脚本、集成测试）；每个模块的工时按实际复杂度上调（例如 IP 封禁含两阶段判定、八档阶梯、名单管理与审计，原来只给了 0.3 人日）；客户端侧补了幂等键派生、超时约定与单测。

### 12.1 里程碑与阶段门

| 里程碑 | 目标 | 核心交付 | 阶段门（不通过不得进入下一阶段） | 工时 |
|--------|------|----------|----------------------------------|------|
| **M0 决策就绪** | 锁定路线与前置条件 | 方案权重决策、公众号能力清单、外部事实实测结论、密钥留底 | T-01 有书面结论；L-5、L-6 有结论；能明确回答「哪些动作在本账号当前可用」 | 0.7 |
| **M1 出口就绪** | 固定 IP 打通，网关能力有实测结论 | VPC / NAT / EIP（或方案 C 的服务器）、白名单、出口验证、网关能力实测 | 连续 24 小时 `40164` 为 0（AC-1 前半）；AC-29 通过；L-3、L-7 有结论 | A：1.5 / C：1.7 |
| **M2 平台核心** | 云函数承载全部动作 | 11 集合 + 12 端点 + 54 动作 + 鉴权 / 转发 / 封禁 / 熔断 + 集成测试 | AC-2~AC-8、AC-10、AC-11、AC-13~AC-15、AC-17~AC-21、AC-23~AC-28、AC-30~AC-32 通过（AC-9 暂缓） | 8.8 |
| **M3 客户端接入** | 插件改走中转 | proxySession / proxyInvoke、幂等键派生、一次性切换（删除直连路径） | AC-1、AC-12、AC-22、AC-31 通过 | 3.9 |
| **M4 交付运维** | 可长期无人值守运行 | 告警、管理端脚本、自检、全量回归、隐私说明、本地密钥清理 | 第 14 章回归范围内的验收项全绿（AC-9 除外），AC-16 自检 22 项 | 2.0 |

### 12.2 任务分解（WBS）

> **标记约定**：`✅` 表示该任务已实施完成并通过本地验证（typecheck / ESLint / 单测，共 6 个单元测试文件 80 项 + 3 个客户端测试文件 32 项）；未标记表示尚未实施，或需外部资源（云环境、公众号后台、网关实测）才能完成，原因见该行的「验收」列。集成测试用例已写好，但需测试环境就绪后才能执行。

#### M0 决策就绪（0.7 人日）

| ID | 任务 | 交付物 | 依赖 | 验收 | 工时 |
|----|------|--------|------|------|------|
| ✅ T-01 | 确认方案权重（成本优先 / 免运维优先），决定走 A 还是 C | 11.3 判据表的勾选结论 | — | 结论写入文档 | 0.1 |
| T-02 | 核实公众号能力与两项外部事实：认证状态、留言开通、群发额度、素材权限；`stable_token` 与第三方工具刷新的相互影响（L-5）；语音 / 视频素材的格式与大小要求（L-6） | 能力清单（逐动作标注可用性）+ 两项实测结论 | — | 54 个动作能标出「可用 / 不可用 / 待开通」；L-5、L-6 有书面结论 | 0.4 |
| T-03 | 留底现有 AppSecret、账号别名、已发布记录 | 加密备份（离线） | — | 备份可解密验证 | 0.2 |

#### M1 出口就绪（方案 A：1.5 人日；方案 C：1.7 人日）

T-04、T-09、T-38 两条路径共用。按 **D8（T-01）的结论已选定方案 A**：T-05 ~ T-08 执行，T-39 已划除。

| ID | 任务 | 交付物 | 依赖 | 验收 | 工时 |
|----|------|--------|------|------|------|
| T-04 | 创建 CloudBase 环境（华南），开通云函数与文档数据库 | `envId` | ✅ T-01 | 控制台可访问 | 0.1 |
| T-05 | （方案 A）创建 VPC 与子网 | `vpcId` / `subnetId` | T-04 | 子网可用 IP 充足 | 0.1 |
| T-06 | （方案 A）购买 NAT 网关与 EIP 并绑定 | `natId` / EIP | T-05 | NAT 状态「运行中」 | 0.2 |
| T-07 | （方案 A）部署 `verify-egress` 并验证出口 | 出口 IP 与 EIP 一致的证据 | T-06 | 返回 IP == 绑定 EIP | 0.2 |
| T-08 | （方案 A）公众号后台 IP 白名单填入 EIP | 白名单配置 | T-07 | 后台可见该 IP | 0.1 |
| ~~T-39~~ | （方案 C）购买带固定公网 IP 的轻量服务器、部署出口验证、白名单填入服务器公网 IP —— **按 D8（T-01 结论）已划除**，保留行号以便日后改判成本优先时定位 | 服务器、出口验证记录、白名单配置 | T-04 | 出口 IP == 服务器公网 IP；后台可见该 IP | 0.8 |
| T-38 | 网关能力实测：请求体实际上限、响应头是否透传、HSTS 配置方式、来源 IP 字段、最大实例数能否限制、Node 24.11 下 SDK 能否加载、到微信的往返耗时 | 实测记录，结论写回 4.4、6.6、5.2.7、9.5 | T-04 | AC-29；L-3、L-7、L-9 有结论 | 0.5 |
| T-09 | 24 小时观察 `40164` | 观察记录 | T-08 或 T-39 | 0 次 | 0.3（含等待） |

#### M2 平台核心（8.8 人日）

| ID | 任务 | 交付物 | 依赖 | 验收 | 工时 |
|----|------|--------|------|------|------|
| T-10 | 建 11 个集合 + TTL / 唯一 / 组合索引 + 集合权限 | 集合核对表 | T-04 | **部分完成**：11 集合已建且权限均 `ADMINONLY`；普通/唯一/组合索引 6 集合已建并回读确认；**TTL 索引受 pgdoc 环境 API 限制无法建立**（`UpdateTable` 不接受 `expireAfterSeconds`，`RunCommands(createIndexes)` 返回 Unsupported operation），详见 `docs/plan/T-10 集合初始化核对表.md` | 0.3 |
| T-11 | 生成主密钥写入环境变量（含 `MASTER_KEY_NEXT` 预备） | 环境变量清单 | T-04 | 健康检查可读，密钥不出现在日志 | 0.2 |
| ✅ T-12 | 工程骨架：`tsconfig` / `scripts/build-functions.mjs` / `package.json` / 目录；验证 SDK 能否被 esbuild 内联（L-4），结论写回 9.5 | 可构建的空壳 + 打包方式结论 | T-11 | `pnpm --dir cloudbase run build` 产出 `dist/<函数名>.js`；产物在 Node 24.11 下能初始化 SDK | 0.5 |
| ✅ T-13 | `config` + `crypto` + `store` 三件套 + 只读缓存兜底 + 单测 | 模块与测试 | ✅ T-12 | 签名向量、AES-GCM 往返、CRUD、缓存兜底单测通过 | 0.5 |
| ✅ T-14 | `actions` 动作表（只登记 54 个现用动作）+ 完整性单测 | 动作表 | ✅ T-13 | 路径无重复；`write` / `idempotent` / `replayFields` 全部显式声明；幂等标记与附录 E.2 逐条一致 | 0.4 |
| ✅ T-15 | `auth`：验签 + 时间窗 + nonce + 会话校验 + 授权（含裸 `*` 判非法、组合锁定） | `auth.ts` | ✅ T-14 | AC-2 / AC-3 / AC-11 / AC-19 | 0.5 |
| ✅ T-16 | `session`：配对（CAS）、签发、续期轮换、重用检测、吊销、设备列表；管理端配对码脚本 | `session.ts`、`scripts/issue-pairing-code.ts` | ✅ T-15 | AC-17 / AC-18 / AC-30 | 0.7 |
| ✅ T-17 | `token`：内存缓存 + singleflight + 抢刷新权（先 CAS 再调微信）+ 刷新权时效 | `token.ts` | ✅ T-13 | AC-4 / AC-27（双实例模拟） | 0.6 |
| ✅ T-18 | `forward`：上游调用 + 重试状态机 + `delivery` 判定 + 错误归一 | `forward.ts` | ✅ T-17 | AC-6 / AC-7 | 0.6 |
| ✅ T-19 | 二进制与 multipart：按上游 `Content-Type` 动态判定、文件与请求体两层体积闸门、MIME 白名单与魔数校验 | forward 分支 | ✅ T-18 | AC-8 / AC-9（仅超限拒绝部分）/ AC-15 | 0.5 |
| ✅ T-20 | `guard`：令牌桶 + 四档配额（含预留回滚）+ 强制幂等键 + 三状态幂等记录与回放 | `guard.ts` | ✅ T-18 | AC-5 / AC-13 / AC-23 / AC-28 | 0.6 |
| ✅ T-21 | `ipGuard`：两阶段判定、可信来源取值、滑动窗口、阶梯封禁、名单管理端点与审计事件 | `ipGuard.ts` | ✅ T-20 | AC-25 / AC-26 | 0.6 |
| ✅ T-22 | `circuit`：熔断状态落库、半开探测权 CAS | `circuit.ts` | ✅ T-18 | AC-14 | 0.3 |
| ✅ T-23 | `logger`：异步批量日志、脱敏、审计与告警事件 | `logger.ts` | ✅ T-13 | AC-10 | 0.5 |
| ✅ T-40 | `index`：路由 + `renderResponse` 单一出口 + 顶层兜底 + 只读缓存兜底编排 | `index.ts` | T-15~T-23 | AC-21 / AC-32（10 个分支同构） | 0.5 |
| ✅ T-41 | 集成测试工程：本地 mock 上游（可编排错误码、延迟、超时、二进制、非 JSON 响应）、双实例模拟、网关异常用例 | `__tests__/cloudbase/integration/`（mock 上游 + 7 个用例） | ✅ T-13 | 代码完成；第 14 章的必测用例需测试环境 `envId` 与 Node 24 才能执行 | 1.5 |

说明：T-22（熔断器）、T-38、T-39、T-41 ~ T-45 为 v1.13 新增任务。原 T-22（logger）改为 T-23，原 T-23（`index.ts`）改为 T-40；12.3、12.5 与 13.7 中的引用已同步。任务总数 45 项。

#### M3 客户端接入（3.9 人日）

| ID | 任务 | 交付物 | 依赖 | 验收 | 工时 |
|----|------|--------|------|------|------|
| ✅ T-24 | `proxySession`：配对 / 登录 / 静默续期 / 登出 / 失效处置；`refreshToken` 入 `SecretStorage` | 模块 | T-16（协议定稿） | 续期无感（用户人工确认，AC-17） | 0.5 |
| ✅ T-25 | `proxySigner`：HMAC 规范化串 | 模块 | ✅ T-24 | 与云端单测向量逐字符一致 | 0.2 |
| ✅ T-26 | `endpoints.ts` 改动作名映射 | 映射表 | ✅ T-14 | 54 个常量与动作表一一对应 | 0.2 |
| ✅ T-27 | `client.ts`：Bearer + 包络解包 + 错误透传 | 改造 | ✅ T-26 | 只读动作在测试环境跑通 | 0.5 |
| ✅ T-28 | `tokenService` 移除本地换 Token | 改造 | ✅ T-27 | 全仓无本地 `/cgi-bin/token` 调用 | 0.2 |
| ✅ T-29 | `credentials` / `accountRepository`：AppSecret 非必填 | 改造 | ✅ T-28 | 新建账号可不填密钥；中转模式下 AppSecret 只存云端，本地 `saveCredentials` 不再强制首次填写，`authenticate` 改以 AppID（云端账号别名）判未配置 | 0.2 |
| ✅ T-30 | 各 Service 替换 URL 常量为动作名 | 改造 | ✅ T-26 | `pnpm run typecheck` 通过 | 0.3 |
| ✅ T-42 | `proxyIdempotency`：按 5.1.6 派生幂等键；操作 ID 持久化到本地操作记录 | 模块 | ✅ T-27 | AC-31 | 0.4 |
| ✅ T-31 | 设备绑定 UI（配对码输入、隐私说明、设备列表、吊销） | **命令面板版**：`zhai.wechat.bindDevice` / `zhai.wechat.revokeDevice` | ✅ T-24 | 可绑定可吊销；提交前用 modal 展示隐私说明。webview 对话框（9.8 的 `WechatDeviceBindDialog`）待界面改造时接 | 0.4 |
| ✅ T-43 | 客户端超时约定（65 秒）与非 JSON / 超时降级 | 改造 | ✅ T-27 | AC-22 | 0.2 |
| ✅ T-44 | 客户端单测：包络解包、错误分支、键派生向量、续期状态机 | 测试 | ✅ T-42 | 覆盖第 14 章列出的客户端用例 | 0.3 |
| ✅ T-32 | 一次性切换到中转：中转地址配置项 + 删除直连路径 + 全动作回归（不设开关、不留 direct 分支） | 配置项 + 代码 | T-27~T-30 | AC-1 / AC-12——切换与直连移除已完成，54 动作回归待云端就绪后执行 | 0.4 |

#### M4 交付与运维（2.0 人日）

| ID | 任务 | 交付物 | 依赖 | 验收 | 工时 |
|----|------|--------|------|------|------|
| T-33 | 告警：`40164`、错误率、P95、封禁、配额水位、`TOKEN_REFRESH_BUSY`、`IDEMPOTENCY_STUCK`、缓存兜底生效、重用检测 | 告警规则 | ✅ T-40 | 8.2 的每一项都能人为触发并收到通知 | 规则清单已落 `docs/plan/告警规则配置清单.md`（18 项逐条给出字段/阈值/窗口/触发手段）；**平台侧配置与人为触发验收仍需运维执行** | 0.4 |
| ✅ T-34 | 管理端脚本：初始化数据、加密密钥、配对码签发、设备吊销、超时占位处置 | `scripts/*.ts` | ✅ T-13 | 6.2.8 的六个脚本各自可运行，运行后库内有对应审计事件 | 0.3 |
| T-35 | 安全自检 22 项逐条核对 | 自检表存档 | ✅ T-40 | AC-16 | 0.3 |
| T-36 | 全量回归 54 个动作 | 回归记录 | T-32 | AC-12 | 0.4 |
| ✅ T-37 | 运维手册与巡检清单落库 | `cloudbase/docs/operations.md` | T-33 | 新人可按文档独立巡检 | 0.2 |
| ✅ T-45 | 隐私政策说明随版本提供；插件升级时清除本地残留的 AppSecret 与直连分支 | 文档 + 清理逻辑 | T-32 | 绑定前隐私说明已由 `proxyBindingCommand.ts` 展示；升级时 `upgrade.ts` 一次性清理 `zhai.wechat.appSecret.*`；直连配置键在 T-32 已移除，全仓无 `direct` 分支 | 0.4 |

### 12.3 关键路径与并行建议

```
关键路径（方案 A）：
T-04 → T-05 → T-06 → T-07 → T-08 → T-09（出口，必须先于任何联调）
T-12 → T-13 → T-14 → T-15 → T-16 → T-17 → T-18 → T-20 → T-40 → T-41（平台主链路）
关键路径（方案 C）：出口段改为 T-04 → T-39 → T-09，其余相同
```

估算前提是单人串行，此时所有任务都在同一条线上，「关键路径」只用来标出**不能延后、也不能被插队**的那一段：出口（M1）与平台主链路。T-41（集成测试工程）排在主链路末尾，但它的脚手架可以在 T-13 完成后就先搭起来。

| 可并行项 | 说明 |
|----------|------|
| T-24 ~ T-31、T-42 ~ T-44（客户端改造）与 M2 后半段 | 协议（动作名、包络、签名、键派生规则）在 T-14 定稿后即冻结，客户端不必等云函数完成 |
| T-19 / T-20 / T-21 / T-22 / T-23 之间 | 都只依赖 T-18 或 T-13，无相互依赖，可穿插推进 |
| T-41 的脚手架与 M2 后半段 | mock 上游搭好后，各模块的集成用例可以边写模块边补 |
| T-33 / T-37（告警与手册）与 M3 切换后的运行期 | 切换后即有真实指标，告警阈值可据此校准 |

**不建议并行**：T-15（验签）与 T-16（会话）——两者共用签名与失败计数，串行可避免返工。T-17（抢刷新权）与 T-41 的双实例用例应当一起做：刷新权的正确性只能靠双实例模拟验证，先写完模块再补用例往往会返工。

### 12.4 工时汇总与缓冲

| 里程碑 | 工时 | 占比 |
|--------|------|------|
| M0 决策就绪 | 0.7 | 4% |
| M1 出口就绪 | 1.5（方案 C 为 1.7） | 9% |
| M2 平台核心 | 8.8 | 52% |
| M3 客户端接入 | 3.9 | 23% |
| M4 交付运维 | 2.0 | 12% |
| **合计** | **16.9** | 100% |
| 风险缓冲 | +5.0（约 30%） | NAT 配置返工、白名单生效延迟、微信权限差异、冷启动调优、网关能力与预期不符 |
| **总计** | **约 22** | — |

平台核心占一半以上：动作表、抢刷新权、重试与幂等、IP 封禁与熔断、集成测试是全部风险所在，压缩它们只会把成本转移到上线后。其中 1.5 人日的集成测试工程（T-41）不是可选项——抢刷新权、幂等三状态、双实例一致性这些行为，不搭 mock 上游就无法验证。

### 12.5 MVP 切分（时间只有一半时做什么）

若可用工时只有全部计划的一半，按这条最小闭环交付，约 9 人日：

```
M0 全量（0.7）
M1 全量（出口不可省，否则整条链路不成立）（1.5）
M2 只做读链路（约 4.7）：
    T-10 ~ T-18；其中 T-16 只做配对、登录与会话校验，不做续期轮换与设备列表
    T-23、T-40 的读分支、T-41 的读路径与双实例用例
M3 只做（约 2.1）：T-24 ~ T-27、T-43 + T-32 的只读动作切换（写与发布动作暂不接）
```

**MVP 能力**：菜单读取、粉丝与标签只读、21 个统计接口、草稿列表、留言列表。

**为什么这条线安全**：全程不触碰任何不可逆写操作（无草稿新建、无群发、无素材删除），且已能验证四条主线——固定出口 IP 生效、云端 Token 唯一持有且刷新权互斥、签名与会话链路可用、响应包络在全部失败分支上同构。后续扩写操作主要是补齐 `guard` / `circuit` / `ipGuard` 的写路径与切换，不推翻已有结构。

**为什么不能再少**：v1.12 的 MVP 跳过了验签（原 T-15）与会话（原 T-16），却又声称能验证「签名与会话链路可用」，两者不能同时成立。鉴权是读链路的前置条件，压不掉；因此读链路的最小闭环无法回到原来写的 4~5 天。

### 12.6 完成定义（DoD）

**单个任务完成**需同时满足：

1. 代码或配置已提交，`typecheck` 与 `lint` 通过，无新增 `eslint-disable`、无 `any`、无 `as unknown as`；
2. 涉及的契约变化已同步到本文档对应章节（动作表、包络、错误码）；
3. 有可复现的验证方式：单测、脚本或明确的验收项编号；
4. 若涉及密钥或权限，已确认不落日志、不进版本库；
5. 新增或修改的模块有对应的测试文件（见第 14 章）；只能人工确认的验收项由用户手工验证并留记录。

**里程碑完成**需满足：阶段门全部通过 + 交付物归档 + 上一里程碑的验收项无回退。

**上线前最终门禁**：AC-1 ~ AC-32 全绿（AC-9 暂缓项除外），且 6.12 安全自检 22 项逐条签字。

---

## 13. 代码目录规划

### 13.1 组织原则

| 原则 | 说明 |
|------|------|
| 单函数多模块 | 只部署 1 个云函数 `wechat`，内部按 lib 分模块；不拆微函数，避免跨函数调用与冷启动叠加 |
| TypeScript 7 源码 | 全部源码为 `.ts`，与主工程同一套 TS7 严格度；**类型检查与产物分离**，沿用主工程「tsc 只检查、esbuild 只产出」的模式 |
| 产物 CommonJS | 云函数 Node 24 运行时按 CJS 加载，esbuild 以 `--format=cjs` 输出单入口 `dist/<函数名>.js`，上传即跑 |
| 零运行时框架 | 不引入 Express/Koa/ORM，入口仍是 `exports.main`；冷启动与体积优先 |
| 目录即分层 | `lib/` 下的文件名与架构四层一一对应，新增文件先归层再动手 |
| 独立包边界 | 云函数是独立 Node 包，**不纳入根 `pnpm-workspace.yaml`**，防止云函数依赖污染插件依赖树 |
| 契约而非代码共享 | 与主工程不共享源码，只共享「动作名 + 签名算法 + 幂等键派生规则 + 响应包络」这些契约，各自实现，并用同一组测试向量校验 |
| 可测试 | 纯函数（签名、动作解析、错误分类、键派生）可脱离云环境单测；涉及数据库与上游的走集成测试（第 14 章） |

### 13.2 目录树

```
cloudbase/
├── cloudbaserc.json                  # CLI 部署配置：环境 ID、函数定义、触发器、环境变量映射、上传忽略规则
├── README.md                         # 最小说明：安装、构建、部署、初始化数据
├── package.json                      # 脚本入口：typecheck / build / test / test:integration
├── tsconfig.json                     # TS7 类型检查配置（与根工程同口径：strict + noUncheckedIndexedAccess）
├── cloudfunctions/
│   └── wechat/                 # 唯一云函数
│       ├── package.json              # 运行时依赖：仅 @cloudbase/js-sdk（v3 ≥ 3.1；devDependencies 不上传）
│       ├── tsconfig.json             # 继承上层配置，指定 rootDir / types
│       ├── scripts/build-functions.mjs                 # esbuild：index.ts → dist/<函数名>.js（cjs / node24 / 单文件）
│       ├── src/
│       │   ├── index.ts              # 入口：HTTP 适配、路由、响应包络、IP 两阶段编排、顶层异常兜底
│       │   ├── types.ts              # 共享类型：ActionRule、ProxyRequest、ProxyResponse、ClientRecord
│       │   └── lib/
│       │       ├── config.ts         # 环境变量解析与启动期校验（唯一 process.env 出口）
│       │       ├── crypto.ts         # sha256 / HMAC-SHA256 / AES-256-GCM / 安全比较
│       │       ├── store.ts          # NoSQL 八个显式动作 + 集合名常量 + 只读缓存兜底
│       │       ├── actions.ts        # 动作表：唯一接口契约来源，只登记已启用的动作
│       │       ├── errors.ts         # ProxyError、错误码表、分类、delivery 判定与中文文案
│       │       ├── auth.ts           # 主体校验：验签、会话校验、动作与账号授权
│       │       ├── session.ts        # 配对码、会话签发/续期/吊销、重用检测、设备级失效
│       │       ├── token.ts          # access_token 内存缓存 + singleflight + 抢刷新权
│       │       ├── forward.ts        # 上游调用、重试状态机、二进制与 multipart 适配
│       │       ├── guard.ts          # QPS 令牌桶、日配额、幂等键占位、三状态记录与回放
│       │       ├── ipGuard.ts        # IP 两阶段闸门、滑动窗口计数、阶梯封禁、名单读写
│       │       ├── circuit.ts        # 熔断状态落库、半开探测权 CAS
│       │       └── logger.ts         # 异步批量请求日志、审计与告警事件
│       └── dist/                     # 构建产物，不入版本库
├── scripts/
│   ├── init-data.ts                  # 写入初始客户端与账号（明文进内存，落库前加密）
│   ├── encrypt-secret.ts             # 用主密钥加密 clientSecret / AppSecret，输出 v1:iv:tag:data
│   ├── issue-pairing-code.ts         # 生成一次性配对码并写入 wx_pairings
│   ├── revoke-device.ts              # 停用设备并吊销其全部会话
│   ├── resolve-idempotency.ts        # 人工核对后处置超时的幂等占位
│   └── verify-egress.ts              # 出口 IP 验证（M1 临时使用，验证后即删）
└── test/                             # 注：已统一迁至根目录 __tests__/cloudbase/，此处只列清单
    ├── unit/                         # 不依赖数据库与网络
    │   ├── signature.test.ts         # 签名规范化串、篡改与重放、常量时间比较
    │   ├── actions.test.ts           # 动作表完整性：路径无重复、必填字段齐全、与附录 E.2 一致
    │   ├── errors.test.ts            # 错误分类、delivery 判定、中文文案
    │   ├── idempotency-key.test.ts   # 幂等键派生向量（与客户端共用同一组向量）
    │   ├── input-validation.test.ts  # 体积、嵌套深度、键数量、MIME 与魔数
    │   └── envelope.test.ts          # renderResponse 单一出口：全部分支六字段齐全
    └── integration/                  # 依赖测试环境数据库与 mock 上游
        ├── mock-wechat.ts            # 本地 mock 上游：可编排错误码、延迟、超时、二进制、非 JSON
        ├── token-lock.test.ts        # 抢刷新权、刷新权时效、双实例并发
        ├── session.test.ts           # 配对并发、续期轮换、重用检测、设备吊销
        ├── guard.test.ts            # 令牌桶、四档配额、幂等三状态、回放
        ├── ip-guard.test.ts          # 两阶段判定、伪造来源头、软封与硬封
        ├── circuit.test.ts           # 熔断打开、半开探测权
        └── forward.test.ts           # 重试边界、二进制动态判定、multipart
```

**构建命令**

```
pnpm --dir cloudbase run typecheck   # TS7 类型检查，不产出文件
pnpm --dir cloudbase run build       # esbuild 产出 dist/<函数名>.js
```

**上传范围**：`dist/<函数名>.js`、运行时 `package.json`，以及按 T-12 结论二选一的 SDK 承载方式。`src/`、`scripts/`、`test/`、`tsconfig.json` 均不进入部署包。

SDK 的承载方式**由 T-12 实测定论，只剩一种**：`@cloudbase/js-sdk` 标为 external；部署目录只带最小 `package.json`（仅 `dependencies`），不上传 `node_modules`，由 `cloudbaserc.json` 的 `installDependency: true` 在云端安装生产依赖。构建脚本据此只产出 `dist/<函数名>.js` 与最小 manifest，不再本地 `pnpm install`。

原因：该包在 Node 入口用 `createRequire(import.meta.url)` 做动态加载，esbuild 打成 CJS 后 `import.meta.url` 为 `undefined`，内联产物**构建能过、加载即抛** `ERR_INVALID_ARG_VALUE`（`The argument 'filename' must be a file URL object...`）。这是最容易误判的一类问题——打包日志一切正常，只有真正 `require()` 才暴露。结论已写回 9.5 的「部署产物」一行，构建脚本不再保留内联分支。

**为什么类型检查与产物分离**：与主工程完全同口径——TS7 只做类型检查（其优势在检查速度），产物由 esbuild 生成。若改由 TS 编译器直接产出，需额外处理 `moduleResolution` 与 ESM→CJS 互操作，且会与主工程形成两套产物路径；统一交 esbuild 后，两边构建方式与排障方式一致。

### 13.3 模块职责与依赖方向

| 模块 | 职责 | 允许依赖 | 禁止 |
|------|------|----------|------|
| `index.ts` | HTTP 适配、路由分发、包络组装、IP 两阶段编排、只读缓存兜底编排、顶层 catch | auth、session、forward、guard、ipGuard、circuit、logger、errors、config、types | 直接调上游、直接读数据库 |
| `types.ts` | 共享接口与字面量联合类型；无运行时代码 | 无 | 依赖任何 lib（会被编译进产物） |
| `config.ts` | 解析并冻结 CONFIG、主密钥延迟校验 | Node 内置模块 | 依赖任何业务模块 |
| `crypto.ts` | 摘要、HMAC、AES-GCM、安全比较、随机串 | `node:crypto` | 依赖 store / 业务 |
| `repository.ts` | 七个数据动作 + 集合常量 + SDK 单例 + 只读缓存 | config、types | 依赖 actionRegistry / authentication |
| `actionRegistry.ts` | 动作表、动作解析、上游路径拼接 | config（仅基址）、types | 依赖 repository / authentication（保持纯数据） |
| `errors.ts` | 错误码、分类、`delivery` 判定、中文文案 | types | 依赖 repository / 任何业务模块 |
| `authentication.ts` | 主体校验：验签、会话校验、授权 | crypto、repository、errors、config、types | 依赖 forward（避免环） |
| `session.ts` | 配对码校验、会话签发与吊销、续期轮换与重用检测、失败计数 | repository、crypto、errors、config、types | 依赖 forward / logger |
| `accessToken.ts` | Token 获取、抢刷新权、调用微信 | repository、crypto、errors、config、types | 依赖 authentication |
| `forward.ts` | 上游请求、重试状态机、二进制/multipart | actionRegistry、accessToken、errors、config、types | 依赖 authentication / logger |
| `admission.ts` | 限流、配额、幂等三状态与回放 | repository、errors、logger、types | 依赖 forward |
| `ipPolicy.ts` | IP 两阶段闸门、滑动窗口计数、阶梯封禁、名单读写 | repository、errors、config、types | 依赖 forward / authentication |
| `circuit.ts` | 熔断状态、半开探测权 | repository、errors、config、types | 依赖 forward / authentication / logger |
| `logger.ts` | 日志落库、审计与告警事件 | repository、config、types | 依赖业务判定 |

**依赖方向铁律**：`index → {authentication, session, forward, admission, ipPolicy, circuit, logger}`，`authentication → {crypto, repository}`，`forward → {actionRegistry, accessToken, errors}`，`accessToken → repository`，`admission → repository`，`circuit → repository`。**禁止反向依赖与循环依赖**——`actionRegistry.ts` 一旦依赖 `repository` 就会把纯数据表拖进数据库初始化的启动路径；`types.ts` 一旦依赖 lib 就会把运行时代码带进本应零成本的类型层。

IP 阶段二需要知道「鉴权是否通过」。这个结果由 `index.ts` 在调用 `auth` 之后作为参数传给 `ipGuard`，`ipGuard` 自身不依赖 `auth`——v1.12 的依赖表里 `index.ts` 没有列出 `session` 与 `ipGuard`，而路由与两阶段编排都要用到它们，此处已补齐。

### 13.4 命名约定

| 对象 | 约定 | 示例 |
|------|------|------|
| 文件名 | camelCase、单文件单职责（与主工程一致） | `errors.ts`、`actionRegistry.ts` |
| 导出 | ESM 具名导出，禁止 default；由 esbuild 编译为 CJS | `export function resolveAction()` |
| 类型 | 跨模块共享类型集中在 `types.ts`；模块内私有类型就近声明 | `ActionRule`、`ProxyResponse` |
| 类型严格度 | 与根 `tsconfig.json` 同口径：`strict` + `noUncheckedIndexedAccess` | — |
| 类型断言 | 禁止 `any`；**禁止 `as unknown as` 双重断言**，用收窄、判空或调整返回类型解决 | — |
| 常量 | 全大写，集中在所属模块顶部 | `CONFIG`、`COLLECTIONS`、`ACTIONS` |
| 集合名 | `wx_` 前缀，复数 | `wx_request_logs` |
| 动作名 | 点分小写，与微信路径机械对应 | `draft.add`、`tag.members.tag` |
| 错误码 | 平台码全大写下划线；微信码保持数字 | `AUTH_INVALID`、`45009` |
| 缩进 | 4 空格 | — |

### 13.5 与主工程的边界

| 维度 | 约定 |
|------|------|
| 工作区 | `cloudbase/` 不在 `pnpm-workspace.yaml` 的包列表内；云函数 `package.json` 独立维护，避免云函数依赖污染插件依赖树 |
| 运行时依赖 | 只有 `@cloudbase/js-sdk`（v3，不低于 3.1）；不引入主工程的任何 dependency，也不引入 `@cloudbase/node-sdk` |
| 构建依赖 | `devDependencies` 声明与根工程**相同版本**的 TS7（`@typescript/native`）与 `esbuild`，避免两套工具链版本漂移 |
| 类型检查 | 独立 `tsconfig.json`，继承 `strict` / `noUncheckedIndexedAccess`；`pnpm --dir cloudbase run typecheck` 纳入 CI |
| 产物形态 | esbuild 单文件 CJS（`dist/<函数名>.js`），Node 24 直接加载；不产出 `.d.ts`，云函数无类型消费方 |
| 部署产物 | 按 13.2「上传范围」执行，`src/`、`scripts/`、`test/`、`tsconfig.json` 不上传 |
| 契约同步 | 签名算法、动作名、幂等键派生规则、响应包络属于跨端契约，改动必须同步更新本文档第 4/5 章与客户端实现，并更新两端共用的测试向量 |
| 版本 | 云函数版本与文档版本解耦；接口契约变更必须同步更新第 4 章动作表与本目录说明 |

### 13.6 扩展操作指引

| 扩展场景 | 操作步骤 | 是否改代码 |
|----------|----------|------------|
| 新增一个微信接口 | `actionRegistry.ts` 增一行（`write` / `idempotent` / `replayFields` 显式声明）→ 客户端授权配置追加动作名 → 更新文档第 4 章与附录 E | 只改配置表 |
| 启用一个预留动作（附录 E.3） | 先为它定义幂等键派生规则（5.1.6）→ `actionRegistry.ts` 登记 → **只**加入需要它的设备的授权列表 → 更新附录 E | 配置表 + 客户端派生规则 |
| 新增一个集合 | `repository.ts` 的 `COLLECTIONS` 加常量 → 控制台建集合 → 配 TTL/唯一索引 | 一行常量 |
| 新增一个错误码提示 | `errors.ts` 的 `ERROR_HINTS` 加一行 → 若需特殊重试语义再改 `classifyErrcode` | 一到两行 |
| 新增一个接入设备 | `issue-pairing-code.ts` 生成配对码 → 设备端在绑定对话框输入 → 云端自动写 `wx_clients` | 不改代码 |
| 新增一个公众号账号 | `init-data.ts` 写 `wx_accounts` 一条密文记录 → 加入客户端的 `accounts` | 不改代码 |
| 停用一台设备 | `revoke-device.ts <clientId>`（同时吊销其全部会话） | 不改代码 |
| 处置超时的幂等占位 | 人工核对后台 → `resolve-idempotency.ts <键> --as failed\|done` | 不改代码 |
| 调整重试/超时 | 改环境变量（`CLOUDBASE_MAX_ATTEMPTS` / `CLOUDBASE_TIMEOUT_MS`） | 不改代码 |
| 迁移到自建反代（方案 C） | 复用 `actionRegistry.ts`、`crypto.ts`、`errors.ts`、`accessToken.ts`，替换 `index.ts` 与 `repository.ts` 的宿主适配 | 只换适配层 |

### 13.7 文档与代码的对应关系

| 文档章节 | 落地文件 |
|----------|----------|
| 4.1 命名与转发规则 / 4.2 动作清单 | `lib/actionRegistry.ts` |
| 4.4 特殊接口处理 | `lib/forward.ts`（二进制与 multipart 分支） |
| 5.1 接入层 | `index.ts` |
| 5.2 鉴权层 | `lib/authentication.ts`、`lib/crypto.ts` |
| 5.3 转发层 | `lib/forward.ts`、`lib/accessToken.ts`、`lib/errors.ts` |
| 5.4 存储层 | `lib/repository.ts` |
| 6.2 登录认证与会话生命周期 | `lib/session.ts`、`lib/authentication.ts` |
| 6.4 密钥管理 | `lib/crypto.ts` + `scripts/encrypt-secret.ts` |
| 6.5 输入校验与注入防护 | `index.ts`（体积与结构校验）、`lib/forward.ts`（上传魔数校验） |
| 6.6 传输与响应头 | `index.ts`（响应头统一注入） |
| 6.12 提交前安全自检表 | 无对应文件，评审时逐项核对 |
| 5.2.6 分级限流与配额 / 5.3.5 幂等键 | `lib/admission.ts` |
| 5.2.7 IP 访问控制与自动封禁 | `lib/ipPolicy.ts`、`index.ts`（两阶段编排） |
| 6.8 熔断与降级 | `lib/circuit.ts` |
| 6.2.8 管理端 | `scripts/issue-pairing-code.ts`、`revoke-device.ts`、`resolve-idempotency.ts` |
| 5.1.6 幂等键派生规则 | 客户端 `src/modules/wechat/proxyIdempotency.ts`、两端共用的 `__tests__/cloudbase/unit/idempotency-key.test.ts` |
| 8 日志与可观测 | `lib/logger.ts` |
| 13.1 TS7 构建模式 | `cloudfunctions/wechat/scripts/build-functions.mjs`、`cloudbase/tsconfig.json` |
| 9.2 固定出口 IP | `scripts/verify-egress.ts` |
| 9.7 初始化数据 | `scripts/init-data.ts` |
| 14 测试策略 | `__tests__/cloudbase/unit/`、`__tests__/cloudbase/integration/` |

---

## 14. 测试策略

v1.12 有 26 项验收与 19 项安全自检，却没有测试策略：没有说明用什么框架、集成测试环境如何搭、并发与故障场景如何构造，`test/` 目录下只规划了 3 个文件，工时表里也没有测试任务。本章补齐这些，并与 9.9 的验收项逐项对应。

### 14.1 分层

| 层 | 对象 | 依赖 | 运行位置 |
|----|------|------|----------|
| 单元测试 | 纯函数与单一模块 | 无数据库、无网络 | CI，每次提交 |
| 集成测试 | 模块 + 测试环境数据库 + mock 上游 | 测试环境 `envId`、本地 mock 上游 | 手动触发，M2 起持续执行并留记录 |
| 验收 | 真实环境端到端行为 | 生产或预发环境、真实公众号 | 用户手工确认并留记录 |

### 14.2 框架与环境

- **框架**：vitest，与主工程一致；`pnpm --dir cloudbase run test` 跑单元测试，`run test:integration` 跑集成测试。
- **mock 上游**：`__tests__/cloudbase/integration/mock-wechat.ts` 是一个本地 HTTP 服务，模拟 `api.weixin.qq.com`。它按路径返回预设结果，并能编排：指定错误码、指定延迟、读到请求后不响应（模拟超时）、返回二进制、返回非 JSON、记录每个端点被调用的次数。集成测试通过 `WECHAT_API_ORIGIN` 把云函数指向它。
- **双实例模拟**：在同一进程内构造两个互不共享内存状态的模块实例（各自独立的 `token.ts` 与 `guard.ts`），共用同一个测试数据库，用来验证跨实例的 CAS 行为。
- **网关异常**：云函数响应被替换为 HTML 或空 body，用于 AC-22。
- **隔离**：集成测试只连独立的测试 `envId`，不触碰生产环境（见 6.10 环境隔离）。

### 14.3 单元测试清单

| 文件 | 覆盖内容 | 对应验收 |
|------|----------|----------|
| `signature.test.ts` | 规范化串拼接、原始字节摘要、篡改任一字段即失败、nonce 重放、常量时间比较的长度分支 | AC-2 / AC-3 |
| `actions.test.ts` | 路径无重复、`write` / `idempotent` / `replayFields` 全部显式声明、表内只有 54 个动作、幂等标记与附录 E.2 逐条一致 | AC-24 |
| `errors.test.ts` | 错误分类、三种 `delivery` 的判定、全部错误码都有中文文案且无英文原文 | AC-6 / AC-7 |
| `idempotency-key.test.ts` | 每类非幂等动作的键派生；键顺序变化不改变键；内容变化改变键；向量文件由客户端测试共用 | AC-31 |
| `input-validation.test.ts` | 请求体与文件两层体积上限、嵌套深度、键数量、MIME 白名单、MIME 与魔数不一致、客户端自带 `access_token` | AC-15 |
| `envelope.test.ts` | 5.1.4「必测分支」10 项，每一项的响应体六个字段齐全 | AC-21 |

### 14.4 集成测试清单

| 文件 | 覆盖内容 | 对应验收 |
|------|----------|----------|
| `token-lock.test.ts` | 双实例同时发现 Token 过期时上游 Token 端点只被调用 1 次；刷新权持有者中途消失后 15 秒内被接管；`standard` 与 `stable` 两种模式 | AC-4 / AC-27 |
| `session.test.ts` | 并发使用同一配对码只有 1 次成功；续期轮换后旧 `refreshToken` 失效并吊销全部会话；设备吊销后其 session 立即失效；组合锁定 | AC-17 / AC-18 / AC-19 / AC-30 |
| `guard.test.ts` | 令牌桶、四档日配额、内部重试不重复扣配额、幂等键缺失返回 400、首次失败后同键可重试、占位超时不自动重占并产生告警 | AC-5 / AC-13 / AC-23 / AC-28 |
| `ip-guard.test.ts` | 两阶段判定；携带有效凭据的请求不被封禁；伪造 `X-Forwarded-For` 不影响判定；软封与硬封阈值与时长；白名单优先；解封 30 秒内生效 | AC-25 / AC-26 |
| `circuit.test.ts` | 熔断打开期间上游请求数为 0 且不扣配额；到期后只有 1 个探测请求 | AC-14 |
| `forward.test.ts` | 非幂等动作在三种 `delivery` 下的重试行为；按上游 `Content-Type` 判定二进制；multipart 重建；免 token 动作的 query 拼接 | AC-6 / AC-8 |
| `store.test.ts` | 数据库不可用时已缓存客户端的只读请求成功、写请求被拒、无缓存客户端得到 500 | AC-32 |

### 14.5 覆盖率与门禁

| 对象 | 目标 |
|------|------|
| `lib/` 行覆盖率 | ≥ 85% |
| `lib/` 分支覆盖率 | ≥ 75% |
| `index.ts` 的响应出口 | 分支覆盖率 100%——`renderResponse` 是「格式统一」的唯一保证 |
| CI | `typecheck` + `lint` + 单元测试 + `pnpm audit`，任一失败不得合并 |
| 集成测试 | M2 阶段门之前全部执行一次，结果逐项记录 |

### 14.6 只能人工确认的验收项

以下验收项依赖真实环境或视觉效果，自动化无法替代。按项目约定，这些项由用户手工验证，不通过截图或无头浏览器代验，AI 侧不为此启动任何预览服务。

| 验收项 | 需要人工确认的内容 |
|--------|--------------------|
| AC-1 | 24 小时观察期内的 `40164` 计数 |
| AC-8 | 二维码与素材图片能否正常渲染 |
| AC-12 | 54 个动作在插件各功能分区中的实际表现 |
| AC-17 | 续期过程用户是否无感 |
| AC-29 | 网关能力的四项实测结论 |
| 设备绑定 UI | 配对码输入、隐私说明展示、设备列表与吊销入口是否可用 |

其余验收项均由单元测试或集成测试覆盖。测试结果的呈现方式遵循项目约定：**每项测试单独列出通过与失败**，不以「全部通过」一类汇总代替。

---

## 附录 A：动作表完整结构示例

```ts
/** 动作表：键为动作名，值为不可变规则；新增接口只加一行 */
const ACTIONS = {
    // 只读查询：可重试 3 次
    'menu.get': rule('/cgi-bin/menu/get', {
        method: 'GET',
        idempotent: true,
        write: false,
        replayFields: [],
    }),

    // 非幂等写：不确定送达时不重试，必须带幂等键
    'draft.add': rule('/cgi-bin/draft/add', {
        idempotent: false,
        write: true,
        replayFields: ['media_id'],
    }),

    // 上传：multipart + 长超时 + 非幂等
    'material.add_material': rule('/cgi-bin/material/add_material', {
        idempotent: false,
        query: ['type'],
        timeout: 'upload',
        upload: true,
        write: true,
        replayFields: ['media_id', 'url'],
    }),

    // 免 token + 可能返回二进制（实际以响应 Content-Type 判定）
    showqrcode: rule('/cgi-bin/showqrcode', {
        method: 'GET',
        auth: 'none',
        idempotent: true,
        query: ['ticket'],
        binary: true,
        write: false,
        replayFields: [],
    }),
} as const satisfies Record<string, ActionRule>

/** 动作名的字面量联合：授权配置、日志字段与客户端映射都以它为准 */
export type ActionName = keyof typeof ACTIONS
```

动作表用工厂函数收口重复字段。必填的三项没有默认值，必须显式传入：

```ts
/**
 * 构造一条规则。
 * 默认值只覆盖「绝大多数动作取值相同」的字段；
 * idempotent 与 write 决定重试与配额，replayFields 决定落库内容，三者必须显式传入。
 */
function rule(
    path: string,
    required: Pick<ActionRule, 'idempotent' | 'write' | 'replayFields'>,
    defaults: Partial<ActionRule> = {},
): ActionRule {
    return Object.freeze({
        path,
        method: 'POST',
        auth: 'token',
        query: [],
        timeout: 'default',
        binary: false,
        upload: false,
        deprecated: false,
        ...defaults,
        ...required,
    })
}

const DRAFT_ACTIONS = {
    'draft.add': rule('/cgi-bin/draft/add', { idempotent: false, write: true, replayFields: ['media_id'] }),
    'draft.update': rule('/cgi-bin/draft/update', { idempotent: true, write: true, replayFields: [] }),
    'draft.batchget': rule('/cgi-bin/draft/batchget', { idempotent: true, write: false, replayFields: [] }),
}
```

两点说明：

- `as const satisfies` 让键成为字面量类型：授权配置里的动作名写错、日志字段里的 `action` 拼错，都会在类型检查阶段暴露。`Readonly<Record<string, ActionRule>>` 的键是任意字符串，做不到这一点。`Object.freeze` 在运行期再拦一层。
- `write`、`idempotent`、`replayFields` 不设默认值。v1.12 的工厂函数默认 `write: false`、`idempotent: true`，漏写这两项的写动作会按只读动作的配额与重试策略执行——默认值朝不安全的一侧倾斜。`required` 放在展开顺序的最后，避免被 `defaults` 覆盖。

## 附录 B：客户端签名参考实现

```ts
import { createHash, createHmac, randomBytes } from 'node:crypto'

/** 计算请求签名：与云端校验逻辑逐字符一致 */
export function signProxyRequest(
    clientId: string,
    clientSecret: string,
    rawBody: string,
): { timestamp: string; nonce: string; signature: string } {
    const timestamp = Math.floor(Date.now() / 1000).toString()
    const nonce = randomBytes(16).toString('hex')
    const bodyDigest = createHash('sha256').update(rawBody, 'utf8').digest('hex')
    const canonical = [clientId, timestamp, nonce, bodyDigest].join('\n')
    const signature = createHmac('sha256', clientSecret).update(canonical, 'utf8').digest('hex')
    return { timestamp, nonce, signature }
}
```

注意：`rawBody` 必须是实际发送的字节串，签名后不得重新序列化。

服务端验签有三处容易出错：

- `timingSafeEqual` 要求两个缓冲区等长。先比较两个十六进制串的长度，不等直接判失败，再进入常量时间比较。
- 摘要针对**收到的原始字节**计算。接入层须保留原始 `rawBody` 供验签使用，解析后的 JSON 另存；对解析结果重新序列化再算摘要，是签名验证失败最常见的原因。
- 客户端对续期请求不自动重试——重试会复用旧 `refreshToken`，触发 6.2.4 的重用检测并吊销该设备的全部会话。

## 附录 C：集合初始化要点

| 集合 | 必须手写初始化 | 说明 |
|------|----------------|------|
| `wx_accounts` | 是 | 至少一条，否则动作全部无法解析到 appid |
| `wx_clients` | 否（推荐用配对流程） | 首次绑定设备时由 `/v1/auth/pair` 自动创建；手工初始化仅用于应急或脚本客户端 |
| `wx_pairings` | 否 | 生成配对码时写入 |
| `wx_sessions` | 否 | 登录时自动创建 |
| `wx_tokens` | 否 | 首次调用自动创建 |
| `wx_nonces` | 否 | 首次调用自动创建 |
| `wx_idempotency` | 否 | 首次带键调用自动创建 |
| `wx_quota` | 否 | 首次计数自动创建 |
| `wx_ip_guard` | 否（建议预置白名单） | 首次触发阈值或手动加入时创建；**上线前先手工写入一条 `allow`（自家出口 IP）**，避免部署期误封 |
| `wx_circuits` | 否 | 首次熔断时自动创建；无 TTL |
| `wx_request_logs` | 否 | 自动创建 |

集合共 11 个，字段口径以 5.4「关键字段定义」为准。

## 附录 D：常见坑位提示

| 坑位 | 表现 | 原因 |
|------|------|------|
| 云函数绑 VPC 后全超时 | 所有上游请求失败 | VPC 未配 NAT，无法出公网 |
| 白名单填成内网 IP | `40164` 持续 | 白名单要填 NAT 绑定的**公网 EIP** |
| 签名验证总失败 | 401 且重算对不上 | 用对象重新序列化算摘要，而非原始字节 |
| 时间戳用毫秒 | 401 请求已过期 | 协议要求秒级整数 |
| nonce 复用 | 第二次 401 | 客户端应每次请求生成新 nonce |
| 上传报体积错误 | 413 或上游 40006 | 原始文件超过 `WECHAT_MAX_MEDIA_BYTES`（默认 4 MiB）；本期不支持更大文件，需先压缩 |
| 幂等键用随机数 | 重试时每次都是新键，后台出现重复草稿 | 键必须按 5.1.6 由业务内容或持久化的操作 ID 派生 |
| 幂等记录停在 `pending` | 同键重试一直 409 | 首次执行结果未知；不要删记录后重发，先到后台核对再用 `resolve-idempotency.ts` 处置 |
| 多实例同时刷新 Token | 周期性 `40001`，库里 Token 刚写入就失效 | 调用微信之前没有先抢刷新权（见 5.3.3） |
| 已认证请求被 IP 封禁 | 合法设备突然 403 `IP_BLOCKED` | IP 判定没有分两阶段，在鉴权前对携带凭据的请求做了黑名单判定 |
| 取不到可信来源 IP | 封禁阈值从未触发，或同一个空键被封 | 读了客户端可伪造的 `X-Forwarded-For`，或来源字段名与网关实际不符（T-38 实测） |
| 签名失败被锁 | 合法设备突然 429 | 锁定按「clientId + 来源 IP」组合计数，换网络或等待 15 分钟；他人无法用你的 `clientId` 把你锁住 |
| 主密钥误改 | 全部 `CREDENTIAL_INVALID` | 环境变量变更后旧密文不可解，需回滚或重加密 |

---

## 附录 E：API 接口总表

### E.1 平台端点（12 个）

| # | 方法 | 路径 | 鉴权 | 幂等 | 说明 |
|---|------|------|------|------|------|
| P-01 | POST | `/v1/auth/pair` | C 配对码 | 否 | 首次绑定设备：校验请求体 `pairingCode` 中的一次性配对码，签发 `clientId` + `clientSecret`，并登记设备名与分组 |
| P-02 | POST | `/v1/auth/session` | A 签名 | 是 | 用设备凭据换会话：返回 `sessionToken`（2 小时）与 `refreshToken`（30 天） |
| P-03 | POST | `/v1/auth/refresh` | A 签名 | 是 | 续期会话：请求体 `{ refreshToken }`；签发新 session 并轮换 refreshToken，旧的立即失效；已失效的 refreshToken 再次出现即吊销该设备全部会话 |
| P-04 | POST | `/v1/auth/logout` | B 会话 | 是 | 吊销当前会话，仅影响本次登录，不影响同设备其他窗口与其他设备 |
| P-05 | GET | `/v1/auth/devices` | B 会话 | 是 | 列出本组设备：设备名、最后活跃时间、在线会话数、状态；支持 `limit` + `cursor` |
| P-06 | DELETE | `/v1/auth/devices/{clientId}` | B 会话 | 是 | 吊销指定设备：其全部会话立即失效，用于设备丢失或电脑转手 |
| P-07 | POST | `/v1/invoke` | B 会话 | 视 action | 唯一业务入口：`{ account, action, query, body, file }` 转发到对应微信接口 |
| P-08 | GET | `/v1/security/ips` | B 会话（owner） | 是 | 分页列出封禁与白名单：哈希前缀、级别、原因、到期时间、最后活跃 |
| P-09 | POST | `/v1/security/ips` | B 会话（owner） | 否 | 加入黑名单或白名单：`{ ip, level, durationSeconds?, reason }`，写审计事件 |
| P-10 | DELETE | `/v1/security/ips/{ip}` | B 会话（owner） | 是 | 解封或移除白名单；明文 IP 哈希后定位，30 秒内生效 |
| P-11 | GET | `/v1/actions` | B 会话 | 是 | 动作自省：返回全部动作的名称、上游路径、方法、参数位置、幂等标记，供客户端调试与能力探测 |
| P-12 | GET | `/health` | 无 | 是 | 独立 health 云函数的存活与配置自检：返回 `serverTime`、`windowSeconds`、`apiVersion`、`actionCount`、`isConfigReady`，不含任何密钥 |

### E.2 业务动作 · 当前项目所需（54 个）

#### 菜单（3）

| # | 动作名 | 上游路径 | 方法 | 参数 | 幂等 | 说明 |
|---|--------|----------|------|------|------|------|
| A-01 | `menu.get` | `/cgi-bin/menu/get` | GET | — | 是 | 读取当前菜单结构：一级/二级按钮、类型（点击/跳转/小程序）与跳转地址 |
| A-02 | `menu.create` | `/cgi-bin/menu/create` | POST | body | 是 | 用完整结构覆盖写入菜单，是唯一生效入口（平台不支持增量更新） |
| A-03 | `menu.delete` | `/cgi-bin/menu/delete` | GET | — | 是 | 清空自定义菜单，账号回到「无菜单」默认状态 |

#### 粉丝与标签（12）

| # | 动作名 | 上游路径 | 方法 | 参数 | 幂等 | 说明 |
|---|--------|----------|------|------|------|------|
| A-04 | `user.get` | `/cgi-bin/user/get` | GET | `next_openid` | 是 | 分页拉取关注者 openid 列表，单页上限 1 万，用游标翻页 |
| A-05 | `user.info.batchget` | `/cgi-bin/user/info/batchget` | POST | body | 是 | 按 1~100 个 openid 批量取昵称、头像、标签、关注时间与来源 |
| A-06 | `user.info.updateremark` | `/cgi-bin/user/info/updateremark` | POST | body | 是 | 给单个粉丝设置备注名（最长 30 字符），仅本账号可见 |
| A-07 | `tag.list` | `/cgi-bin/tags/get` | GET | — | 是 | 读取全部标签及每个标签下的粉丝数 |
| A-08 | `tag.create` | `/cgi-bin/tags/create` | POST | body | 否 | 新建标签（名称 1~30 字符）；重名会返回 `45157`，故非幂等 |
| A-09 | `tag.update` | `/cgi-bin/tags/update` | POST | body | 是 | 按 tag id 重命名标签，覆盖语义 |
| A-10 | `tag.delete` | `/cgi-bin/tags/delete` | POST | body | 是 | 删除标签；粉丝本身不受影响，仅解除归属关系 |
| A-11 | `tag.members.tag` | `/cgi-bin/tags/members/batchtagging` | POST | body | 是 | 给 1~100 个 openid 批量打标签 |
| A-12 | `tag.members.untag` | `/cgi-bin/tags/members/batchuntagging` | POST | body | 是 | 从指定标签批量移除粉丝 |
| A-13 | `tag.members.blacklist` | `/cgi-bin/tags/members/batchblacklist` | POST | body | 是 | 批量拉黑，拉黑后该粉丝收不到群发消息 |
| A-14 | `tag.members.unblacklist` | `/cgi-bin/tags/members/batchunblacklist` | POST | body | 是 | 批量解除拉黑 |
| A-15 | `tag.members.getblacklist` | `/cgi-bin/tags/members/getblacklist` | POST | body | 是 | 分页读取黑名单 openid，用 `begin_openid` 作游标 |

#### 数据统计（21）

| # | 动作名 | 上游路径 | 方法 | 参数 | 幂等 | 说明 |
|---|--------|----------|------|------|------|------|
| A-16 | `datacube.getusersummary` | `/datacube/getusersummary` | POST | body | 是 | 按日取新增关注、取消关注、净增与累计用户数 |
| A-17 | `datacube.getusercumulate` | `/datacube/getusercumulate` | POST | body | 是 | 按日取累计关注用户总数（与上一接口互补） |
| A-18 | `datacube.getarticlesummary` | `/datacube/getarticlesummary` | POST | body | 是 | 按日取图文群发的送达人数、阅读次数、分享次数等汇总 |
| A-19 | `datacube.getuserreadhour` | `/datacube/getuserreadhour` | POST | body | 是 | 按小时取各渠道阅读次数分布，用于找发文最佳时段 |
| A-20 | `datacube.getusersharehour` | `/datacube/getusersharehour` | POST | body | 是 | 按小时取分享与转发次数分布 |
| A-21 | `datacube.getuserread` | `/datacube/getuserread` | POST | body | 是 | 按日取阅读来源明细（公众号会话、朋友圈、历史消息、搜一搜等） |
| A-22 | `datacube.getusershare` | `/datacube/getusershare` | POST | body | 是 | 按日取分享来源与转发路径 |
| A-23 | `datacube.getarticletotal` | `/datacube/getarticletotal` | POST | body | 是 | 按 `msgid` 取单次群发的整体表现 |
| A-24 | `datacube.getbizsummary` | `/datacube/getbizsummary` | POST | body | 是 | 取账号级汇总指标，用于概览卡片 |
| A-25 | `datacube.getarticleread` | `/datacube/getarticleread` | POST | body | 是 | 按文章维度取阅读次数与人数 |
| A-26 | `datacube.getarticleshare` | `/datacube/getarticleshare` | POST | body | 是 | 按文章维度取分享与转发数据 |
| A-27 | `datacube.getarticletotaldetail` | `/datacube/getarticletotaldetail` | POST | body | 是 | 按文章取详细数据（含分渠道拆分） |
| A-28 | `datacube.getupstreammsg` | `/datacube/getupstreammsg` | POST | body | 是 | 按日取用户消息发送量与消息类型分布 |
| A-29 | `datacube.getupstreammsghour` | `/datacube/getupstreammsghour` | POST | body | 是 | 按小时取消息发送分布，用于判断互动高峰 |
| A-30 | `datacube.getupstreammsgweek` | `/datacube/getupstreammsgweek` | POST | body | 是 | 按周聚合消息统计 |
| A-31 | `datacube.getupstreammsgmonth` | `/datacube/getupstreammsgmonth` | POST | body | 是 | 按月聚合消息统计 |
| A-32 | `datacube.getupstreammsgdist` | `/datacube/getupstreammsgdist` | POST | body | 是 | 按日取「发送次数分档」的用户分布 |
| A-33 | `datacube.getupstreammsgdistweek` | `/datacube/getupstreammsgdistweek` | POST | body | 是 | 按周取发送次数分档分布 |
| A-34 | `datacube.getupstreammsgdistmonth` | `/datacube/getupstreammsgdistmonth` | POST | body | 是 | 按月取发送次数分档分布 |
| A-35 | `datacube.getinterfacesummary` | `/datacube/getinterfacesummary` | POST | body | 是 | 按日取各接口调用次数与失败率，用于自检平台健康度 |
| A-36 | `datacube.getinterfacesummaryhour` | `/datacube/getinterfacesummaryhour` | POST | body | 是 | 按小时取接口调用统计，用于定位突发 |

#### 素材（3）

| # | 动作名 | 上游路径 | 方法 | 参数 | 幂等 | 说明 |
|---|--------|----------|------|------|------|------|
| A-37 | `material.add_material` | `/cgi-bin/material/add_material` | POST | `type` + multipart | 否 | 上传图片/语音/视频为永久素材，返回 `media_id` 与（图片的）可访问 `url` |
| A-38 | `material.del_material` | `/cgi-bin/material/del_material` | POST | body | 是 | 按 `media_id` 删除永久素材，不可恢复 |
| A-39 | `material.get_material` | `/cgi-bin/material/get_material` | POST | body | 是 | 按 `media_id` 取内容；图片返回二进制，视频返回元信息 |

#### 草稿与发布（5）

| # | 动作名 | 上游路径 | 方法 | 参数 | 幂等 | 说明 |
|---|--------|----------|------|------|------|------|
| A-40 | `draft.add` | `/cgi-bin/draft/add` | POST | body | 否 | 新建草稿（一次最多 8 篇图文），返回 `media_id`；重复调用会产生多条草稿 |
| A-41 | `draft.update` | `/cgi-bin/draft/update` | POST | body | 是 | 按 `media_id` + `index` 更新草稿中的某一篇，覆盖语义 |
| A-42 | `draft.batchget` | `/cgi-bin/draft/batchget` | POST | body | 是 | 分页读草稿列表（`offset`/`count`，每页最多 20） |
| A-43 | `freepublish.submit` | `/cgi-bin/freepublish/submit` | POST | body | 否 | 把草稿提交为发布任务（异步），返回 `publish_id`；重复提交会二次群发 |
| A-44 | `freepublish.get` | `/cgi-bin/freepublish/get` | POST | body | 是 | 按 `publish_id` 查结果：0 成功 / 1 进行中 / 其余失败，并给出文章链接与 `article_id` |

#### 留言（8）

| # | 动作名 | 上游路径 | 方法 | 参数 | 幂等 | 说明 |
|---|--------|----------|------|------|------|------|
| A-45 | `comment.list` | `/cgi-bin/comment/list` | POST | body | 是 | 按 `msg_data_id` + `index` 分页读留言，可按已选/未选筛选 |
| A-46 | `comment.open` | `/cgi-bin/comment/open` | POST | body | 是 | 为该图文开启留言功能 |
| A-47 | `comment.close` | `/cgi-bin/comment/close` | POST | body | 是 | 关闭留言功能 |
| A-48 | `comment.reply.add` | `/cgi-bin/comment/reply/add` | POST | body | 否 | 给指定留言追加作者回复；每条留言仅一条，改回复须先删后加 |
| A-49 | `comment.reply.delete` | `/cgi-bin/comment/reply/delete` | POST | body | 是 | 删除作者回复 |
| A-50 | `comment.markelect` | `/cgi-bin/comment/markelect` | POST | body | 是 | 把留言设为精选（每篇上限 100 条） |
| A-51 | `comment.unmarkelect` | `/cgi-bin/comment/unmarkelect` | POST | body | 是 | 取消精选 |
| A-52 | `comment.delete` | `/cgi-bin/comment/delete` | POST | body | 是 | 删除留言，读者侧同步消失 |

#### 二维码（2）

| # | 动作名 | 上游路径 | 方法 | 参数 | 幂等 | 说明 |
|---|--------|----------|------|------|------|------|
| A-53 | `qrcode.create` | `/cgi-bin/qrcode/create` | POST | body | 否 | 生成带参二维码票据（临时/永久），返回 `ticket` 与有效期；每次生成新票据 |
| A-54 | `showqrcode` | `/cgi-bin/showqrcode` | GET | `ticket` | 是 | 按 `ticket` 换二维码图片；**免 token**，不受 IP 白名单约束 |

### E.3 业务动作 · 扩展预留（15 个）

下表是候选清单，**不登记进生产动作表**，因此不在 `/v1/actions` 的返回里，也不受鉴权、限流、日志与重试策略约束（因为根本调不到）。启用其中任何一个之前，先按 13.6 为它定义幂等键派生规则、在 `actions.ts` 登记，并只加进需要它的设备的授权列表。群发与消息类动作不可撤销，尤其如此。

| # | 动作名 | 上游路径 | 方法 | 参数 | 幂等 | 说明 |
|---|--------|----------|------|------|------|------|
| X-01 | `draft.get` | `/cgi-bin/draft/get` | POST | body | 是 | 按 `media_id` 取草稿完整内容，用于回填编辑 |
| X-02 | `draft.delete` | `/cgi-bin/draft/delete` | POST | body | 是 | 删除草稿 |
| X-03 | `draft.count` | `/cgi-bin/draft/count` | POST | — | 是 | 取草稿总数，用于列表分页 |
| X-04 | `freepublish.delete` | `/cgi-bin/freepublish/delete` | POST | body | 是 | 删除已发布图文（不影响已送达消息） |
| X-05 | `freepublish.batchget` | `/cgi-bin/freepublish/batchget` | POST | body | 是 | 分页读已发布列表，用于「已发布管理」 |
| X-06 | `material.batchget` | `/cgi-bin/material/batchget_material` | POST | body | 是 | 分页读永久素材列表（按类型） |
| X-07 | `material.count` | `/cgi-bin/material/get_materialcount` | POST | — | 是 | 取各类型素材数量与容量占用 |
| X-08 | `user.info` | `/cgi-bin/user/info` | GET | `openid` `lang` | 是 | 取单个粉丝详情，用于详情面板 |
| X-09 | `mass.sendall` | `/cgi-bin/message/mass/sendall` | POST | body | 否 | 按标签/全体群发（需认证主体）；额度：订阅号每天 1 次、服务号每月 4 次 |
| X-10 | `mass.send` | `/cgi-bin/message/mass/send` | POST | body | 否 | 按 openid 列表群发 |
| X-11 | `mass.get` | `/cgi-bin/message/mass/get` | POST | body | 是 | 查群发任务状态 |
| X-12 | `mass.delete` | `/cgi-bin/message/mass/delete` | POST | body | 是 | 删除群发（仅限未送达部分） |
| X-13 | `message.custom.send` | `/cgi-bin/message/custom/send` | POST | body | 否 | 发送客服消息（48 小时互动窗口内） |
| X-14 | `message.template.send` | `/cgi-bin/message/template/send` | POST | body | 否 | 发送模板消息（需已配置模板） |
| X-15 | `shorturl.create` | `/cgi-bin/shorturl` | POST | body | 否 | 长链接转短链，用于正文外链 |

### E.4 数量核对

| 分类 | 数量 | 说明 |
|------|------|------|
| 平台端点 | 12 | 认证与设备 6 + 业务入口 1 + 访问控制 3 + 动作自省 1 + 健康检查 1 |
| 业务动作（现用） | 54 | 菜单 3 + 粉丝标签 12 + 统计 21 + 素材 3 + 草稿发布 5 + 留言 8 + 二维码 2 |
| 业务动作（预留） | 15 | 草稿 3 + 发布 2 + 素材 2 + 粉丝 1 + 群发 4 + 消息 2 + 短链 1 |
| **合计** | **81** | 12 + 54 + 15。其中 15 个预留动作未登记，启用后才纳入鉴权、限流、日志、重试策略 |

数字口径（全文以此为准）：平台端点 **12** 个、现用动作 **54** 个、预留动作 **15** 个、接口合计 **81** 个。v1.12 及更早的变更记录里出现过 77、78、8 个端点等数字，它们是当时的计数，已被本表取代。

新增接口的落地成本：在 `actions.ts` 增一行（显式声明 `write` / `idempotent` / `replayFields`）→ 非幂等动作先定义幂等键派生规则 → 客户端授权配置追加动作名 → 更新本附录，无需改动路由、鉴权、转发、日志任何代码（见 13.6）。
