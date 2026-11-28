import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase } from "@/lib/auth/route";
import { toSessionUser } from "@/lib/auth/session";
import { resolvePlatformIdentity } from "@/lib/platform-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json(
      { authEnabled: false, user: null, platform: null },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data, error } = await supabase.auth.getUser();

    if (error || !data.user) {
      return commit(
        NextResponse.json(
          { authEnabled: true, user: null, platform: null },
          { headers: { "Cache-Control": "private, no-store" } },
        ),
      );
    }

    // Platform role decides whether the account menu shows the console link.
    const identity = await resolvePlatformIdentity({
      id: data.user.id,
      email: data.user.email,
    });

    return commit(
      NextResponse.json({
        authEnabled: true,
        user: toSessionUser(data.user),
        platform: {
          role: identity.role,
          canViewConsole: identity.canViewConsole,
          canManage: identity.canManage,
        },
      }),
    );
  } catch {
    return NextResponse.json(
      { authEnabled: false, user: null, platform: null },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
}

