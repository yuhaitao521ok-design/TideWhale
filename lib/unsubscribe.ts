/**
 * Signed unsubscribe tokens (Phase 2c).
 *
 * The email footer links to `/unsubscribe?token=...`; the token is
 * `<payload>.<hmac>` where payload is base64url(`v1.<userId>`) and the signature
 * is HMAC-SHA256 over the payload with `UNSUBSCRIBE_SECRET`. Verification is
 * constant-time, so a forged token cannot be brute-forced character by
 * character. Stateless on purpose: no extra table, tokens never expire on their
 * own but only grant "turn email alerts off", which is easy to reverse in-app.
 */

const VERSION = "v1";

function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array | null {
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

function encodePayload(userId: string): string {
  return toBase64Url(new TextEncoder().encode(`${VERSION}.${userId}`));
}

async function signPayload(payload: string, secret: string): Promise<string | null> {
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
    return toBase64Url(signature);
  } catch {
    return null;
  }
}

/** Returns null when no secret is configured. */
export async function signUnsubscribeToken(
  userId: string,
  secret: string,
): Promise<string | null> {
  if (!secret) return null;
  const payload = encodePayload(userId);
  const signature = await signPayload(payload, secret);
  return signature ? `${payload}.${signature}` : null;
}

/** Returns the user id for a valid token, otherwise null. */
export async function verifyUnsubscribeToken(
  token: string | null | undefined,
  secret: string,
): Promise<string | null> {
  if (!token || !secret) return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payload, signature] = parts;
  if (!payload || !signature) return null;

  const expected = await signPayload(payload, secret);
  if (!expected || expected.length !== signature.length) return null;

  let diff = 0;
  for (let index = 0; index < expected.length; index += 1) {
    diff |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  }
  if (diff !== 0) return null;

  const decoded = fromBase64Url(payload);
  if (!decoded) return null;
  const text = new TextDecoder().decode(decoded);
  const [version, userId] = text.split(".");
  if (version !== VERSION || !userId) return null;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    return null;
  }
  return userId;
}
