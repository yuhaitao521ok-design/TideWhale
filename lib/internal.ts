/**
 * Helpers for the internal (jobs Worker → main Worker) endpoints.
 *
 * The shared secret lives in `INTERNAL_API_TOKEN` (Worker secret). Comparison is
 * length-checked and scans every character, so a wrong token reveals nothing
 * about how many leading characters matched.
 */

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;

  let diff = 0;
  for (let index = 0; index < a.length; index += 1) {
    diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return diff === 0;
}

/** False when the secret is not configured, missing, or wrong. */
export function isInternalAuthorized(
  provided: string | null | undefined,
  expected: string | undefined,
): boolean {
  if (!expected || !provided) return false;
  return constantTimeEqual(provided, expected);
}
