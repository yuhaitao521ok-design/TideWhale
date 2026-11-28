/**
 * Shared guards for `/api/admin/*` routes.
 *
 * `requireConsole`  : session + super_admin/admin  (read access)
 * `requireManage`   : session + super_admin       (write access)
 */

import { NextResponse, type NextRequest } from "next/server";

import { createRouteSupabase } from "@/lib/auth/route";
import { resolvePlatformIdentity, type PlatformIdentity } from "@/lib/platform-auth";

export type AdminGuard =
  | {
      ok: true;
      identity: PlatformIdentity;
      supabase: ReturnType<typeof createRouteSupabase>["supabase"];
      commit: ReturnType<typeof createRouteSupabase>["commit"];
    }
  | { ok: false; response: NextResponse };

async function guard(request: NextRequest, manage: boolean): Promise<AdminGuard> {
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

  const identity = await resolvePlatformIdentity({ id: data.user.id, email: data.user.email });
  const allowed = manage ? identity.canManage : identity.canViewConsole;
  if (!allowed) {
    return {
      ok: false,
      response: commit(
        NextResponse.json(
          manage
            ? { error: "只有超级管理员可以执行这个操作", code: "forbidden" }
            : { error: "没有权限", code: "forbidden" },
          { status: 403 },
        ),
      ),
    };
  }

  return { ok: true, identity, supabase, commit };
}

export function requireConsole(request: NextRequest): Promise<AdminGuard> {
  return guard(request, false);
}

export function requireManage(request: NextRequest): Promise<AdminGuard> {
  return guard(request, true);
}
