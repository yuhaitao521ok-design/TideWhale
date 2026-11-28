import type { Metadata } from "next";

import AdminDashboard, { AdminDenied } from "@/components/admin/AdminDashboard";
import { collectAdminOverview } from "@/lib/admin-data";
import { getServerSessionUser } from "@/lib/auth/server-session";
import { resolvePlatformIdentity } from "@/lib/platform-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin · TideWhale",
  robots: { index: false, follow: false },
};

/**
 * `/admin` — platform console.
 *
 * Access is by platform role: super_admin (read + manage) and admin (read-only).
 * VIP tiers and normal users are refused here, and no data is loaded for them.
 */
export default async function AdminPage() {
  const user = await getServerSessionUser();
  if (!user) return <AdminDenied reason="login" />;

  const identity = await resolvePlatformIdentity({ id: user.id, email: user.email });
  if (!identity.canViewConsole) {
    return <AdminDenied reason="forbidden" email={user.email} />;
  }

  const overview = await collectAdminOverview(identity);
  return <AdminDashboard data={overview} />;
}

