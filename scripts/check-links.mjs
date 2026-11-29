#!/usr/bin/env node
/**
 * 检查仓库内 markdown 的相对链接是否指向真实存在的文件。
 *
 * 只校验「相对路径」链接：`http(s)://`、`mailto:`、纯锚点 `#xxx` 一律跳过；
 * 代码块（``` 围起来的部分）里的内容也会跳过，避免把示例路径当成真链接。
 *
 * 用法：npm run check:links
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".open-next",
  ".wrangler",
  ".test-dist",
  ".workbuddy",
  ".cline",
  "backup",
]);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(join(dir, entry.name), out);
      continue;
    }
    if (entry.name.endsWith(".md")) out.push(join(dir, entry.name));
  }
  return out;
}

/** 去掉围栏代码块，避免示例里的路径被当成链接。 */
function stripCodeFences(text) {
  const lines = text.split(/\r?\n/);
  const kept = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) kept.push(line);
  }
  return kept.join("\n");
}

const problems = [];
const files = walk(ROOT);

for (const file of files) {
  const text = stripCodeFences(readFileSync(file, "utf8"));
  const linkRe = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const match of text.matchAll(linkRe)) {
    const raw = match[1];
    if (!raw || /^(https?:|mailto:|tel:|#)/i.test(raw)) continue;

    const target = raw.split("#")[0];
    if (!target) continue;

    const absolute = target.startsWith("/")
      ? join(ROOT, target)
      : resolve(dirname(file), target);

    let ok = false;
    try {
      ok = existsSync(absolute) && (statSync(absolute).isFile() || statSync(absolute).isDirectory());
    } catch {
      ok = false;
    }
    if (!ok) {
      problems.push(`${relative(ROOT, file).replace(/\\/g, "/")} → ${raw}`);
    }
  }
}

if (problems.length === 0) {
  console.log(`链接检查：${files.length} 个 md 文件，相对链接全部有效`);
  process.exit(0);
}

console.error(`链接检查失败：${problems.length} 处指向不存在的文件`);
for (const problem of problems) console.error(`  - ${problem}`);
process.exit(1);
