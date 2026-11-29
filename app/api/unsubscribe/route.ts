import { NextResponse, type NextRequest } from "next/server";

import { asObject } from "@/lib/auth/validation";
import { isSameOrigin } from "@/lib/auth/route";
import { disableAlertEmails, hasAdminConfig } from "@/lib/db/admin";
import { verifyUnsubscribeToken } from "@/lib/unsubscribe";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/unsubscribe — `{ token }` from the email footer.
 *
 * Token-authenticated (no session): it only ever disables email alerts, and the
 * link lands on `/unsubscribe` so mail scanners that prefetch GET links cannot
 * unsubscribe someone by accident.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return NextResponse.json(
      { error: "跨站请求被拒绝", code: "invalid_origin" },
      { status: 403 },
    );
  }

  const secret = process.env.UNSUBSCRIBE_SECRET;
  if (!secret || !hasAdminConfig()) {
    return NextResponse.json(
      { error: "退订功能尚未启用", code: "unsubscribe_unavailable" },
      { status: 501 },
    );
  }

  // 无 session 的端点，只能按 IP 限流：每 IP 每分钟最多 10 次（防脚本遍历 token）
  const limited = rateLimitResponse(request, {
    scope: "unsubscribe:post",
    rule: { limit: 10, windowMs: 60_000 },
  });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const token = typeof body.token === "string" ? body.token : "";
  const userId = await verifyUnsubscribeToken(token, secret);
  if (!userId) {
    return NextResponse.json(
      { error: "退订链接无效或已过期", code: "invalid_token" },
      { status: 400 },
    );
  }

  try {
    await disableAlertEmails(userId);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "退订失败，请稍后重试", code: "unsubscribe_failed" },
      { status: 500 },
    );
  }
}
