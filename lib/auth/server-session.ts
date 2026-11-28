import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { getSupabaseConfig, hasSupabaseConfig, isAuthEnabled } from "./config";
import { toSessionUser, type SessionUser } from "./session";

/**
 * Session lookup for server components (pages, layouts).
 *
 * Read-only: cookie refresh happens in middleware, so `setAll` is a no-op here.
 * Returns null when auth is disabled or Supabase is unreachable — callers decide
 * whether that means "logged out" or "cannot verify".
 */
export async function getServerSessionUser(): Promise<SessionUser | null> {
  if (!isAuthEnabled() || !hasSupabaseConfig()) return null;

  try {
    const cookieStore = await cookies();
    const { url, publishableKey } = getSupabaseConfig();
    const supabase = createServerClient(url, publishableKey, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: () => {
          // Refreshed by middleware; RSC cannot set cookies.
        },
      },
    });

    const { data } = await supabase.auth.getUser();
    return data.user ? toSessionUser(data.user) : null;
  } catch {
    return null;
  }
}
