import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json(
      { error: "认证未启用", code: "auth_disabled" },
      { status: 404 },
    );
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "跨站请求被拒绝", code: "invalid_origin" },
      { status: 403 },
    );
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    await supabase.auth.signOut();
    return commit(NextResponse.json({ ok: true }));
  } catch {
    return NextResponse.json(
      { error: "退出登录失败，请重试", code: "signout_failed" },
      { status: 503 },
    );
  }
}
