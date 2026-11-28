import { NextResponse, type NextRequest } from "next/server";

import { isAdminEmail, parseAdminEmails } from "@/lib/admin";
import { collectAdminOverview } from "@/lib/admin-data";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase } from "@/lib/auth/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/overview — owner-only ops dashboard data.
 *
 * Auth is checked here (not just in the page): the page renders nothing without
 * a matching session, and this endpoint refuses with 401/403 as well.
 */
export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error } = await supabase.auth.getUser();
    if (error || !userData.user) {
      return commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }

    const allowlist = parseAdminEmails(process.env.ADMIN_EMAILS);
    if (!isAdminEmail(userData.user.email, allowlist)) {
      return commit(
        NextResponse.json({ error: "没有权限", code: "forbidden" }, { status: 403 }),
      );
    }

    const overview = await collectAdminOverview();
    return commit(
      NextResponse.json(overview, { headers: { "Cache-Control": "no-store" } }),
    );
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
