import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase } from "@/lib/auth/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const redirectTo = new URL("/auth/callback", request.nextUrl.origin).toString();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo,
        queryParams: { prompt: "select_account" },
      },
    });

    if (error || !data.url) {
      return NextResponse.redirect(new URL("/login?error=google_unavailable", request.url));
    }

    return commit(NextResponse.redirect(data.url));
  } catch {
    return NextResponse.redirect(new URL("/login?error=google_unavailable", request.url));
  }
}
