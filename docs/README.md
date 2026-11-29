# 文档索引（从这里开始）

> 仓库里的 markdown 不算少，但**只有两类需要你按需读**，第三类是历史记录、当踩坑日记看就行。
> 新增文档时请同时更新这张表。

## 一、规范 / 契约（改代码前先读，属于"必须遵守"）

| 文档 | 什么时候读 | 体量 |
| --- | --- | --- |
| [README.md](../README.md) | 第一次接触项目；查功能、环境变量、常见问题 | ~870 行，按目录跳读 |
| [docs/architecture/api-contract.md](architecture/api-contract.md) | 新增/修改 API 路由；**先看 §0 现状速查**确认哪些只是设计稿 | ~420 行 |
| [docs/architecture/persistence-auth.md](architecture/persistence-auth.md) | 动 Supabase 表结构、RLS、账号模型 | 231 行 |
| [.github/copilot-instructions.md](../.github/copilot-instructions.md) | **AI agent 的入口**：代码约定、提交/合并流程、部署注意事项 | ~110 行 |

## 二、运维手册（出事时看，按症状找）

| 文档 | 什么时候读 | 体量 |
| --- | --- | --- |
| [docs/operations/deployment.md](operations/deployment.md) | 部署/上线相关：Workers Builds 配置、变量、域名、部署后验证、健康检查、`/admin`、Staging | 249 行 |
| [docs/faq.md](faq.md) | 构建失败、行情空白、多语言、性能等常见问题 | 122 行 |
| [docs/operations/supabase-field-notes.md](operations/supabase-field-notes.md) | 建表/迁移/权限报错；Supabase 各种坑（**建表必须 grant**） | 610 行 |
| [docs/operations/supabase-setup.md](operations/supabase-setup.md) | 从零配置 Supabase、Google 登录、Turnstile | 313 行 |
| [docs/operations/cost-guardrails.md](operations/cost-guardrails.md) | 担心 Cloudflare/Supabase/Resend 花销；cron 频率与门控 | 110 行 |
| [docs/operations/git-hygiene.md](operations/git-hygiene.md) | **每次任务收尾**：分支/引用/检查点清理清单 | 70 行 |
| [workers/alerts/README.md](../workers/alerts/README.md) | 改提醒 Worker；验证邮件链路（发信 + 退订） | 160 行 |

## 三、历史记录（当日记看，不是规范）

| 文档 | 说明 |
| --- | --- |
| [docs/operations/lessons-learned.md](operations/lessons-learned.md) | 2026-11 这一轮踩过的 10 个坑：现象 → 根因 → 现在的做法 → 细节在哪 |

> `lessons-learned.md` 只记录**已经修好**的事；如果某条还挂着"待验证"或"待办"，说明对应的规范文档里也有
> 对应的 TODO（例如交易日复核 partial 率在 `cost-guardrails.md`）。

## 四、维护约定（避免文档越写越乱）

1. **单一事实来源**：同一个事实只写在一处，其他地方用链接。例如"部署命令怎么填"只在 `README` 写，
   `copilot-instructions.md` 只写"看 README 的哪一节"。
2. **不保留副本**：workflow / 配置模板不要再往 `docs/` 复制一份，直接指向 `.github/` 或根目录的权威文件。
3. **每份文档开头写清楚**：这份文档解决什么问题、什么时候读、最后更新时间（有实质改动时更新）。
4. **超过 300 行的文档**要带目录（`##` 层级），超过 800 行考虑拆分。
5. **历史记录不回流**：踩坑记录进 `lessons-learned.md`；不要把它复制进 README，也不要让 README 变成流水账。
6. 删掉的东西不要"留个注释说以前有"——git 历史里有。
