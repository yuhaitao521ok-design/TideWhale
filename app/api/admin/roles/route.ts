import { NextResponse, type NextRequest } from "next/server";

import { changeUserRole, type RoleChangeError } from "@/lib/admin-users";
import { AUDIT_ACTIONS, recordAudit } from "@/lib/audit";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import {
  findProfileIdByEmail,
  resolvePlatformIdentity,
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

const ERROR_STATUS: Record<RoleChangeError, { status: number; error: string; code: string }> = {
  self_forbidden: { status: 400, error: "不能修改自己的权限", code: "self_forbidden" },
  super_admin_protected: {
    status: 403,
    error: "不能修改超级管理员",
    code: "super_admin_protected",
  },
  role_write_failed: { status: 500, error: "权限保存失败", code: "role_write_failed" },
  not_configured: { status: 503, error: "服务未配置", code: "not_configured" },
};

/**
 * POST /api/admin/roles — grant `admin` / `vip1-3` by email or userId.
 * Guards live in `changeUserRole`: no self-edits, no touching super admins.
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

  if (!isAssignableRole(body.role)) {
    return NextResponse.json({ error: "角色不合法", code: "invalid_role" }, { status: 400 });
  }
  const role = body.role;

  let targetId = typeof body.userId === "string" ? body.userId : "";
  let targetEmail = "";

  if (!targetId) {
    const email = normalizeInviteEmail(body.email);
    if (!email) {
      return NextResponse.json({ error: "邮箱不合法", code: "invalid_email" }, { status: 400 });
    }
    const profile = await findProfileIdByEmail(email);
    if (!profile) {
      return commit(
        NextResponse.json(
          { error: "该邮箱还没有注册账号", code: "profile_not_found" },
          { status: 404 },
        ),
      );
    }
    targetId = profile.id;
    targetEmail = profile.email;
  }

  const result = await changeUserRole({ actorId: identity.userId, targetId, role });
  if (!result.ok) {
    const mapped = ERROR_STATUS[result.error];
    return commit(
      NextResponse.json({ error: mapped.error, code: mapped.code }, { status: mapped.status }),
    );
  }

  await recordAudit(supabase, {
    workspaceId: null,
    userId: identity.userId,
    action: AUDIT_ACTIONS.platformRoleChanged,
    metadata: { userId: targetId, email: targetEmail, role },
  });

  return commit(NextResponse.json({ ok: true, role, userId: targetId }));
}

/** DELETE /api/admin/roles?userId=<uuid> — clear a platform role. */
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

  const result = await changeUserRole({ actorId: identity.userId, targetId: userId, role: null });
  if (!result.ok) {
    const mapped = ERROR_STATUS[result.error];
    return commit(
      NextResponse.json({ error: mapped.error, code: mapped.code }, { status: mapped.status }),
    );
  }

  await recordAudit(supabase, {
    workspaceId: null,
    userId: identity.userId,
    action: AUDIT_ACTIONS.platformRoleChanged,
    metadata: { userId, role: "none" },
  });

  return commit(NextResponse.json({ ok: true }));
}
