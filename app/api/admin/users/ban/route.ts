import { NextResponse, type NextRequest } from "next/server";

import { requireManage } from "@/lib/admin-route";
import { banUser, unbanUser } from "@/lib/admin-users";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { isAuthEnabled } from "@/lib/auth/config";
import { isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** POST /api/admin/users/ban — ban an account (super admin only). */
export async function POST(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "跨站请求被拒绝", code: "invalid_origin" }, { status: 403 });
  }

  const guard = await requireManage(request);
  if (!guard.ok) return guard.response;
  const { identity, supabase, commit } = guard;

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const userId = typeof body.userId === "string" ? body.userId : "";
  if (!UUID_RE.test(userId)) {
    return NextResponse.json({ error: "用户不合法", code: "invalid_user" }, { status: 400 });
  }
  if (userId === identity.userId) {
    return commit(
      NextResponse.json({ error: "不能封禁自己", code: "self_forbidden" }, { status: 400 }),
    );
  }

  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : "";
  const banned = await banUser({ userId, reason, actorId: identity.userId });
  if (!banned) {
    return commit(
      NextResponse.json({ error: "封禁失败", code: "ban_failed" }, { status: 500 }),
    );
  }

  await recordAudit(supabase, {
    workspaceId: null,
    userId: identity.userId,
    action: AUDIT_ACTIONS.accountBanned,
    metadata: { userId, reason },
  });

  return commit(NextResponse.json({ ok: true }));
}

/** DELETE /api/admin/users/ban?userId=<uuid> — lift a ban. */
export async function DELETE(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "跨站请求被拒绝", code: "invalid_origin" }, { status: 403 });
  }

  const guard = await requireManage(request);
  if (!guard.ok) return guard.response;
  const { identity, supabase, commit } = guard;

  const userId = request.nextUrl.searchParams.get("userId") ?? "";
  if (!UUID_RE.test(userId)) {
    return commit(
      NextResponse.json({ error: "用户不合法", code: "invalid_user" }, { status: 400 }),
    );
  }

  const unbanned = await unbanUser(userId);
  if (!unbanned) {
    return commit(
      NextResponse.json({ error: "解封失败", code: "unban_failed" }, { status: 500 }),
    );
  }

  await recordAudit(supabase, {
    workspaceId: null,
    userId: identity.userId,
    action: AUDIT_ACTIONS.accountUnbanned,
    metadata: { userId },
  });

  return commit(NextResponse.json({ ok: true }));
}
