import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject, readEmail } from "@/lib/auth/validation";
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

  const email = readEmail(asObject(payload).email);
  if (!email) {
    return NextResponse.json(
      { error: "邮箱格式不正确", code: "invalid_email" },
      { status: 400 },
    );
  }

  const turnstile = await verifyTurnstile(
    asObject(payload).turnstileToken,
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
    const redirectTo = new URL(
      "/auth/callback?next=/reset-password",
      request.nextUrl.origin,
    ).toString();

    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });

    if (error?.code === "over_email_send_rate_limit") {
      return NextResponse.json(
        { error: "发送过于频繁，请稍后再试", code: "rate_limited" },
        { status: 429 },
      );
    }

    // Always return success for a valid address to avoid account enumeration.
    return commit(NextResponse.json({ ok: true }));
  } catch {
    return NextResponse.json(
      { error: "邮件发送失败，请稍后重试", code: "reset_failed" },
      { status: 503 },
    );
  }
}
