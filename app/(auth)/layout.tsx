import type { Metadata } from "next";
import { redirect } from "next/navigation";

import AuthShell from "@/components/auth/AuthShell";
import { hasSupabaseConfig, isAuthEnabled } from "@/lib/auth/config";

export const dynamic = "force-dynamic";

/** 登录墙后的业务页默认 noindex；认证页是目前唯一适合被收录的公开入口。 */
export const metadata: Metadata = {
  robots: { index: true, follow: true },
};

/** Auth pages stay hidden when AUTH_ENABLED is off. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  if (!isAuthEnabled() || !hasSupabaseConfig()) redirect("/");
  return <AuthShell>{children}</AuthShell>;
}
