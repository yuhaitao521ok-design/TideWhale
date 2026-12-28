import { NextResponse, type NextRequest } from "next/server";

import { collectAdminInsights, parseInsightRange } from "@/lib/admin-insights";
import { requireConsole } from "@/lib/admin-route";
import { isAuthEnabled } from "@/lib/auth/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/admin/insights?days=7|30|90 — aggregates behind the console charts. */
export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }

  const guard = await requireConsole(request);
  if (!guard.ok) return guard.response;

  const data = await collectAdminInsights(
    parseInsightRange(request.nextUrl.searchParams.get("days")),
  );
  return guard.commit(
    data
      ? NextResponse.json(data, { headers: { "Cache-Control": "no-store" } })
      : NextResponse.json({ error: "读取失败", code: "not_configured" }, { status: 503 }),
  );
}
