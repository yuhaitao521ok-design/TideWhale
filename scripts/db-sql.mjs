#!/usr/bin/env node
/**
 * Run SQL against `SUPABASE_DB_URL` (session pooler from `.env.local`).
 *
 * Not every machine has `psql` or the Supabase CLI, and the repo already keeps
 * the pooler URL locally, so this keeps migrations to one command:
 *
 *   node scripts/db-sql.mjs supabase/migrations/20261128120000_xxx.sql
 *   node scripts/db-sql.mjs --query "select now()"
 *
 * A file is wrapped in a transaction: either the whole migration lands or
 * nothing does. Statements are executed as one batch, so avoid `begin`/`commit`
 * inside the .sql file.
 */

import { existsSync, readFileSync } from "node:fs";

import pg from "pg";

function envValue(key) {
  if (process.env[key]) return process.env[key];
  if (!existsSync(".env.local")) return "";
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (match && match[1] === key) {
      return match[2].trim().replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

const connectionString = envValue("SUPABASE_DB_URL");
if (!connectionString) {
  console.error("SUPABASE_DB_URL 未配置（检查 .env.local）");
  process.exit(1);
}

const [target, ...rest] = process.argv.slice(2);
if (!target) {
  console.error('用法: node scripts/db-sql.mjs <file.sql> | --query "select 1"');
  process.exit(1);
}

// `pg` 8.11+ treats `sslmode=require` as verify-full, which fails on the
// pooler's chain; strip it and verify nothing instead (Supabase terminates TLS).
const url = new URL(connectionString);
url.searchParams.delete("sslmode");
url.searchParams.delete("ssl");

const client = new pg.Client({
  connectionString: url.toString(),
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  if (target === "--query") {
    const sql = rest.join(" ");
    if (!sql) throw new Error("--query 需要一个 SQL 字符串");
    const result = await client.query(sql);
    console.log(JSON.stringify(result.rows, null, 2));
  } else {
    const sql = readFileSync(target, "utf8");
    await client.query("begin");
    try {
      const result = await client.query(sql);
      await client.query("commit");
      // Multi-statement files return an array of results; print every row set.
      const sets = Array.isArray(result) ? result : [result];
      for (const set of sets) {
        if (Array.isArray(set.rows) && set.rows.length > 0) {
          console.log(JSON.stringify(set.rows, null, 2));
        }
      }
      console.log(`[db-sql] applied ${target}`);
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
} finally {
  await client.end();
}
