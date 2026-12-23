import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function sql(): string {
  return readFileSync("supabase/migrations/20261223181000_function_hardening.sql", "utf8");
}

test("function hardening：固定 set_updated_at 的 search_path", () => {
  assert.match(sql(), /alter function public\.set_updated_at\(\) set search_path = public;/i);
});

test("function hardening：收回 PUBLIC/anon 的 EXECUTE，保留 authenticated", () => {
  const source = sql();
  for (const fn of [
    "is_ws_member(uuid)",
    "is_ws_admin(uuid)",
    "can_edit_ws(uuid)",
    "is_ws_owner(uuid)",
    "shares_workspace_with(uuid)",
  ]) {
    assert.match(source, new RegExp(`revoke all on function public\\.${fn.replace(/[()]/g, "\\$&")} from public, anon;`, "i"));
    assert.match(
      source,
      new RegExp(`grant execute on function public\\.${fn.replace(/[()]/g, "\\$&")} to authenticated, service_role;`, "i"),
    );
  }
  assert.match(source, /rls_auto_enable/);
  assert.match(source, /revoke all on function public\.rls_auto_enable\(\) from public, anon, authenticated/i);
  assert.match(source, /notify pgrst, 'reload schema'/i);
});
