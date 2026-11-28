import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_SUPER_ADMIN_EMAILS,
  canAccessConsole,
  canManagePlatform,
  isAssignableRole,
  isPlatformRole,
  isSuperAdminEmail,
  isVipRole,
  parseSuperAdminEmails,
  roleLabelKey,
} from "@/lib/platform-roles";

test("控制台权限：超管/管理员可进，VIP 与普通用户不可", () => {
  assert.equal(canAccessConsole("super_admin"), true);
  assert.equal(canAccessConsole("admin"), true);
  assert.equal(canAccessConsole("vip1"), false);
  assert.equal(canAccessConsole("vip3"), false);
  assert.equal(canAccessConsole("user"), false);
  assert.equal(canAccessConsole(null), false);
});

test("只有超管能改权限；VIP 与管理员都不能", () => {
  assert.equal(canManagePlatform("super_admin"), true);
  assert.equal(canManagePlatform("admin"), false);
  assert.equal(canManagePlatform("vip2"), false);
  assert.equal(canManagePlatform("user"), false);
});

test("可分配角色：admin 与 vip1-3，不能把别人设成超管", () => {
  assert.equal(isAssignableRole("admin"), true);
  assert.equal(isAssignableRole("vip1"), true);
  assert.equal(isAssignableRole("vip3"), true);
  assert.equal(isAssignableRole("super_admin"), false);
  assert.equal(isAssignableRole("owner"), false);
});

test("角色识别与标签", () => {
  assert.equal(isPlatformRole("admin"), true);
  assert.equal(isPlatformRole("guest"), false);
  assert.equal(isVipRole("vip2"), true);
  assert.equal(isVipRole("admin"), false);
  assert.equal(roleLabelKey("super_admin"), "超级管理员");
  assert.equal(roleLabelKey("user"), "普通用户");
});

test("超管邮箱：默认值、逗号分隔、大小写不敏感", () => {
  assert.deepEqual(parseSuperAdminEmails(undefined), [...DEFAULT_SUPER_ADMIN_EMAILS]);
  assert.deepEqual(parseSuperAdminEmails(" A@X.com , b@y.com "), ["a@x.com", "b@y.com"]);
  assert.equal(isSuperAdminEmail("Yuhaitao521OK@gmail.com", [...DEFAULT_SUPER_ADMIN_EMAILS]), true);
  assert.equal(isSuperAdminEmail("nope@example.com", [...DEFAULT_SUPER_ADMIN_EMAILS]), false);
});
