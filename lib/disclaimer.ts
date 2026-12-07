/**
 * 全站强免责声明：文案只在这里维护，页脚（每个页面）与首次访问弹窗共用同一份。
 *
 * - 中文按当前语言给简体 / 繁体两套；英文始终跟着出现（页脚与弹窗都是中英双语）。
 * - 文案只要有实质变化就 +1 `DISCLAIMER_VERSION`，老用户会再看到一次弹窗。
 */

/** localStorage：已读版本（存的是版本号字符串）。 */
export const DISCLAIMER_STORAGE_KEY = "data-insider:disclaimer-ack:v1";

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
