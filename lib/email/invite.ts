/**
 * Team invitation email (Phase 3).
 *
 * Rendering is pure (unit tested); delivery lives in `send.ts` and is skipped
 * when Resend is not configured. The body is bilingual because we do not know
 * the invitee's locale before they sign in.
 */

export interface InviteEmailInput {
  workspaceName: string;
  inviteUrl: string;
  role: string;
  inviterName: string;
  expiresAt: string | null;
  now?: Date;
}

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

const ROLE_ZH: Record<string, string> = {
  owner: "所有者",
  admin: "管理员",
  member: "成员",
  viewer: "只读成员",
};

const ROLE_EN: Record<string, string> = {
  owner: "owner",
  admin: "admin",
  member: "member",
  viewer: "viewer",
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Whole days until expiry, at least 1; null when the date is missing/invalid. */
export function daysUntil(expiresAt: string | null, now: Date = new Date()): number | null {
  if (!expiresAt) return null;
  const target = Date.parse(expiresAt);
  if (!Number.isFinite(target)) return null;
  const days = Math.ceil((target - now.getTime()) / 86_400_000);
  return days > 0 ? days : 0;
}

export function inviteEmailContent(input: InviteEmailInput): EmailContent {
  const workspace = input.workspaceName || "TideWhale";
  const roleZh = ROLE_ZH[input.role] ?? input.role;
  const roleEn = ROLE_EN[input.role] ?? input.role;
  const inviter = input.inviterName || "TideWhale";
  const days = daysUntil(input.expiresAt, input.now) ?? 7;

  const subject = `[TideWhale] ${inviter} 邀请你加入 ${workspace}`;

  const zh = {
    heading: `${inviter} 邀请你加入「${workspace}」`,
    intro: `角色：${roleZh}。链接 ${days} 天内有效，接受后即可查看团队的自选列表、研究池与回测库。`,
    cta: "接受邀请",
    hint: "如果这不是你预期的邀请，忽略本邮件即可。",
  };

  const en = {
    heading: `${inviter} invited you to join "${workspace}"`,
    intro: `Role: ${roleEn}. The link expires in ${days} day(s). After accepting you can see the team's watchlists, research pool and backtest library.`,
    cta: "Accept invite",
    hint: "If you didn't expect this invitation, you can ignore this email.",
  };

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111">
    <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e5e5ea;border-radius:12px;padding:24px">
      <p style="margin:0 0 6px;font-size:12px;color:#6b7280;letter-spacing:.04em;text-transform:uppercase">TideWhale</p>
      <h1 style="margin:0 0 12px;font-size:20px;line-height:1.35">${escapeHtml(zh.heading)}</h1>
      <p style="margin:0;font-size:14px;line-height:1.6;color:#333">${escapeHtml(zh.intro)}</p>
      <p style="margin:18px 0 0">
        <a href="${escapeHtml(input.inviteUrl)}" style="display:inline-block;background:#6d5efc;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:14px">${escapeHtml(zh.cta)}</a>
      </p>
      <p style="margin:8px 0 0;font-size:12px;color:#8b8b93;line-height:1.6">${escapeHtml(zh.hint)}</p>
      <hr style="border:none;border-top:1px solid #eee;margin:20px 0 12px" />
      <p style="margin:0 0 4px;font-size:13px;line-height:1.6;color:#333">${escapeHtml(en.heading)}</p>
      <p style="margin:0;font-size:12px;line-height:1.6;color:#6b7280">${escapeHtml(en.intro)}</p>
      <p style="margin:10px 0 0">
        <a href="${escapeHtml(input.inviteUrl)}" style="color:#6d5efc;font-size:13px">${escapeHtml(en.cta)}</a>
      </p>
      <p style="margin:8px 0 0;font-size:12px;color:#8b8b93;line-height:1.6">${escapeHtml(en.hint)}</p>
    </div>
  </body>
</html>`;

  const text = [
    zh.heading,
    zh.intro,
    `${zh.cta}: ${input.inviteUrl}`,
    zh.hint,
    "",
    en.heading,
    en.intro,
    `${en.cta}: ${input.inviteUrl}`,
    en.hint,
  ].join("\n");

  return { subject, html, text };
}
