import { NextResponse } from "next/server";

import { getSupabaseConfig, hasSupabaseConfig, isAuthEnabled } from "@/lib/auth/config";
import { buildHealthReport } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROBE_TIMEOUT_MS = 2_500;

async function probeSupabaseAuth(): Promise<boolean> {
  try {
    const { url, publishableKey } = getSupabaseConfig();
    const response = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/health`, {
      headers: { apikey: publishableKey },
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** GET /api/health — public, no secrets; used by uptime checks. */
export async function GET() {
  const authEnabled = isAuthEnabled();
  const supabaseConfigured = hasSupabaseConfig();
  const supabaseReachable =
    authEnabled && supabaseConfigured ? await probeSupabaseAuth() : null;

  return NextResponse.json(
    buildHealthReport({
      authEnabled,
      supabaseConfigured,
      supabaseReachable,
      time: new Date().toISOString(),
    }),
    { headers: { "Cache-Control": "no-store" } },
  );
}
