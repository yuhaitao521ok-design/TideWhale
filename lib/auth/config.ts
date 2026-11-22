/**
 * Supabase server-side configuration.
 *
 * We deliberately keep the publishable key server-side (BFF pattern): the
 * browser only talks to our own /api routes and never holds Supabase keys.
 * `SUPABASE_SECRET_KEY` is only used by admin/jobs code in later phases.
 */

export function isAuthEnabled(): boolean {
  const raw = process.env.AUTH_ENABLED?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "on";
}

export interface SupabaseConfig {
  url: string;
  publishableKey: string;
}

export function hasSupabaseConfig(): boolean {
  const url = process.env.SUPABASE_URL?.trim();
  const key = (
    process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY
  )?.trim();
  return Boolean(url && key);
}

export function getSupabaseConfig(): SupabaseConfig {
  const url = process.env.SUPABASE_URL?.trim();
  // Support the legacy name for local setups created before the key rename.
  const publishableKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY
  )?.trim();

  if (!url || !publishableKey) {
    throw new Error(
      "Supabase is not configured. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in .env.local.",
    );
  }

  return { url, publishableKey };
}
