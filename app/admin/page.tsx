import type { Metadata } from "next";

import AdminDashboard, { AdminDenied } from "@/components/admin/AdminDashboard";
import { isAdminEmail, parseAdminEmails } from "@/lib/admin";
import { collectAdminOverview } from "@/lib/admin-data";
import { getServerSessionUser } from "@/lib/auth/server-session";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin · TideWhale",
  robots: { index: false, follow: false },
};

/**
 * `/admin` — owner-only ops dashboard.
 *
 * The gate is server-side: visitors without a session get a sign-in prompt,
 * signed-in non-admins get 403-style copy, and neither branch loads any data.
 */
export default async function AdminPage() {
  const user = await getServerSessionUser();
  if (!user) return <AdminDenied reason="login" />;

  const allowlist = parseAdminEmails(process.env.ADMIN_EMAILS);
  if (!isAdminEmail(user.email, allowlist)) {
    return <AdminDenied reason="forbidden" email={user.email} />;
  }

  const overview = await collectAdminOverview();
  return <AdminDashboard data={overview} />;
}
