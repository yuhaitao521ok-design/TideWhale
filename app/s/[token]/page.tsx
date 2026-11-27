import type { Metadata } from "next";

import ShareUnavailable from "@/components/share/ShareUnavailable";
import SharedView from "@/components/share/SharedView";
import { adminRest } from "@/lib/db/admin";
import { hashShareToken, isShareExpired, parseShareSnapshot } from "@/lib/share";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "TideWhale · Shared list",
  robots: { index: false, follow: false },
};

type UnavailableReason = "invalid" | "expired" | "unavailable";

/** Public read-only share page: `/s/<token>`. Renders a frozen snapshot. */
export default async function SharePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!token || token.length < 20) {
    return <ShareUnavailable reason="invalid" />;
  }

  let reason: UnavailableReason = "invalid";
  let snapshot = null;

  try {
    const hash = await hashShareToken(token);
    const response = await adminRest(
      `/rest/v1/share_links?select=id,snapshot,expires_at,revoked_at,view_count&token_hash=eq.${encodeURIComponent(
        hash,
      )}&limit=1`,
    );

    if (!response.ok) {
      reason = "unavailable";
    } else {
      const rows = (await response.json().catch(() => [])) as Record<string, unknown>[];
      const row = Array.isArray(rows) ? rows[0] : null;

      if (!row || row.revoked_at) {
        reason = "invalid";
      } else if (isShareExpired(typeof row.expires_at === "string" ? row.expires_at : null)) {
        reason = "expired";
      } else {
        snapshot = parseShareSnapshot(row.snapshot);
        if (!snapshot) reason = "invalid";
      }

      if (row && snapshot) {
        // Best effort; never block rendering on the counter.
        void adminRest(`/rest/v1/share_links?id=eq.${encodeURIComponent(String(row.id))}`, {
          method: "PATCH",
          body: JSON.stringify({
            view_count: (Number(row.view_count) || 0) + 1,
            last_viewed_at: new Date().toISOString(),
          }),
        }).catch(() => undefined);
      }
    }
  } catch {
    reason = "unavailable";
  }

  if (!snapshot) return <ShareUnavailable reason={reason} />;
  return <SharedView snapshot={snapshot} />;
}
