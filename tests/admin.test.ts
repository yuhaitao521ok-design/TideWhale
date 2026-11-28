import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_ADMIN_EMAILS, isAdminEmail, parseAdminEmails } from "@/lib/admin";

test("parseAdminEmails：去空格、转小写、过滤无效值，空值回落默认", () => {
  assert.deepEqual(parseAdminEmails(" A@X.com, b@y.com , junk"), ["a@x.com", "b@y.com"]);
  assert.deepEqual(parseAdminEmails(undefined), [...DEFAULT_ADMIN_EMAILS]);
  assert.deepEqual(parseAdminEmails("  ,  "), [...DEFAULT_ADMIN_EMAILS]);
});

test("isAdminEmail：大小写与空白不敏感，其他账号一律拒绝", () => {
  const allow = ["yuhaitao521ok@gmail.com"];
  assert.equal(isAdminEmail("yuhaitao521ok@gmail.com", allow), true);
  assert.equal(isAdminEmail("  Yuhaitao521OK@Gmail.com ", allow), true);
  assert.equal(isAdminEmail("someone@example.com", allow), false);
  assert.equal(isAdminEmail("", allow), false);
  assert.equal(isAdminEmail(null, allow), false);
  assert.equal(isAdminEmail("yuhaitao521ok@gmail.com", []), false);
});
