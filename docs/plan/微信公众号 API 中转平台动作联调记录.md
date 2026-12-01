# 微信公众号 API 中转平台动作联调记录

**版本**：v1.0  
**日期**：2026-12-01  
**状态**：待真实环境执行（本文件为逐项记录表与判定口径）  
**口径来源**：`docs/plan/微信公众号 API 中转平台项目侧实施计划.md` AC-21  
**动作来源**：`cloudbase/cloudfunctions/wechat/lib/actionRegistry.ts`

---

## 1. 记录规则

1. 每个动作单独一行，逐项记录结果，不以汇总替代。
2. 结果枚举只有三种：**通过** / **失败** / **环境受限**。
3. 环境受限**不计为通过**，必须由 User / PM 明确豁免、写明原因并安排补验日期。
4. 证据一律填平台返回的 `requestId`，不填截图。
5. 失败项必须写明错误码与处理后是否复测。

## 2. 口径说明

- 动作表实为 **57 项**：业务动作 **54 项** + 平台连通性动作 **3 项**（`base.callbackcheck`、`base.getapidomainip`、`base.getcallbackip`）。
- AC-21 以 54 个业务动作判定；3 个平台连通性动作单列在第 4 节记录。

## 3. 业务动作清单（54 项）

> 「非幂等」列标 ★ 的动作必须携带幂等键，缺失时客户端会提前拦截并提示。

### 3.1 自定义菜单（3）

| # | 动作 | 能力 | 非幂等 | 结果 | requestId | 备注 |
|---:|---|---|:--:|---|---|---|
| 1 | `menu.get` | 读取当前菜单 | | 待联调 | | |
| 2 | `menu.create` | 整棵覆盖菜单 | | 待联调 | | |
| 3 | `menu.delete` | 删除菜单 | | 待联调 | | |

### 3.2 粉丝与标签（12）

| # | 动作 | 能力 | 非幂等 | 结果 | requestId | 备注 |
|---:|---|---|:--:|---|---|---|
| 4 | `user.get` | 粉丝列表 | | 待联调 | | |
| 5 | `user.info.batchget` | 批量粉丝详情 | | 待联调 | | openid 不落日志 |
| 6 | `user.info.updateremark` | 修改备注 | | 待联调 | | |
| 7 | `tag.list` | 标签列表 | | 待联调 | | |
| 8 | `tag.create` | 新建标签 | ★ | 待联调 | | 重复提交不得产生重复标签 |
| 9 | `tag.update` | 重命名标签 | | 待联调 | | |
| 10 | `tag.delete` | 删除标签 | | 待联调 | | |
| 11 | `tag.members.tag` | 批量打标签 | | 待联调 | | |
| 12 | `tag.members.untag` | 批量取消标签 | | 待联调 | | |
| 13 | `tag.members.blacklist` | 拉黑 | | 待联调 | | |
| 14 | `tag.members.unblacklist` | 取消拉黑 | | 待联调 | | |
| 15 | `tag.members.getblacklist` | 黑名单列表 | | 待联调 | | |

### 3.3 数据统计（21）

| # | 动作 | 能力 | 非幂等 | 结果 | requestId | 备注 |
|---:|---|---|:--:|---|---|---|
| 16 | `datacube.getusersummary` | 用户增减 | | 待联调 | | |
| 17 | `datacube.getusercumulate` | 累计用户 | | 待联调 | | |
| 18 | `datacube.getarticlesummary` | 图文群发概况 | | 待联调 | | |
| 19 | `datacube.getuserreadhour` | 分时阅读 | | 待联调 | | |
| 20 | `datacube.getusersharehour` | 分时分享 | | 待联调 | | |
| 21 | `datacube.getuserread` | 日报阅读 | | 待联调 | | |
| 22 | `datacube.getusershare` | 日报分享 | | 待联调 | | |
| 23 | `datacube.getarticletotal` | 图文总览 | | 待联调 | | |
| 24 | `datacube.getbizsummary` | 接口分析 | | 待联调 | | |
| 25 | `datacube.getarticleread` | 图文阅读 | | 待联调 | | |
| 26 | `datacube.getarticleshare` | 图文分享 | | 待联调 | | |
| 27 | `datacube.getarticletotaldetail` | 图文详情 | | 待联调 | | |
| 28 | `datacube.getupstreammsg` | 消息发送概况 | | 待联调 | | |
| 29 | `datacube.getupstreammsghour` | 分时消息 | | 待联调 | | |
| 30 | `datacube.getupstreammsgweek` | 周消息 | | 待联调 | | |
| 31 | `datacube.getupstreammsgmonth` | 月消息 | | 待联调 | | |
| 32 | `datacube.getupstreammsgdist` | 消息分布 | | 待联调 | | |
| 33 | `datacube.getupstreammsgdistweek` | 周消息分布 | | 待联调 | | |
| 34 | `datacube.getupstreammsgdistmonth` | 月消息分布 | | 待联调 | | |
| 35 | `datacube.getinterfacesummary` | 接口调用日报 | | 待联调 | | |
| 36 | `datacube.getinterfacesummaryhour` | 接口调用分时 | | 待联调 | | |

