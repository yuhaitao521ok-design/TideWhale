#!/usr/bin/env node
/**
 * Workers Builds 的统一部署入口（生产与预览分支共用）。
 *
 * 背景（2026-11-29 实测）：
 *   预览分支的构建会执行 Cloudflare 的默认预览命令 `npx wrangler versions upload`，
 *   它要往「预览 Worker」（`<worker>-<branch>`）上传，而 `wrangler.jsonc` 里的 name
 *   固定是 `data-insider`，于是部署阶段必然失败：
 *
 *     X [ERROR] The name in your wrangler.jsonc file (data-insider) must match the
 *               name of your Worker.
 *
 *   构建本身是成功的（Build 约 1 分钟），只是最后 5 秒 deploying 失败，PR 上因此
 *   显示红叉，容易让人误以为代码有问题。
 *
 * 处理：
 *   - 生产分支（默认 main，可用 PRODUCTION_BRANCH 覆盖）→ `wrangler deploy --keep-vars`
 *     （保留 Dashboard 的机密；非机密变量已在 wrangler.jsonc 里）
 *   - 预览分支 → 默认**跳过**部署并退出 0：PR 预览由常驻 staging Worker 承担
 *     （`npm run deploy:staging`）。想要真的产出预览版本时设 `CF_PREVIEW_DEPLOY=1`，
 *     脚本会带 `--name <CF 指定的 Worker 名>` 上传一个 version（不切流量）。
 *
 * 用法：
 *   npm run deploy:ci                                  # 本地手动跑（会真的部署生产）
 *   CF_DEPLOY_DRY_RUN=1 npm run deploy:ci              # 只打印将执行的命令
 *
 * Workers Builds 注入的环境变量：WORKERS_CI=1、WORKERS_CI_BRANCH=<分支名>。
 */

import { spawnSync } from "node:child_process";

const PRODUCTION_BRANCH = process.env.PRODUCTION_BRANCH?.trim() || "main";
const branch = process.env.WORKERS_CI_BRANCH?.trim() || "";
const isWorkersBuild = Boolean(process.env.WORKERS_CI);
const isPreview = Boolean(branch) && branch !== PRODUCTION_BRANCH;
const dryRun = Boolean(process.env.CF_DEPLOY_DRY_RUN);

/** CF 在预览构建里可能注入的 Worker 名（不同时期字段名不同，按顺序探测）。 */
const previewWorkerName =
  process.env.CLOUDFLARE_WORKER_NAME?.trim() ||
  process.env.WORKERS_CI_WORKER_NAME?.trim() ||
  process.env.WORKER_NAME?.trim() ||
  "";

function run(args) {
  console.log(`[cf-deploy] $ npx ${args.join(" ")}`);
  if (dryRun) {
    console.log("[cf-deploy] CF_DEPLOY_DRY_RUN=1，跳过执行");
    return 0;
  }
  const result = spawnSync("npx", args, { stdio: "inherit", shell: true });
  return result.status ?? 1;
}

if (isPreview) {
  console.log(
    `[cf-deploy] 预览分支 ${branch}（生产分支 ${PRODUCTION_BRANCH}）：` +
      `Worker 名固定为 data-insider，默认不做预览部署 —— PR 预览请用 staging Worker。`,
  );

  if (process.env.CF_PREVIEW_DEPLOY !== "1") {
    console.log("[cf-deploy] 跳过部署并退出 0（设 CF_PREVIEW_DEPLOY=1 可产出预览版本）");
    process.exit(0);
  }

  const args = ["wrangler", "versions", "upload", "--tag", `preview-${branch}`.slice(0, 63)];
  if (previewWorkerName) args.push("--name", previewWorkerName);
  console.log(`[cf-deploy] 预览 Worker 名：${previewWorkerName || "(未探测到，沿用配置名)"}`);
  process.exit(run(args));
}

const where = branch ? `生产分支 ${branch}` : isWorkersBuild ? "Workers Builds" : "本地";
console.log(`[cf-deploy] ${where}：部署到生产（--keep-vars）`);
process.exit(run(["wrangler", "deploy", "--keep-vars"]));
