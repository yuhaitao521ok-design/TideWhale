import { NextResponse, type NextRequest } from "next/server";

import { collectAdminOverview } from "@/lib/admin-data";
import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase } from "@/lib/auth/route";
import { resolvePlatformIdentity } from "@/lib/platform-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/overview — platform console data.
 *
 * super_admin and admin may read; everything else gets 401 / 403. The page
 * enforces the same rule server-side, this endpoint is the second lock.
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

    const identity = await resolvePlatformIdentity({
      id: userData.user.id,
      email: userData.user.email,
    });
    if (!identity.canViewConsole) {
      return commit(
        NextResponse.json({ error: "没有权限", code: "forbidden" }, { status: 403 }),
      );
    }

    const overview = await collectAdminOverview(identity);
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

