import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase } from "@/lib/auth/route";
import { toSessionUser } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json(
      { authEnabled: false, user: null },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data, error } = await supabase.auth.getUser();

    return commit(
      NextResponse.json({
        authEnabled: true,
        user: error || !data.user ? null : toSessionUser(data.user),
      }),
    );
  } catch {
    return NextResponse.json(
      { authEnabled: false, user: null },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
