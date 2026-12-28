import { NextResponse, type NextRequest } from "next/server";

import { requireConsole } from "@/lib/admin-route";
import { getAdminUserDetail, isUserId } from "@/lib/admin-user-detail";
import { isAuthEnabled } from "@/lib/auth/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/admin/users/:id — counts and timestamps for one account. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }

  const guard = await requireConsole(request);
  if (!guard.ok) return guard.response;

  const { id } = await params;
  if (!isUserId(id)) {
    return guard.commit(
      NextResponse.json({ error: "用户不存在", code: "invalid_user" }, { status: 400 }),
    );
  }
  const detail = await getAdminUserDetail(id);
  return guard.commit(
    detail
      ? NextResponse.json(detail, { headers: { "Cache-Control": "no-store" } })
      : NextResponse.json({ error: "读取失败", code: "not_configured" }, { status: 503 }),
  );
}
