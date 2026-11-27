#!/usr/bin/env node
/**
 * Build + deploy the staging Worker **without** baking `.env.local` into it.
 *
 * OpenNext reads `.env.local` at build time and writes the values into
 * `.open-next/cloudflare/next-env.mjs`, which is then uploaded with the Worker.
 * Deploying a locally built bundle to staging (or production) would therefore
 * ship production Supabase credentials.
 *
 * This script temporarily moves `.env.local` out of the repo, wipes `.next` /
 * `.open-next` (Next's incremental cache can keep old inlined modules), builds,
 * deploys `wrangler.staging.jsonc`, and always restores the env file.
 *
 * Usage: npm run deploy:staging
 */

import { copyFileSync, existsSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const ENV_FILE = ".env.local";
const CONFIG = "wrangler.staging.jsonc";

/**
 * `rename` fails across drives on Windows (EXDEV: D: repo → C: temp), so fall
 * back to copy + unlink. Either way the original path ends up empty.
 */
function moveFile(from, to) {
  try {
    renameSync(from, to);
  } catch (error) {
    if (error?.code !== "EXDEV") throw error;
    copyFileSync(from, to);
    rmSync(from, { force: true });
  }
}

if (!existsSync(CONFIG)) {
  console.error(`缺少 ${CONFIG}`);
  process.exit(1);
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", shell: true });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} 失败（exit ${result.status}）`);
  }
}

const backup = join(tmpdir(), `tidewhale-env-${Date.now()}.bak`);
const hadEnv = existsSync(ENV_FILE);

if (hadEnv) {
  console.log(`[staging] 临时移走 ${ENV_FILE}（避免内联进产物）`);
  moveFile(ENV_FILE, backup);
}

try {
  rmSync(".next", { recursive: true, force: true });
  rmSync(".open-next", { recursive: true, force: true });

  run("npm", ["run", "build:cf"]);
  run("npx", ["wrangler", "deploy", "--config", CONFIG]);
} catch (error) {
  console.error(`[staging] ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  if (hadEnv && existsSync(backup)) {
    moveFile(backup, ENV_FILE);
    console.log(`[staging] 已恢复 ${ENV_FILE}`);
  }
}
