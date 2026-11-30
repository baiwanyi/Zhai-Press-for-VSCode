---
name: cloud-function-template
description: CloudBase 云函数模板的注册、检索、生成与校验。当需要新增云函数、从模板生成函数目录（scaffold）、登记或修改模板元数据、查看模板的触发方式/入参/返回值/依赖/错误处理/日志，或排查模板与注册表不一致时使用。触发词：新增云函数、云函数模板、scaffold、模板注册表、template validate、模板在哪。
---

# 云函数模板

本技能指向 `cloudbase/skills/` 下的模板体系。**完整规范在 `cloudbase/skills/cloudfunctions/SKILL.md`**，本文件只做技能注册与入口，
避免两处维护同一份内容。

## 快速开始

```bash
cd cloudbase
pnpm run template list                      # 检索已有模板
pnpm run template show event-function       # 查看完整元数据（JSON）
pnpm run template scaffold <函数名>          # 按模板生成新函数目录
pnpm run template validate                  # 校验注册表与磁盘一致性
pnpm run template add <id> [--from <目录>]   # 注册新模板
pnpm run template remove <id> [--delete-files]
```

## 使用前必读

改动模板或注册表前先读 `cloudbase/skills/cloudfunctions/SKILL.md`，其中定义了：

- 存放位置 `templates/<模板 id>/` 与命名规范（kebab-case，且与 registry 的 `id` 一致）
- 六类结构声明：`trigger` / `params` / `returns` / `dependencies` / `errorHandling` / `logging`
- 新函数生成后的后续步骤（tsconfig include、README、门禁）
- 三道校验闸：`template validate`、`check:standards` 的「模板注册表」与「模板规范」

## 红线

1. 模板不放 `cloudfunctions/`——该目录下每个子目录都会被构建与部署。
2. 响应一律经 `shared/envelope` 的构造器，禁止手写六字段包络。
3. 错误归一必须用 `createEnvelopeNormalizer`，保证未知异常也落到包络。
4. 入口不得直接读 `process.env`，配置收敛到 `lib/config.ts`。
5. 只登记 id、不写六类信息的模板视为未完成，`template validate` 会报缺字段。
