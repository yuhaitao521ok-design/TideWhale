import type { Metadata } from "next";

import AiPicksDashboard from "@/components/ai/AiPicksDashboard";
import AiPicksLocked from "@/components/ai/AiPicksLocked";
import { getServerSessionUser } from "@/lib/auth/server-session";
import { resolvePlatformIdentity } from "@/lib/platform-auth";
import { canUseAiPicks } from "@/lib/platform-roles";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI 选股 · TideWhale",
  description: "会员专享：把候选池的量化因子交给模型做横向比较，给出当日榜单与回避清单。",
  robots: { index: false, follow: false },
};

/**
 * `/ai-picks` — 会员专享的 AI 选股。
 *
 * 权限在**服务端**判定（VIP 1+ / 管理员），不满足时直接渲染升级引导页：
 * 页面正文与 `/api/ai/picks` 都用 `canUseAiPicks()`，两边口径一致。
 */
export default async function AiPicksPage() {
  const user = await getServerSessionUser();
  if (!user) return <AiPicksLocked reason="login" />;

  const identity = await resolvePlatformIdentity({ id: user.id, email: user.email });
  if (!canUseAiPicks(identity.role)) {
    return <AiPicksLocked reason="vip" role={identity.role} email={user.email} />;
  }

  return <AiPicksDashboard />;
}
