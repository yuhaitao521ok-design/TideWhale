/**
 * 后台（/admin）专属配色。
 *
 * 主站强调色由 app/globals.css 的 `:root` / `.dark` 决定，后台默认沿用；
 * 这里提供一组可选配色，只通过 `data-admin-accent` 属性作用在后台根节点上，
 * 因此切换后不会影响主站页面。
 */

/** `site` 表示跟随主站配色（不输出属性）。 */
export const ADMIN_ACCENT_FOLLOW = "site";

export const ADMIN_ACCENTS = ["indigo", "azure", "emerald", "rose", "amber", "slate"] as const;

export type AdminAccent = (typeof ADMIN_ACCENTS)[number];

export type AdminAccentChoice = AdminAccent | typeof ADMIN_ACCENT_FOLLOW;

export const ADMIN_ACCENT_KEY = "data-insider:admin-accent";

/** 与 lib/i18n.ts 的词条 key 保持一致（取简体中文原文）。 */
export const ADMIN_ACCENT_LABELS: Record<AdminAccentChoice, string> = {
  [ADMIN_ACCENT_FOLLOW]: "跟随站点",
  indigo: "靛蓝",
  azure: "蔚蓝",
  emerald: "翠绿",
  rose: "玫红",
  amber: "琥珀",
  slate: "石板灰",
};

/** 色块预览用的取值，仅用于 UI，不参与 CSS 变量计算。 */
export const ADMIN_ACCENT_SWATCH: Record<AdminAccentChoice, string> = {
  [ADMIN_ACCENT_FOLLOW]: "linear-gradient(135deg, #a1a1aa 0%, #a1a1aa 45%, #6366f1 55%, #6366f1 100%)",
  indigo: "#6366f1",
  azure: "#0284c7",
  emerald: "#059669",
  rose: "#e11d48",
  amber: "#d97706",
  slate: "#475569",
};

export function isAdminAccent(value: unknown): value is AdminAccent {
  return typeof value === "string" && (ADMIN_ACCENTS as readonly string[]).includes(value);
}

export function isAdminAccentChoice(value: unknown): value is AdminAccentChoice {
  return value === ADMIN_ACCENT_FOLLOW || isAdminAccent(value);
}

/** 任意输入 → 合法选项，非法值统一回落到「跟随站点」。 */
export function normalizeAdminAccent(value: unknown): AdminAccentChoice {
  return isAdminAccentChoice(value) ? value : ADMIN_ACCENT_FOLLOW;
}

/** 写入 `data-admin-accent` 的值：跟随站点时返回 undefined（不渲染属性）。 */
export function adminAccentAttribute(choice: AdminAccentChoice): AdminAccent | undefined {
  return choice === ADMIN_ACCENT_FOLLOW ? undefined : choice;
}

type ReadableStorage = { getItem: (key: string) => string | null };
type WritableStorage = { setItem: (key: string, value: string) => void };

export function readAdminAccent(storage?: ReadableStorage | null): AdminAccentChoice {
  if (!storage) return ADMIN_ACCENT_FOLLOW;
  try {
    return normalizeAdminAccent(storage.getItem(ADMIN_ACCENT_KEY));
  } catch {
    // 隐私模式下读取失败可忽略
    return ADMIN_ACCENT_FOLLOW;
  }
}

export function writeAdminAccent(storage: WritableStorage | null | undefined, choice: AdminAccentChoice): void {
  if (!storage) return;
  try {
    storage.setItem(ADMIN_ACCENT_KEY, normalizeAdminAccent(choice));
  } catch {
    // 写入失败（配额/隐私模式）不影响当前会话
  }
}
