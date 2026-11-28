/**
 * Cloudflare Turnstile (server side).
 *
 * Optional: when `TURNSTILE_SITE_KEY` or `TURNSTILE_SECRET_KEY` is missing the
 * whole check is skipped, so local/dev and self-hosted setups keep working.
 * The widget is only rendered when `/api/config` reports a site key.
 */

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface TurnstileResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

export function turnstileSiteKey(): string {
  return process.env.TURNSTILE_SITE_KEY?.trim() ?? "";
}

export function turnstileSecret(): string {
  return process.env.TURNSTILE_SECRET_KEY?.trim() ?? "";
}

/** Both halves must be present: a key without the other side would lock users out. */
export function isTurnstileEnabled(): boolean {
  return Boolean(turnstileSiteKey() && turnstileSecret());
}

/** Parses the siteverify JSON body into a small, testable result. */
export function parseTurnstileResponse(payload: unknown): TurnstileResult {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "invalid_response" };
  }
  const row = payload as Record<string, unknown>;
  if (row.success === true) return { ok: true };

  const codes = Array.isArray(row["error-codes"])
    ? row["error-codes"].filter((code): code is string => typeof code === "string")
    : [];
  return { ok: false, error: codes[0] ?? "verification_failed" };
}

export async function verifyTurnstile(
  token: unknown,
  remoteIp?: string | null,
): Promise<TurnstileResult> {
  if (!isTurnstileEnabled()) return { ok: true, skipped: true };

  const value = typeof token === "string" ? token.trim() : "";
  if (value.length < 10) return { ok: false, error: "missing_token" };

  const body = new URLSearchParams({ secret: turnstileSecret(), response: value });
  if (remoteIp) body.set("remoteip", remoteIp);

  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return { ok: false, error: `siteverify_${response.status}` };
    return parseTurnstileResponse(await response.json().catch(() => null));
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "network_error" };
  }
}
