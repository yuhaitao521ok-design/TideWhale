import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_INVITE_DAYS,
  MAX_INVITE_DAYS,
  canManageWorkspace,
  inviteStatus,
  isInvitableRole,
  isUuid,
  isWorkspaceRole,
  maskEmail,
  mapAcceptError,
  mapMemberError,
  normalizeInviteDays,
  normalizeInviteEmail,
} from "@/lib/team";
import { generateToken, hashToken } from "@/lib/token";

test("角色判定：只有 owner/admin 能管理团队", () => {
  assert.equal(canManageWorkspace("owner"), true);
  assert.equal(canManageWorkspace("admin"), true);
  assert.equal(canManageWorkspace("member"), false);
  assert.equal(canManageWorkspace("viewer"), false);
  assert.equal(canManageWorkspace(null), false);

  assert.equal(isWorkspaceRole("viewer"), true);
  assert.equal(isWorkspaceRole("guest"), false);
  assert.equal(isInvitableRole("member"), true);
  // owner 不能通过邀请批量授予
  assert.equal(isInvitableRole("owner"), false);

  assert.equal(isUuid("c3b855bd-1f4c-4b4f-9f6e-0b3f5f2f7a11"), true);
  assert.equal(isUuid("not-a-uuid"), false);
  assert.equal(isUuid(42), false);
});

test("邀请有效期：默认 7 天，夹在 1..30", () => {
  assert.equal(normalizeInviteDays(undefined), DEFAULT_INVITE_DAYS);
  assert.equal(normalizeInviteDays("abc"), DEFAULT_INVITE_DAYS);
  assert.equal(normalizeInviteDays(0), 1);
  assert.equal(normalizeInviteDays(365), MAX_INVITE_DAYS);
  assert.equal(normalizeInviteDays(14), 14);
});

test("邀请邮箱：去空格转小写，非法值返回 null", () => {
  assert.equal(normalizeInviteEmail("  Alice@Example.COM "), "alice@example.com");
  assert.equal(normalizeInviteEmail("not-an-email"), null);
  assert.equal(normalizeInviteEmail("a@b"), null);
  assert.equal(normalizeInviteEmail(""), null);
  assert.equal(normalizeInviteEmail(42), null);
});

test("邮箱脱敏：保留首字母与域名", () => {
  assert.equal(maskEmail("alice@example.com"), "a****@example.com");
  assert.equal(maskEmail("a@b.com"), "a***@b.com");
  assert.equal(maskEmail("invalid"), "");
});

test("邀请状态：接受优先，过期次之", () => {
  const now = new Date("2026-11-27T12:00:00Z");
  assert.equal(inviteStatus({ acceptedAt: null, expiresAt: null }, now), "pending");
  assert.equal(
    inviteStatus({ acceptedAt: null, expiresAt: "2026-11-28T00:00:00Z" }, now),
    "pending",
  );
  assert.equal(
    inviteStatus({ acceptedAt: null, expiresAt: "2026-11-26T00:00:00Z" }, now),
    "expired",
  );
  assert.equal(
    inviteStatus({ acceptedAt: "2026-11-20T00:00:00Z", expiresAt: "2026-11-26T00:00:00Z" }, now),
    "accepted",
  );
});

test("触发器错误映射：权限类错误不返回 500", () => {
  assert.equal(mapMemberError("only the owner can grant owner").status, 403);
  assert.equal(mapMemberError("transfer workspace ownership before leaving").status, 409);
  assert.equal(mapMemberError("workspace must keep at least one owner").status, 409);
  assert.equal(mapMemberError("some other failure").status, 400);
  assert.equal(mapMemberError("").code, "member_update_failed");
});

test("接受邀请错误映射：过期 410、邮箱不符 403、无效 404", () => {
  assert.equal(mapAcceptError("invite expired").status, 410);
  assert.equal(mapAcceptError("invite email does not match the signed-in account").status, 403);
  assert.equal(mapAcceptError("invalid invite token").status, 404);
  assert.equal(mapAcceptError("boom").status, 400);
});

test("token：随机、URL 安全，哈希稳定", async () => {
  const a = generateToken();
  const b = generateToken();
  assert.equal(a.length, 43);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(a, b);

  const hash = await hashToken(a);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(await hashToken(a), hash);
  assert.notEqual(await hashToken(b), hash);

  assert.throws(() => generateToken(8));
});
