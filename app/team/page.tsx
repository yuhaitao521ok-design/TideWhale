import type { Metadata } from "next";

import TeamDashboard from "@/components/team/TeamDashboard";

export const metadata: Metadata = {
  title: "团队 · TideWhale",
  description: "工作区成员、邀请与操作记录",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <TeamDashboard />;
}
