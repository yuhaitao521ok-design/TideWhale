/**
 * 全站强免责声明：文案只在这里维护，页脚（每个页面）与首次访问弹窗共用同一份。
 *
 * - 中文按当前语言给简体 / 繁体两套；英文始终跟着出现（页脚与弹窗都是中英双语）。
 * - 文案只要有实质变化就 +1 `DISCLAIMER_VERSION`，老用户会再看到一次弹窗。
 */

/** localStorage：已读版本（存的是版本号字符串）。 */
export const DISCLAIMER_STORAGE_KEY = "data-insider:disclaimer-ack:v1";

/** localStorage：记录「已为这个账号确认过登录提示」，值是用户 id；登出即清，下次登录会再弹。 */
export const DISCLAIMER_LOGIN_KEY = "data-insider:disclaimer-login:v1";

export const DISCLAIMER_VERSION = 1;

export const DISCLAIMER_ZH_HANS =
  "本网站仅为个人技术实验与学习展示项目，所有数据与图表仅供参考，不构成任何财务、投资或交易建议。";

export const DISCLAIMER_ZH_HANT =
  "本網站僅為個人技術實驗與學習展示專案，所有資料與圖表僅供參考，不構成任何財務、投資或交易建議。";

export const DISCLAIMER_EN =
  "This website is a personal technical experiment and learning showcase. All data and charts are for reference only and do not constitute any financial, investment, or trading advice.";

/** 按当前语言给中文那一段（默认简体）。 */
export function disclaimerZh(locale: string | null | undefined): string {
  return locale === "zh-Hant" ? DISCLAIMER_ZH_HANT : DISCLAIMER_ZH_HANS;
}

/** 解析本地记录的已读版本；空值 / 脏数据 / 旧格式一律当作「没读过」。 */
export function readDisclaimerAck(raw: string | null | undefined): number {
  if (typeof raw !== "string") return 0;
  const value = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 没读过、或读过的版本比当前低 → 需要再提示一次。 */
export function shouldShowDisclaimer(raw: string | null | undefined): boolean {
  return readDisclaimerAck(raw) < DISCLAIMER_VERSION;
}

/** 写入本地时用的值。 */
export function disclaimerAckValue(): string {
  return String(DISCLAIMER_VERSION);
}

/** 弹窗触发原因：登录 / 首次访问 / 不需要。 */
export type DisclaimerReason = "login" | "first" | "none";

export interface DisclaimerDecision {
  show: boolean;
  reason: DisclaimerReason;
  /** 已登出但 sessionStorage 里还留着登录标记 → 需要清掉，下次登录才会重新提示。 */
  clearLoginMarker: boolean;
}

/**
 * 什么时候弹免责声明：
 *
 *  - **已登录**：每次登录都提示一次。判定靠 localStorage 里的账号标记 ——
 *    标记 ≠ 当前用户（刚登录 / 换了账号 / 从没确认过）就弹；标记相同说明这次登录已经确认过。
 *    登出时（页面上拿不到用户）把标记清掉，所以「退出 → 再登录」还会再弹。
 *  - **未登录**：沿用原来的「首次访问提示一次」，用 localStorage 的已读版本判断。
 *
 * 标记放 localStorage（按账号记）而不是 sessionStorage，是为了不把「开一个新标签页」也算成登录。
 */
export function decideDisclaimer(input: {
  userId?: string | null;
  ackRaw?: string | null;
  loginMarker?: string | null;
}): DisclaimerDecision {
  const userId = typeof input.userId === "string" && input.userId.trim() ? input.userId.trim() : null;
  const loginMarker =
    typeof input.loginMarker === "string" && input.loginMarker.trim() ? input.loginMarker.trim() : null;

  if (userId) {
    const alreadyConfirmed = loginMarker === userId;
    return {
      show: !alreadyConfirmed,
      reason: alreadyConfirmed ? "none" : "login",
      clearLoginMarker: false,
    };
  }

  const show = shouldShowDisclaimer(input.ackRaw ?? null);
  return {
    show,
    reason: show ? "first" : "none",
    clearLoginMarker: Boolean(loginMarker),
  };
}
