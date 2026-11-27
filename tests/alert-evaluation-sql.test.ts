import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS_DIR = join(process.cwd(), "supabase", "migrations");

function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

/** 最新一次 `evaluate_price_alerts` 定义（迁移按时间戳排序，后者覆盖前者）。 */
function latestEvaluateFunction(): string {
  const definitions = migrationFiles()
    .map((name) => readFileSync(join(MIGRATIONS_DIR, name), "utf8"))
    .filter((sql) => sql.includes("function public.evaluate_price_alerts"));
  assert.ok(definitions.length > 0, "找不到 evaluate_price_alerts 的定义");
  return definitions[definitions.length - 1];
}

test("evaluate_price_alerts：渠道数组用 '{}'::text[] 初始化", () => {
  const sql = latestEvaluateFunction();

  // 零维 `array[]::text[]` 不是合法的一维数组初始值。
  assert.match(sql, /channels_value := '\{\}'::text\[\];/);
  assert.ok(
    !/channels_value := array\[\]::text\[\];/.test(sql),
    "channels_value 不能用零维 array[]::text[] 初始化",
  );
});

test("evaluate_price_alerts：追加渠道必须显式 ::text，避免运算符歧义", () => {
  const sql = latestEvaluateFunction();

  // 未定型的 'email' 会匹配到 anyarray || anyarray，
  // Postgres 把 'email' 当数组字面量解析 → 22P02 malformed array literal。
  assert.match(sql, /channels_value := channels_value \|\| 'email'::text;/);
  assert.match(sql, /channels_value := channels_value \|\| 'push'::text;/);
  assert.ok(
    !/channels_value := channels_value \|\| 'email';/.test(sql),
    "追加渠道元素必须带 ::text 显式类型",
  );
});

test("evaluate_price_alerts：免打扰期间跳过评估且不更新 last_checked", () => {
  const sql = latestEvaluateFunction();

  assert.match(sql, /public\.is_quiet_hours\(/);
  assert.match(sql, /quiet_deferred := quiet_deferred \+ 1;/);
  assert.match(sql, /quietDeferred/);

  // 静音判断必须在计数 / 触发之前，否则会先更新 last_checked_price 而丢失穿越。
  const quietIndex = sql.indexOf("public.is_quiet_hours(");
  const evalIndex = sql.indexOf("evaluated := evaluated + 1;");
  assert.ok(quietIndex > -1 && evalIndex > quietIndex);
});

test("evaluate_price_alerts：仍只允许 service_role 执行", () => {
  const sql = latestEvaluateFunction();
  assert.match(sql, /revoke all on function public\.evaluate_price_alerts\(jsonb\) from public, anon, authenticated;/);
  assert.match(sql, /grant execute on function public\.evaluate_price_alerts\(jsonb\) to service_role;/);
});
