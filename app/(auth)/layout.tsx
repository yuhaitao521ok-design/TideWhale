import { redirect } from "next/navigation";

import { hasSupabaseConfig, isAuthEnabled } from "@/lib/auth/config";

export const dynamic = "force-dynamic";

/** Auth pages stay hidden when AUTH_ENABLED is off. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  if (!isAuthEnabled() || !hasSupabaseConfig()) redirect("/");
  return <>{children}</>;
}
