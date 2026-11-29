import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * `replace_my_alerts` 的加固回归测试（2026-11-29 事故）：
 * 同一浏览器换账号后，本地残留了另一个账号的提醒 id，上行时 `on conflict (id) do update`
 * 会去更新别人的行，RLS 报 `42501 new row violates row-level security policy (USING expression)`，
 * 界面只剩「提醒保存失败」，而且永远同步不成功。
 */
function latestSql(): string {
  return readFileSync("supabase/migrations/20261129120000_alerts_rpc_hardening.sql", "utf8");
}

test("replace_my_alerts：SECURITY DEFINER，避免 RLS UPDATE 分支顶掉整次同步", () => {
  const sql = latestSql();
  assert.match(sql, /create or replace function public\.replace_my_alerts\(p_alerts jsonb\)/i);
  assert.match(sql, /security definer/i);
  // definer 函数必须显式限定 search_path
  assert.match(sql, /set search_path = public/i);
});

test("replace_my_alerts：所有 DML 都以 auth.uid() 为边界", () => {
  const sql = latestSql();
  const uid = /uid uuid := auth\.uid\(\);/i;
  assert.match(sql, uid);
  assert.match(sql, /where a\.user_id = uid/i); // DELETE
  assert.match(sql, /where public\.price_alerts\.user_id = uid/i); // ON CONFLICT DO UPDATE
  assert.match(sql, /if uid is null then\s+raise exception 'not_authenticated';/i);
});

test("replace_my_alerts：属于别人的 id 会换成新 uuid，不覆盖他人数据", () => {
  const sql = latestSql();
  assert.match(sql, /x\.user_id <> uid/i);
  assert.match(sql, /gen_random_uuid\(\)/i);
});

test("replace_my_alerts：只允许 authenticated / service_role 调用", () => {
  const sql = latestSql();
  assert.match(sql, /revoke all on function public\.replace_my_alerts\(jsonb\) from public, anon;/i);
  assert.match(
    sql,
    /grant execute on function public\.replace_my_alerts\(jsonb\) to authenticated, service_role;/i,
  );
  assert.match(sql, /notify pgrst, 'reload schema'/i);
});
