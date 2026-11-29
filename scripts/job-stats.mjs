#!/usr/bin/env node
/**
 * 一条命令看清定时任务（cron）的健康状况。
 *
 *   node scripts/job-stats.mjs                 # 最近 24 小时，price_alerts
 *   node scripts/job-stats.mjs --hours 8       # 最近 8 小时（复核交易时段用）
 *   node scripts/job-stats.mjs --job health_alert
 *
 * 背景：`cost-guardrails.md` 里「待验证」的 partial 率复核，原先是手写 SQL；
 * 这个脚本把它固化下来，输出带百分比与失败原因 Top3，省得每次临时拼查询。
 *
 * 连接串取自 `.env.local` 的 `SUPABASE_DB_URL`（与 scripts/db-sql.mjs 一致）。
 */

import { existsSync, readFileSync } from "node:fs";

import pg from "pg";

function envValue(key) {
  if (process.env[key]) return process.env[key];
  if (!existsSync(".env.local")) return "";
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (match && match[1] === key) return match[2].trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

function argValue(flag, fallback) {
  const index = process.argv.indexOf(flag);
  if (index < 0 || index + 1 >= process.argv.length) return fallback;
  return process.argv[index + 1];
}

const hours = Math.max(1, Math.min(720, Number(argValue("--hours", "24")) || 24));
const job = argValue("--job", "price_alerts");

const connectionString = envValue("SUPABASE_DB_URL");
if (!connectionString) {
  console.error("SUPABASE_DB_URL 未配置（检查 .env.local）");
  process.exit(1);
}

const url = new URL(connectionString);
url.searchParams.delete("sslmode");
url.searchParams.delete("ssl");

const client = new pg.Client({ connectionString: url.toString(), ssl: { rejectUnauthorized: false } });
await client.connect();

try {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

  const { rows } = await client.query(
    `select status,
            count(*)::int as runs,
            round(avg(extract(epoch from (finished_at - started_at)))::numeric, 2) as avg_sec
       from public.job_runs
      where job = $1 and started_at >= $2
      group by status
      order by runs desc`,
    [job, since],
  );

  const total = rows.reduce((sum, row) => sum + row.runs, 0);
  console.log(`\n${job} · 最近 ${hours} 小时 · 共 ${total} 轮\n`);
  console.log("状态      轮次     占比      平均耗时");
  console.log("--------  -------  --------  ---------");
  for (const row of rows) {
    const share = total === 0 ? 0 : (row.runs / total) * 100;
    const status = String(row.status ?? "running");
    console.log(
      `${status.padEnd(8)}  ${String(row.runs).padStart(6)}  ${`${share.toFixed(1)}%`.padStart(7)}  ${String(row.avg_sec ?? "-").padStart(8)}s`,
    );
  }

  const partial = rows.find((row) => row.status === "partial")?.runs ?? 0;
  const error = rows.find((row) => row.status === "error")?.runs ?? 0;
  const skipped = rows.find((row) => row.status === "skipped")?.runs ?? 0;
  const evaluated = total - skipped;

  if (evaluated > 0) {
    const failureRate = ((partial + error) / evaluated) * 100;
    console.log(
      `\n实际评估 ${evaluated} 轮，失败 ${partial + error} 轮 → 失败率 ${failureRate.toFixed(1)}%`,
    );
    console.log(
      failureRate <= 5
        ? "✅ 达标（门控前基线是 35.6%）"
        : "⚠️ 偏高：说明上游在限流，考虑把 `lib/market.ts` 的报价缓存新鲜期提到 60s，或接第三数据源",
    );
  } else {
    console.log(`\n本轮没有任何"实际评估"（全部是 skipped —— 通常代表休市 / 周末）。`);
  }

  const { rows: failures } = await client.query(
    `select left(detail->'failures'->>0, 120) as reason, count(*)::int as runs
       from public.job_runs
      where job = $1 and started_at >= $2 and detail->'failures' is not null
      group by 1
      order by runs desc
      limit 3`,
    [job, since],
  );
  if (failures.length > 0) {
    console.log("\n失败原因 Top3：");
    for (const row of failures) console.log(`  ${row.runs} 次 · ${row.reason}`);
  }

  const { rows: latest } = await client.query(
    `select to_char(started_at at time zone 'UTC', 'MM-DD HH24:MI:SS') as started, status
       from public.job_runs where job = $1 order by started_at desc limit 1`,
    [job],
  );
  if (latest[0]) console.log(`\n最近一轮：${latest[0].started} UTC · ${latest[0].status ?? "running"}`);
} finally {
  await client.end();
}
