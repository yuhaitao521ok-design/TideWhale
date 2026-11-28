import { NextResponse, type NextRequest } from "next/server";

import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import {
  findProfileIdByEmail,
  platformRoleOf,
  removePlatformRole,
  resolvePlatformIdentity,
  upsertPlatformRole,
  type PlatformIdentity,
} from "@/lib/platform-auth";
import { isAssignableRole } from "@/lib/platform-roles";
import { normalizeInviteEmail } from "@/lib/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Guarded =
  | {
      ok: true;
      identity: PlatformIdentity;
      supabase: ReturnType<typeof createRouteSupabase>["supabase"];
      commit: ReturnType<typeof createRouteSupabase>["commit"];
    }
  | { ok: false; response: NextResponse };

/** Session + super-admin check (admins are read-only by design). */
async function requireSuperAdmin(request: NextRequest): Promise<Guarded> {
  const { supabase, commit } = createRouteSupabase(request);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return {
      ok: false,
      response: commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      ),
    };
  }

  const identity = await resolvePlatformIdentity({
    id: data.user.id,
    email: data.user.email,
  });
  if (!identity.canManage) {
    return {
      ok: false,
      response: commit(
        NextResponse.json(
          { error: "只有超级管理员可以修改权限", code: "forbidden" },
          { status: 403 },
        ),
      ),
    };
  }

  return { ok: true, identity, supabase, commit };
}

/**
 * POST /api/admin/roles — grant `admin` / `vip1-3` to an existing account.
 *
 * Guards: caller must be super_admin, target must exist, target cannot be the
 * caller, and an existing super_admin row can never be overwritten here.
 */
export async function POST(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "跨站请求被拒绝", code: "invalid_origin" }, { status: 403 });
  }

  // Authenticate first: unauthenticated callers should never reach input parsing.
  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return guard.response;
  const { identity, supabase, commit } = guard;

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const email = normalizeInviteEmail(body.email);
  if (!email) {
    return NextResponse.json({ error: "邮箱不合法", code: "invalid_email" }, { status: 400 });
  }
  if (!isAssignableRole(body.role)) {
    return NextResponse.json({ error: "角色不合法", code: "invalid_role" }, { status: 400 });
  }
  const role = body.role;

  const profile = await findProfileIdByEmail(email);
  if (!profile) {
    return commit(
      NextResponse.json(
        { error: "该邮箱还没有注册账号", code: "profile_not_found" },
        { status: 404 },
      ),
    );
  }
  if (profile.id === identity.userId) {
    return commit(
      NextResponse.json({ error: "不能修改自己的权限", code: "self_forbidden" }, { status: 400 }),
    );
  }

  const previous = await platformRoleOf(profile.id);
  if (previous === "super_admin") {
    return commit(
      NextResponse.json(
        { error: "不能修改超级管理员", code: "super_admin_protected" },
        { status: 403 },
      ),
    );
  }

  const saved = await upsertPlatformRole({
    userId: profile.id,
    role,
    grantedBy: identity.userId,
  });
  if (!saved) {
    return commit(
      NextResponse.json({ error: "权限保存失败", code: "role_write_failed" }, { status: 500 }),
    );
  }

  await recordAudit(supabase, {
    workspaceId: null,
    userId: identity.userId,
    action: AUDIT_ACTIONS.platformRoleChanged,
    metadata: { email: profile.email, role, previous: previous ?? "none" },
  });
  return commit(NextResponse.json({ ok: true, role, email: profile.email }));
}

/** DELETE /api/admin/roles?userId=<uuid> — revoke a platform role. */
export async function DELETE(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "跨站请求被拒绝", code: "invalid_origin" }, { status: 403 });
  }

  const guard = await requireSuperAdmin(request);
  if (!guard.ok) return guard.response;
  const { identity, supabase, commit } = guard;

  const userId = request.nextUrl.searchParams.get("userId") ?? "";
  if (!userId) {
    return commit(
      NextResponse.json({ error: "缺少 userId", code: "invalid_input" }, { status: 400 }),
    );
  }
  if (userId === identity.userId) {
    return commit(
      NextResponse.json({ error: "不能撤销自己的权限", code: "self_forbidden" }, { status: 400 }),
    );
  }

  const previous = await platformRoleOf(userId);
  if (previous === "super_admin") {
    return commit(
      NextResponse.json(
        { error: "不能撤销超级管理员", code: "super_admin_protected" },
        { status: 403 },
      ),
    );
  }

  const removed = await removePlatformRole(userId);
  if (!removed) {
    return commit(
      NextResponse.json({ error: "权限撤销失败", code: "role_write_failed" }, { status: 500 }),
    );
  }

  await recordAudit(supabase, {
    workspaceId: null,
    userId: identity.userId,
    action: AUDIT_ACTIONS.platformRoleChanged,
    metadata: { removed: userId, previous: previous ?? "none" },
  });

  return commit(NextResponse.json({ ok: true }));
}
