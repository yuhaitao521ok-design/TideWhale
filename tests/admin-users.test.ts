import { test } from "node:test";
import assert from "node:assert/strict";

import { buildUsersFilter, sanitizeUserQuery } from "@/lib/admin-users";

test("sanitizeUserQuery：去掉 PostgREST 分隔符并压缩空白", () => {
  assert.equal(sanitizeUserQuery("  Yu  Hai  "), "Yu Hai");
  assert.equal(sanitizeUserQuery("a,b(c)*d%e\"f\\g"), "a b c d e f g");
  assert.equal(sanitizeUserQuery("x".repeat(100)).length, 60);
  assert.equal(sanitizeUserQuery(undefined), "");
  assert.equal(sanitizeUserQuery(42), "");
});

test("buildUsersFilter：空查询不加条件，有查询时同时匹配邮箱与昵称", () => {
  assert.equal(buildUsersFilter(""), "");
  assert.equal(buildUsersFilter("   "), "");
  assert.equal(
    buildUsersFilter("Yu"),
    "&or=(email.ilike.*Yu*,display_name.ilike.*Yu*)",
  );
  // 中文按 URL 编码，结果仍然只落在一个 or 分支里
  assert.equal(
    buildUsersFilter("张三"),
    `&or=(email.ilike.${encodeURIComponent("*张三*")},display_name.ilike.${encodeURIComponent(
      "*张三*",
    )})`,
  );
});
