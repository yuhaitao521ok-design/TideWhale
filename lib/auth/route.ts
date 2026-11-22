import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getSupabaseConfig } from "./config";

type CookieToSet = {
  name: string;
  value: string;
  options: CookieOptions;
};

/**
 * Create a Supabase client for a route handler. Cookies written by Supabase
 * (session refresh, PKCE verifier) are buffered and must be copied onto the
 * actual response via `commit`.
 */
export function createRouteSupabase(request: NextRequest) {
  const cookies: CookieToSet[] = [];
  let responseHeaders: Record<string, string> = {};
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
        cookies.push(...items);
        responseHeaders = { ...responseHeaders, ...headers };
      },
    },
  });

  /**
   * Copy Supabase cookies + cache headers onto a NextResponse. Auth responses
   * must never be cached: one user's session cookie must not reach another.
   */
  function commit<T extends NextResponse>(response: T): T {
    for (const cookie of cookies) {
      response.cookies.set(cookie.name, cookie.value, cookie.options);
    }
    for (const [key, value] of Object.entries(responseHeaders)) {
      response.headers.set(key, value);
    }
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
    return response;
  }

  return { supabase, commit };
}

/** Reject cross-site mutations (SameSite=Lax + Origin check). */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === request.nextUrl.origin;
  } catch {
    return false;
  }
}
