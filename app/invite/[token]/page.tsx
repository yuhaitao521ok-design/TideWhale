import type { Metadata } from "next";

import InviteAccept, { InviteUnavailable } from "@/components/team/InviteAccept";
import { loadInvitePreview } from "@/lib/invite-preview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "TideWhale · Team invite",
  robots: { index: false, follow: false },
};

/** `/invite/<token>` — preview lives on the server so the page works未登录. */
export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const result = await loadInvitePreview(token);

  if (!result.ok) return <InviteUnavailable reason={result.code} />;
  return <InviteAccept token={token} invite={result.invite} />;
}
