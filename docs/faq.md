# 常见问题（FAQ）

> 从 [README.md](../README.md) 迁出（2026-11-29）；文档索引见 [docs/README.md](README.md)。

# 常见问题（FAQ）

> 部署与使用中最常遇到的问题；实现约定见 [开发指南](../README.md#开发指南)。

## 🔴 Build 一开始就失败：`The build token selected for this build has been deleted or rolled`

**现象**：构建日志只有三行，连 `npm ci` 都没开始：

```text
Initializing build environment...
Success: Finished initializing build environment
Failed: The build token selected for this build has been deleted or rolled and cannot be used for this build. Please update your build token in the Worker Builds settings and retry the build.
```

Worker → Settings → Build → **API token** 下拉里仍然显示着 `data-insider build token`，看起来「明明有一个」，但重新选中、点保存、再 Retry 都继续报同一句。

**原因**：Workers Builds 部署时用的不是你的 `CLOUDFLARE_API_TOKEN`，也不是 R2 的 Access Key，而是首次连接 Git 仓库时自动创建的 **build token**。它被删除或 Roll 之后，构建设置里只剩一个悬空的 UUID，前端会继续把缓存的名字显示在下拉里，但后端已经拿不到可用密钥 —— 所以「有一个、但不生效」。

三个最容易混的凭据：

| 凭据 | 用途 | 在哪管理 | 删除 / Roll 的后果 |
| --- | --- | --- | --- |
| **build token**（`data-insider build token` / `Workers Builds - <日期>`） | Workers Builds 的 Deploy 步骤代替你执行 `wrangler deploy` | Worker → Settings → Build → **API token** | 所有构建在初始化后立刻失败（就是本节这个问题） |
| **User API token**（例：`Cloudflare Agent Token …`） | 你或工具调用 Cloudflare REST API（含 Builds API） | My Profile → **API tokens** | 对应脚本 / 工具认证失败；和构建无关 |
| **R2 token**（`tidewhale-backup`，含 Access Key ID / Secret） | GitHub Actions 备份用 S3 兼容接口上传到 R2 | R2 → **Manage R2 API Tokens** | Supabase 备份 workflow 立刻失败；和构建无关 |

**解决**（约 30 秒，只需要重试最新那一次构建）：

1. Worker → **Settings → Build → API token**：先刷新页面（清掉下拉里缓存的名字），再点开下拉 → **Create new token**（或右侧 ✏️ 图标），命名如 `data-insider build token v2`，选中。
2. 核对同页：Build command `npm run build:cf`、Deploy command `npx wrangler deploy --keep-vars`、Preview command `npx wrangler preview`。
3. 点页面下方的 **Save**（保存后的设置在下一次构建生效；Retry 时读取的是点 Retry 那一刻的配置）。
4. 回到 Deployments，对**最新**那次失败点 **Retry** —— 不需要逐条重试历史失败构建，最新这次包含全部提交。

成功时日志尾部：`OpenNext build complete` → `Worker saved in .open-next/worker.js` → `Building list of assets...` → `Deployed data-insider`。

**不要做**：

- 不要拿 R2 的 Access Key / Secret 当 build token：R2 token 没有 `Workers Scripts: Edit`，会变成 `Authentication error [code: 10000]`。
- 不要用 My Profile 的 `+ Create token` 手拼 build token：那是通用 token，权限要自己配，很容易漏 `Workers Scripts: Edit`。在 Worker 的 Build 设置里创建会自动套用正确权限。
- 不要把 `CLOUDFLARE_API_TOKEN` 写进 Build variables：它会盖掉 Workers Builds 自己的认证链路。

**兜底**（下拉里没有新建入口时，任选其一）：

- **断开重连**：Settings → Build → **Disconnect** → 再 **Connect** GitHub，重填上面三条命令（会重建 build token，但构建设置需要重填）。
- **走 Builds API**（需要 user-scoped token：`Workers Builds Configuration: Edit` + `Workers Scripts: Read`，账号级 token 会报 Invalid token）：

```bash
# 1) 新建 build token
curl -s "https://api.cloudflare.com/client/v4/accounts/{account_id}/builds/tokens" \
  --header "Authorization: Bearer $CF_API_TOKEN" \
  --request POST --header "Content-Type: application/json" \
  --data '{"build_token_name":"data-insider build token v2"}'

# 2) 绑到生产构建与 PR 预览（script_tag 来自 GET /accounts/{account_id}/workers/scripts 里 id=data-insider 的 tag）
curl -s "https://api.cloudflare.com/client/v4/accounts/{account_id}/builds/workers/{script_tag}" \
  --header "Authorization: Bearer $CF_API_TOKEN" --request PATCH \
  --header "Content-Type: application/json" \
  --data '{"production_settings":{"build_token_uuid":"<新 token uuid>"},"previews_base_config":{"build_token_uuid":"<新 token uuid>"}}'
```

## 🔴 Cloudflare 部署报 `Could not find compiled Open Next config, did you run the build command?`

**现象**：Workers Builds 日志里 Build 步骤是 `Success`，但 Deploy 阶段（`npx wrangler deploy`）出现 `OpenNext project detected` 后立刻失败。

**原因**：`wrangler deploy` 检测到 OpenNext 项目会自动转调 `opennextjs-cloudflare deploy`，这条命令**只上传、不构建**，必须依赖 `.open-next/worker.js`、`.open-next/.build/open-next.config.edge.mjs` 这些产物。如果 Build command 设成了 `npm run build`（只跑 `next build`，只产 `.next`），产物不存在，就会报这个错。

**解决**（Workers & Pages → `data-insider` → Settings → Build）：

| 字段 | 必须填 |
| --- | --- |
| Build command | `npm run build:cf` |
| Deploy command | `npx wrangler deploy --keep-vars` |
| Preview command | `npx wrangler preview`（不想让 PR 部署预览就留空） |

保存后点 **Retry deployment**。成功的日志会长这样：`OpenNext build complete` → `Worker saved in .open-next/worker.js` → `Building list of assets...`。

> 不想依赖 Build / Deploy 两步共享产物，也可以把 Deploy command 设成 `npm run deploy:cf`（内部自带一次 `opennextjs-cloudflare build`，代价是多构建约 1 分钟）。
>
> 本地自查：`mv .open-next/.build /tmp/x && npx wrangler deploy` 能 100% 复现；把目录挪回来就恢复（会继续走到提示需要 `CLOUDFLARE_API_TOKEN` 的那一步）。

## 🟥 PR / 非生产分支的 preview build 每次都在 deploy 阶段失败（`module with name '_headers' ...` / `[code: 10021]`）

**现象**：`main` 的生产构建是绿的，但每个 PR（非生产分支）的 `Workers Builds: data-insider` 预览构建都在 Build 成功后几秒内变成 failure，PR 上还会看到一个一直停在 `in_progress` 的同名 check（Cloudflare 的重复 check，不影响结论）—— 也就是「preview build 永远跑不完 / 每次都失败」。

**原因**：Workers Builds 的预览构建走 `npx wrangler preview`（Worker Previews，open beta）。这条命令会把静态资源目录里的 `_headers` / `_redirects` 当成 **Worker 模块**上传，Previews API 直接拒绝：

```text
✘ A request to the Cloudflare API (.../previews/<preview-name>/deployments) failed.
  module with name '_headers' must have content type 'text/plain' [code: 10021]
```

生产部署走的是 `wrangler deploy`，这两个文件会放进 assets 配置，所以 `main` 从来不受影响 —— 这就是「只有 preview build 永远失败」的原因。本项目 `public/_headers`（`/_next/static/*`、`/fonts/*` 长缓存）正好会触发它；上游 issue：[workers-sdk#15791](https://github.com/cloudflare/workers-sdk/issues/15791)（修复 PR #16086 未合并，wrangler 4.152 / 4.162 都还是老行为）。

**仓库已做的处理**：`npm run build:cf` 末尾会执行 `scripts/cf-preview-assets.mjs`。当它在 Workers Builds 里检测到 `WORKERS_CI_BRANCH` 不是生产分支（默认 `main`，可用 `PRODUCTION_BRANCH` 覆盖）时，从 `.open-next/assets` 移除 `_headers` / `_redirects`，预览请求里只剩 `worker.js`；生产分支与本地构建完全照旧，`public/_headers` 的长缓存头在生产仍然生效。

**如果仍然失败**（顺序执行，都不需要改代码）：

1. 把 Workers Builds 的 **Preview command** 改成 `npx wrangler versions upload`：稳定命令，同样走 assets 配置，产出 Version URL（`<version>-data-insider.<subdomain>.workers.dev`）而不是 Preview URL。
2. 在控制台完成 Worker Previews 的一次性开启：Workers & Pages → `data-insider` → Settings → Builds → 「Set up Worker Previews」，确认 Preview command 是 `npx wrangler preview`（老 Worker 没做过这一步时预览部署会被拒）。
3. 不想要 PR 预览部署：清空 Preview command，PR 只构建、不部署，生产不受影响。

## Cloudflare 在 PR / 非生产分支报 `Your Wrangler configuration is missing a previews block`

Worker 开了 Observability + Preview URL 时，非生产分支走 Preview 部署（`npx wrangler preview`），要求 `wrangler.jsonc` 显式声明 `previews.observability`。仓库已内置该块；如果仍失败，可在 Workers Builds 里**清空 Preview command**（PR 只构建、不部署预览，生产不受影响），或把 Preview command 改成 `npx wrangler versions upload`。

## `npm run build` 和 `npm run build:cf` 有什么区别？

- `npm run build`：只跑 `next build`，产出 `.next`，**只适合本机 `npm start` / Vercel**
- `npm run build:cf`：先 `next build`，再用 OpenNext 转成 Worker 结构（`.open-next/worker.js` + 静态资源），最后跑 `scripts/cf-preview-assets.mjs` 清理预览构建不需要的路由文件，**部署 Cloudflare 必须用这个**

## 行情 / 指数空白或总是显示 Nasdaq 来源？

Yahoo 可能限流或临时不可用，项目会自动降级到 Nasdaq（见「数据源与降级策略」）。部署到云上后先用 `/api/quotes?symbols=AAPL` 验证；两个源都被封时，建议在 `lib/market.ts` 再接一个带 Key 的数据源（Finnhub / Twelve Data / Polygon）作为第三层兜底。

## 改了界面文案，繁体 / 英文没生效？

所有界面文案都要走 `t("中文原文")` 并补到 `lib/i18n.ts` 的 `ZH_HANT` / `EN` 词典，漏词条会静默回退中文。提交前跑 `npm run check:i18n`（要求 0 缺失、覆盖率 100%）。完整约定见 [多语言](../README.md#多语言简体--繁體--english) 与 [代码约定](../README.md#代码约定)。
