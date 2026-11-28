import { NextResponse, type NextRequest } from "next/server";

import { listAdminUsers } from "@/lib/admin-users";
import { requireConsole } from "@/lib/admin-route";
import { isAuthEnabled } from "@/lib/auth/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/users?q=&page= — one page of accounts with platform role and
 * ban state. `q` matches email or display name (fuzzy, case-insensitive).
 */
export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }

  const guard = await requireConsole(request);
  if (!guard.ok) return guard.response;
  const { commit } = guard;

  const query = request.nextUrl.searchParams.get("q") ?? "";
  const rawPage = Number(request.nextUrl.searchParams.get("page") ?? "1");
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.trunc(rawPage) : 1;

  const data = await listAdminUsers({ query, page });
  return commit(NextResponse.json(data, { headers: { "Cache-Control": "no-store" } }));
}
