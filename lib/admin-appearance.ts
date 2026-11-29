/**
 * 后台（/admin）专属外观：**明暗 × 强调色 × 页面底色**。
 *
 * 主站的强调色由 app/globals.css 的 `:root` / `.dark` 决定，后台默认沿用；
 * 这里提供三组可选项，只通过后台根节点上的 `data-*` 属性生效，因此：
 *
 *   - `data-admin-accent`   → 强调色（按钮、链接、聚焦环）
 *   - `data-admin-surface`  → 页面底色（`--background` / `--card` / `--muted` / `--border`）
 *
 * 切换后不会影响主站页面。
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

/* -------------------------------------------------------------------------- */
/*  页面底色                                                                    */
/* -------------------------------------------------------------------------- */

export const ADMIN_SURFACE_FOLLOW = "site";

/**
 * 底色预设：`surface` 决定背景 / 卡片 / 分隔线 / 弱化块的色阶。
 * 每个预设都在 globals.css 里同时定义亮色与暗色两套变量。
 */
export const ADMIN_SURFACES = ["cool", "warm", "slate", "ocean"] as const;

export type AdminSurface = (typeof ADMIN_SURFACES)[number];

export type AdminSurfaceChoice = AdminSurface | typeof ADMIN_SURFACE_FOLLOW;

export const ADMIN_SURFACE_KEY = "data-insider:admin-surface";

export const ADMIN_SURFACE_LABELS: Record<AdminSurfaceChoice, string> = {
  [ADMIN_SURFACE_FOLLOW]: "跟随站点",
  cool: "冷雾",
  warm: "暖砂",
  slate: "石墨",
  ocean: "深海",
};

/** 底色预览：用两层色块模拟「页面背景 + 卡片」。 */
export const ADMIN_SURFACE_SWATCH: Record<AdminSurfaceChoice, string> = {
  [ADMIN_SURFACE_FOLLOW]: "linear-gradient(135deg, #ffffff 0%, #ffffff 55%, #a1a1aa 55%, #a1a1aa 100%)",
  cool: "linear-gradient(135deg, #f5f7fa 0%, #f5f7fa 55%, #ffffff 55%, #ffffff 100%)",
  warm: "linear-gradient(135deg, #faf7f2 0%, #faf7f2 55%, #fffdf9 55%, #fffdf9 100%)",
  slate: "linear-gradient(135deg, #f1f3f5 0%, #f1f3f5 55%, #ffffff 55%, #ffffff 100%)",
  ocean: "linear-gradient(135deg, #eef6fa 0%, #eef6fa 55%, #ffffff 55%, #ffffff 100%)",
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

export function isAdminSurface(value: unknown): value is AdminSurface {
  return typeof value === "string" && (ADMIN_SURFACES as readonly string[]).includes(value);
}

export function isAdminSurfaceChoice(value: unknown): value is AdminSurfaceChoice {
  return value === ADMIN_SURFACE_FOLLOW || isAdminSurface(value);
}

export function normalizeAdminSurface(value: unknown): AdminSurfaceChoice {
  return isAdminSurfaceChoice(value) ? value : ADMIN_SURFACE_FOLLOW;
}

/** 写入 `data-admin-surface` 的值：跟随站点时返回 undefined。 */
export function adminSurfaceAttribute(choice: AdminSurfaceChoice): AdminSurface | undefined {
  return choice === ADMIN_SURFACE_FOLLOW ? undefined : choice;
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

export function readAdminSurface(storage?: ReadableStorage | null): AdminSurfaceChoice {
  if (!storage) return ADMIN_SURFACE_FOLLOW;
  try {
    return normalizeAdminSurface(storage.getItem(ADMIN_SURFACE_KEY));
  } catch {
    return ADMIN_SURFACE_FOLLOW;
  }
}

export function writeAdminSurface(
  storage: WritableStorage | null | undefined,
  choice: AdminSurfaceChoice,
): void {
  if (!storage) return;
  try {
    storage.setItem(ADMIN_SURFACE_KEY, normalizeAdminSurface(choice));
  } catch {
    // 忽略
  }
}

