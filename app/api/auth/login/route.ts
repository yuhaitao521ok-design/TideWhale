import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { toSessionUser } from "@/lib/auth/session";
import { asObject, readEmail, readPassword } from "@/lib/auth/validation";
import { verifyTurnstile } from "@/lib/turnstile";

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

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const body = asObject(payload);
  const email = readEmail(body.email);
  const password = readPassword(body.password);

  if (!email || !password) {
    return NextResponse.json(
      { error: "请填写有效的邮箱和至少 8 位密码", code: "invalid_input" },
      { status: 400 },
    );
  }

  const turnstile = await verifyTurnstile(
    body.turnstileToken,
    request.headers.get("cf-connecting-ip"),
  );
  if (!turnstile.ok) {
    return NextResponse.json(
      { error: "人机验证未通过，请刷新后重试", code: "turnstile_failed" },
      { status: 400 },
    );
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });

    if (error || !data.user) {
      return NextResponse.json(
        { error: "登录失败，请检查邮箱和密码", code: "invalid_credentials" },
        { status: 401 },
      );
    }

    return commit(NextResponse.json({ user: toSessionUser(data.user) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