### 3.4 素材（3）

| # | 动作 | 能力 | 非幂等 | 结果 | requestId | 备注 |
|---:|---|---|:--:|---|---|---|
| 37 | `material.add_material` | 上传永久素材 | ★ | 待联调 | | 仅验证 ≤4 MiB，大素材直传不在范围 |
| 38 | `material.del_material` | 删除素材 | | 待联调 | | |
| 39 | `material.get_material` | 读取素材 | | 待联调 | | 二进制展示由用户手工确认 |

### 3.5 草稿与发布（5）

| # | 动作 | 能力 | 非幂等 | 结果 | requestId | 备注 |
|---:|---|---|:--:|---|---|---|
| 40 | `draft.add` | 新建草稿 | ★ | 待联调 | | 重复提交不得产生重复草稿 |
| 41 | `draft.update` | 更新草稿 | | 待联调 | | 覆盖型写，允许按平台声明重试 |
| 42 | `draft.batchget` | 草稿列表 | | 待联调 | | |
| 43 | `freepublish.submit` | 提交发布 | ★ | 待联调 | | 必须由调用方提供 operationKey |
| 44 | `freepublish.get` | 发布状态 | | 待联调 | | |

### 3.6 留言（8）

| # | 动作 | 能力 | 非幂等 | 结果 | requestId | 备注 |
|---:|---|---|:--:|---|---|---|
| 45 | `comment.list` | 留言列表 | | 待联调 | | |
| 46 | `comment.open` | 打开留言 | | 待联调 | | |
| 47 | `comment.close` | 关闭留言 | | 待联调 | | |
| 48 | `comment.reply.add` | 新增回复 | ★ | 待联调 | | 改回复须先删后加 |
| 49 | `comment.reply.delete` | 删除回复 | | 待联调 | | |
| 50 | `comment.markelect` | 设为精选 | | 待联调 | | |
| 51 | `comment.unmarkelect` | 取消精选 | | 待联调 | | |
| 52 | `comment.delete` | 删除留言 | | 待联调 | | |

### 3.7 二维码（2）

| # | 动作 | 能力 | 非幂等 | 结果 | requestId | 备注 |
|---:|---|---|:--:|---|---|---|
| 53 | `qrcode.create` | 创建关注票据 | ★ | 待联调 | | 重复提交不得产生重复票据 |
| 54 | `showqrcode` | 按票据取图 | | 待联调 | | 图片渲染由用户手工确认 |

## 4. 平台连通性动作（3 项，单列）

| # | 动作 | 能力 | 结果 | requestId | 备注 |
|---:|---|---|---|---|---|
| B1 | `base.callbackcheck` | 回调连通性 | 待联调 | | 不计入 54 |
| B2 | `base.getapidomainip` | 官方 API 域名 IP | 待联调 | | 不计入 54 |
| B3 | `base.getcallbackip` | 官方回调 IP 列表 | 待联调 | | 不计入 54 |

## 5. 幂等键验证（AC-22）

| 动作 | 重复提交次数 | 期望 | 实际重复实体数 | 结果 | 证据 |
|---|---:|---|---:|---|---|
| `draft.add` | 20 | 0 | | 待验证 | |
| `freepublish.submit` | 20 | 0 | | 待验证 | |
| `material.add_material` | 20 | 0 | | 待验证 | |
| `comment.reply.add` | 20 | 0 | | 待验证 | |
| `tag.create` | 20 | 0 | | 待验证 | |
| `qrcode.create` | 20 | 0 | | 待验证 | |

判定：重复实体数必须为 0；同键重放的响应带 `meta.replayed=true`，按成功处理。

## 6. 异常与治理场景（AC-23～AC-25）

| # | 场景 | 期望行为 | 结果 | 证据 |
|---:|---|---|---|---|
| E1 | 429 限流 | 不自动重试，按 `retryAfterSeconds` 提示 | 待验证 | |
| E2 | 熔断打开 | 提示账号被熔断与等待时间 | 待验证 | |
| E3 | 普通请求超时 | 提示网络异常，页面保持可编辑 | 待验证 | |
| E4 | 上传超时 | 不重复提交，按幂等键确认结果 | 待验证 | |
| E5 | 非 JSON（HTML）响应 | 降级为网络错误，不崩溃 | 待验证 | |
| E6 | 空响应 | 降级为网络错误，不崩溃 | 待验证 | |
| E7 | 不确定送达（超时） | 非幂等动作不自动重试，自动重试数为 0 | 待验证 | |
| E8 | 会话过期 | 先续期，续期失败引导重新绑定 | 待验证 | |
| E9 | 设备被吊销 | 本地清会话并提示重新绑定 | 待验证 | |
| E10 | 平台不可用 | 明确提示平台不可用，不提供本地直连 | 待验证 | |

## 7. 环境受限登记

| 动作 | 受限原因 | 豁免人 | 补验日期 | 备注 |
|---|---|---|---|---|
| （待填） | | | | |
