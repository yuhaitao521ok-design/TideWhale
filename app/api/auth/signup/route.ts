import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { toSessionUser } from "@/lib/auth/session";
import {
  asObject,
  normalizeDisplayName,
  readEmail,
  readPassword,
} from "@/lib/auth/validation";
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
  const displayName = normalizeDisplayName(body.displayName);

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
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: displayName ? { full_name: displayName } : undefined,
        emailRedirectTo: new URL("/auth/callback", request.nextUrl.origin).toString(),
      },
    });

    if (error) {
      const code = error.code === "user_already_exists" ? "email_exists" : "signup_failed";
      return NextResponse.json(
        {
          error:
            code === "email_exists"
              ? "该邮箱已注册，请直接登录"
              : "注册失败，请稍后重试",
          code,
        },
        { status: code === "email_exists" ? 409 : 400 },
      );
    }

    return commit(
      NextResponse.json({
        user: data.user ? toSessionUser(data.user) : null,
        needsConfirmation: !data.session,
      }),
    );
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
