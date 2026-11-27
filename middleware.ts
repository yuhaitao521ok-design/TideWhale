import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getSupabaseConfig, isAuthEnabled } from "@/lib/auth/config";

/**
 * Refresh Supabase auth cookies for auth routes. Other pages stay untouched so
 * public market data keeps its normal caching behaviour.
 */
export async function middleware(request: NextRequest) {
  if (!isAuthEnabled()) return NextResponse.next();

  let response = NextResponse.next({ request });

  try {
    const { url, publishableKey } = getSupabaseConfig();
    const supabase = createServerClient(url, publishableKey, {
      cookieOptions: {
        httpOnly: true,
        sameSite: "lax",
        secure: request.nextUrl.protocol === "https:",
      },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items, headers) => {
          for (const { name, value } of items) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of items) {
            response.cookies.set(name, value, options);
          }
          for (const [key, value] of Object.entries(headers)) {
            response.headers.set(key, value);
          }
        },
      },
    });

    // getUser() validates the JWT against Supabase and triggers a refresh when
    // needed; getSession() alone would trust an unverified cookie.
    await supabase.auth.getUser();
  } catch {
    // Missing config or transient auth outage should not break the page.
  }

  return response;
}

export const config = {
  matcher: [
    "/login",
    "/signup",
    "/forgot-password",
    "/reset-password",
    "/api/auth/:path*",
    "/api/me/:path*",
    "/api/workspaces/:path*",
    "/api/invites/:path*",
    "/team",
  ],
};
