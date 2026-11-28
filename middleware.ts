import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getSupabaseConfig, isAuthEnabled } from "@/lib/auth/config";
import { legacyRedirectUrl, parseHostList } from "@/lib/legacy-redirect";

/**
 * Canonical domain. Overridable at runtime (`wrangler secret put CANONICAL_HOST`)
 * so a future domain move does not need a code change.
 */
const CANONICAL_HOST = process.env.CANONICAL_HOST?.trim() || "offlineinvest.com";
const LEGACY_HOSTS = parseHostList(process.env.LEGACY_HOSTS, [
  "data-insider.yuhaitao521ok.workers.dev",
]);

/**
 * Only these routes need the Supabase session refreshed. Everything else
 * (market data, share pages, static-ish pages) returns early so we do not hit
 * Supabase on every request now that the matcher covers all paths.
 */
const AUTH_ROUTE_RE =
  /^\/(login|signup|forgot-password|reset-password|team|admin|api\/(auth|me|workspaces|invites|admin))(\/|$)/;

/**
 * 1. 307 legacy `*.workers.dev` → canonical domain (keeps old links working).
 * 2. Refresh Supabase auth cookies for auth routes only.
 */
export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const redirectUrl = legacyRedirectUrl({
    host: request.headers.get("host") ?? request.nextUrl.host,
    pathname,
    search,
    method: request.method,
    canonicalHost: CANONICAL_HOST,
    legacyHosts: LEGACY_HOSTS,
  });
  if (redirectUrl) {
    return NextResponse.redirect(redirectUrl, 307);
  }

  if (!isAuthEnabled()) return NextResponse.next();
  if (!AUTH_ROUTE_RE.test(pathname)) return NextResponse.next();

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
  /**
   * Every path except Next internals and real files: the legacy-domain redirect
   * has to see `/`, `/s/<token>`, `/news` … not just the auth routes (auth
   * cookie refresh is gated inside the handler instead).
   */
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\..*).*)"],
};
