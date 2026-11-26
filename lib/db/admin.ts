/**
 * Server-only Supabase REST access with the secret key.
 *
 * Only use this from route handlers / jobs that must bypass RLS (for example
 * the stateless unsubscribe endpoint). Never import it into client components.
 */

const TIMEOUT_MS = 8_000;

export function hasAdminConfig(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
}

export async function adminRest(path: string, init: RequestInit = {}): Promise<Response> {
  const url = process.env.SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) throw new Error("admin_not_configured");

  return fetch(`${url.replace(/\/+$/, "")}${path}`, {
    ...init,
    headers: {
      apikey: secret,
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      ...(init.headers as Record<string, string> | undefined),
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/** Turns email alerts off for one user; creates the row when it is missing. */
export async function disableAlertEmails(userId: string): Promise<void> {
  const patch = await adminRest(
    `/rest/v1/notification_preferences?user_id=eq.${encodeURIComponent(userId)}`,
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ email_enabled: false }),
    },
  );
  if (!patch.ok) throw new Error(`notification_preferences_patch_${patch.status}`);

  const rows = (await patch.json().catch(() => [])) as unknown[];
  if (Array.isArray(rows) && rows.length > 0) return;

  const insert = await adminRest("/rest/v1/notification_preferences", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify([{ user_id: userId, email_enabled: false }]),
  });
  if (!insert.ok) throw new Error(`notification_preferences_insert_${insert.status}`);
}
