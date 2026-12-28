/**
 * 全站配色（前台与后台共用）：**三个独立色槽**
 *
 *   1. `page`   —— 页面底色（最底层整页背景）
 *   2. `card`   —— 卡片底色（所有「框里面」的面板 / 弹层 / 弱化块）
 *   3. `accent` —— 按钮色（主按钮、链接、聚焦环）
 *
 * 任意 hex 都可以用：内置色板 + 取色器 + 预设方案 + 随机配色。
 * 文字色、分隔线、悬停层等派生量由 `buildAdminThemeVars()` 按对比度自动算出，
 * 所以再夸张的底色也不会出现看不清的字。
 *
 * 一套配色可以只设一次（`shared`，亮暗共用），也可以给亮色 / 暗色各存一套
 * （`light` / `dark`），这样切到暗色时自定义色也会跟着换。
 *
 * 所有变量都写到 `<html>`（见 `PaletteProvider`），整站生效；只在头像菜单里修改。
 */

/* -------------------------------------------------------------------------- */
/*  类型与色板                                                                  */
/* -------------------------------------------------------------------------- */

export type AdminColorSlot = "page" | "card" | "accent";

export type AdminColorOption = { name: string; hex: string };

/** 页面底色：浅色与深色各有 8 档，避免只有「白 / 黑」两种选择。 */
export const ADMIN_PAGE_COLORS: AdminColorOption[] = [
  { name: "纯白", hex: "#ffffff" },
  { name: "雾灰", hex: "#f4f5f7" },
  { name: "奶油", hex: "#fbf7ef" },
  { name: "樱花", hex: "#fdf2f5" },
  { name: "薄荷", hex: "#eef9f4" },
  { name: "天空", hex: "#eef4fb" },
  { name: "薰衣草", hex: "#f4f2ff" },
  { name: "沙丘", hex: "#f6eee3" },
  { name: "石墨", hex: "#1c1c1f" },
  { name: "午夜蓝", hex: "#0b1220" },
  { name: "深海", hex: "#06202b" },
  { name: "森林", hex: "#0d1b16" },
  { name: "葡萄酒", hex: "#2a1120" },
  { name: "紫夜", hex: "#140f2e" },
  { name: "炭灰", hex: "#26262b" },
  { name: "咖啡", hex: "#241b12" },
];

/** 卡片底色：比页面略亮（深色系）或略白（浅色系），保证层次分明。 */
export const ADMIN_CARD_COLORS: AdminColorOption[] = [
  { name: "纸白", hex: "#ffffff" },
  { name: "象牙", hex: "#fdfaf5" },
  { name: "浅灰", hex: "#fafafa" },
  { name: "淡蓝", hex: "#f2f7fd" },
  { name: "淡绿", hex: "#f3faf6" },
  { name: "淡紫", hex: "#f7f4ff" },
  { name: "淡粉", hex: "#fdf4f7" },
  { name: "米色", hex: "#fcf8f1" },
  { name: "玄青", hex: "#17171a" },
  { name: "蓝黑", hex: "#111a2b" },
  { name: "青黑", hex: "#0b1f26" },
  { name: "墨绿", hex: "#10231c" },
  { name: "酒红", hex: "#241018" },
  { name: "深紫", hex: "#1a1430" },
  { name: "焦糖", hex: "#211a12" },
  { name: "纯黑", hex: "#0a0a0b" },
];

/** 按钮色：高饱和，浅底深底都能看清。 */
export const ADMIN_ACCENT_COLORS: AdminColorOption[] = [
  { name: "靛蓝", hex: "#6366f1" },
  { name: "蔚蓝", hex: "#0ea5e9" },
  { name: "青碧", hex: "#06b6d4" },
  { name: "翠绿", hex: "#10b981" },
  { name: "苔绿", hex: "#84cc16" },
  { name: "柠檬", hex: "#eab308" },
  { name: "琥珀", hex: "#f59e0b" },
  { name: "橘橙", hex: "#f97316" },
  { name: "珊瑚", hex: "#fb7185" },
  { name: "玫红", hex: "#e11d48" },
  { name: "洋红", hex: "#d946ef" },
  { name: "紫罗兰", hex: "#8b5cf6" },
  { name: "石板灰", hex: "#64748b" },
  { name: "墨黑", hex: "#111827" },
  { name: "褐棕", hex: "#92400e" },
  { name: "孔雀", hex: "#0d9488" },
];

export const ADMIN_COLOR_SLOTS: Record<AdminColorSlot, AdminColorOption[]> = {
  page: ADMIN_PAGE_COLORS,
  card: ADMIN_CARD_COLORS,
  accent: ADMIN_ACCENT_COLORS,
};

/** 一套完整配色：三个色槽都是有效 hex。 */
export type AdminPalette = { page: string; card: string; accent: string };

export type AdminTheme = "light" | "dark";

/** 站点默认配色（「跟随站点」时什么都不输出，这里只用于起手式和预设回退）。 */
export function sitePalette(theme: AdminTheme): AdminPalette {
  return theme === "dark"
    ? { page: "#13181d", card: "#1a2127", accent: "#8cc4e3" }
    : { page: "#f4f6f7", card: "#ffffff", accent: "#1d5f85" };
}

/**
 * 预设方案：每套都有**亮、暗两版**。
 *
 * 明暗和配色是两个互不干扰的选择：换配色不改明暗，切明暗也始终落在同一套配色的
 * 对应版本上（以前一套预设只有一种明暗，切换后就会和右上角的明暗开关打架）。
 */
export type AdminPreset = { name: string; light: AdminPalette; dark: AdminPalette };

export const ADMIN_PRESETS: AdminPreset[] = [
  {
    name: "午夜蓝",
    light: { page: "#eef3fb", card: "#ffffff", accent: "#2563eb" },
    dark: { page: "#0b1220", card: "#131c2e", accent: "#60a5fa" },
  },
  {
    name: "森林",
    light: { page: "#eef6f1", card: "#ffffff", accent: "#047857" },
    dark: { page: "#0d1b16", card: "#132a22", accent: "#34d399" },
  },
  {
    name: "落日",
    light: { page: "#fbf0ea", card: "#fffdfb", accent: "#c2410c" },
    dark: { page: "#1f1210", card: "#2c1b18", accent: "#fb923c" },
  },
  {
    name: "奶油",
    light: { page: "#fbf7ef", card: "#fffdf9", accent: "#a65b06" },
    dark: { page: "#1a1611", card: "#25201a", accent: "#f0b45c" },
  },
  {
    name: "樱花",
    light: { page: "#fdf2f5", card: "#ffffff", accent: "#c72469" },
    dark: { page: "#1d1217", card: "#2a1b22", accent: "#f48fb5" },
  },
  {
    name: "紫罗兰",
    light: { page: "#f4f2ff", card: "#ffffff", accent: "#7c3aed" },
    dark: { page: "#14111f", card: "#1f1a2e", accent: "#b39dfa" },
  },
  {
    name: "极简",
    light: { page: "#f2f2f3", card: "#ffffff", accent: "#111827" },
    dark: { page: "#121213", card: "#1c1c1e", accent: "#e4e4e7" },
  },
];

function samePalette(a: AdminPalette | null, b: AdminPalette | null): boolean {
  if (!a || !b) return a === b;
  return a.page === b.page && a.card === b.card && a.accent === b.accent;
}

/** 当前这套数据对应哪个预设；自动配色 / 旧数据 / 跟随站点都返回 null。 */
export function matchPreset(set: AdminPaletteSet): AdminPreset | null {
  return (
    ADMIN_PRESETS.find(
      (preset) => samePalette(set.light, preset.light) && samePalette(set.dark, preset.dark),
    ) ?? null
  );
}

/** 旧版（只有一套配色）的存储键，只用于迁移读取。 */
export const ADMIN_PALETTE_KEY = "data-insider:admin-palette:v1";

/* -------------------------------------------------------------------------- */
/*  颜色工具（纯函数，方便单测）                                                  */
/* -------------------------------------------------------------------------- */

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** 支持 `#abc` / `#AABBCC`，其余一律返回 null。 */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!HEX_RE.test(raw)) return null;
  const hex = raw.toLowerCase();
  if (hex.length === 4) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  }
  return hex;
}

export function hexToRgb(hex: string): [number, number, number] {
  const safe = normalizeHex(hex) ?? "#000000";
  return [
    Number.parseInt(safe.slice(1, 3), 16),
    Number.parseInt(safe.slice(3, 5), 16),
    Number.parseInt(safe.slice(5, 7), 16),
  ];
}

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

export function rgbToHex(r: number, g: number, b: number): string {
  const hex = (value: number) => clampChannel(value).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/** `weight` 是「第二个颜色的占比」：0 → a，1 → b。 */
export function mixHex(a: string, b: string, weight: number): string {
  const t = Math.max(0, Math.min(1, weight));
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return rgbToHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function srgbChannel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 相对亮度（0 = 纯黑，1 = 纯白）。 */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * srgbChannel(r) + 0.7152 * srgbChannel(g) + 0.0722 * srgbChannel(b);
}

/** WCAG 对比度，1 ~ 21。 */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

export const ADMIN_TEXT_DARK = "#0b0b0d";
export const ADMIN_TEXT_LIGHT = "#f7f7f8";

/**
 * 正文可读的最低对比度。WCAG AA 是 4.5，这里取 4.4 是有意的：
 * 明度中段的色（如靛蓝 #6366f1）无论配黑字还是白字都只能到 ~4.4，
 * 与其为了 0.1 把用户选的颜色改掉，不如承认这条边界。
 */
export const ADMIN_MIN_TEXT_CONTRAST = 4.4;

/** 在给定底色上选正文色：先挑对比更高的那一侧，再在该侧里优先用「柔和的」灰阶。 */
export function readableForeground(background: string): string {
  const preferDark = contrastRatio(background, "#000000") >= contrastRatio(background, "#ffffff");
  const [soft, pure] = preferDark
    ? [ADMIN_TEXT_DARK, "#000000"]
    : [ADMIN_TEXT_LIGHT, "#ffffff"];
  return contrastRatio(background, soft) >= ADMIN_MIN_TEXT_CONTRAST ? soft : pure;
}

/** 按钮上的文字：纯白 / 纯黑，比带灰的色阶更容易过 AA。 */
export function readableAccentForeground(accent: string): string {
  return contrastRatio(accent, "#ffffff") >= contrastRatio(accent, "#000000") ? "#ffffff" : "#000000";
}

/** 底色是否偏暗（用于选语义色与描边强度）。 */
export function isDarkColor(hex: string): boolean {
  return relativeLuminance(hex) < 0.35;
}

/** 次级文字：从前景往底色退，退到刚好不糊（≥ 3:1）为止。 */
function mutedForeground(background: string, foreground: string): string {
  for (const weight of [0.42, 0.34, 0.26, 0.18, 0.1]) {
    const candidate = mixHex(foreground, background, weight);
    if (contrastRatio(candidate, background) >= 3) return candidate;
  }
  return foreground;
}


/* -------------------------------------------------------------------------- */
/*  生成 CSS 变量                                                                */
/* -------------------------------------------------------------------------- */

export type AdminThemeVars = Record<string, string>;

/**
 * 三个色槽 → 后台根节点的内联 CSS 变量。
 * 只输出「面」与「字」，不碰图表、K 线等业务色。
 */
export function buildAdminThemeVars(palette: AdminPalette): AdminThemeVars {
  const pageInput = normalizeHex(palette.page);
  const card = normalizeHex(palette.card);
  const accent = normalizeHex(palette.accent);
  const vars: AdminThemeVars = {};

  if (pageInput && card) {
    // 正文颜色按「卡片」定（绝大多数文字都在卡片里），再把页面底往卡片方向拉，
    // 保证「白页面 + 黑卡片」这种极端组合下，页面上的标题也不会糊成一片。
    const cardFg = readableForeground(card);
    const dark = isDarkColor(card);
    let background = pageInput;
    for (let step = 0; step < 10 && contrastRatio(cardFg, background) < ADMIN_MIN_TEXT_CONTRAST; step += 1) {
      background = mixHex(background, card, 0.2);
    }

    vars["--background"] = background;
    vars["--foreground"] = cardFg;
    vars["--card"] = card;
    vars["--popover"] = card;
    vars["--muted"] = mixHex(card, cardFg, 0.07);
    vars["--muted-foreground"] = mutedForeground(card, cardFg);
    vars["--border"] = mixHex(card, cardFg, 0.14);
    vars["--border-strong"] = mixHex(card, cardFg, 0.28);
    vars["--overlay"] = hexToRgba(cardFg, dark ? 0.06 : 0.04);
    vars["--hover"] = hexToRgba(cardFg, dark ? 0.1 : 0.065);

    // 涨跌语义色跟着明暗走，避免深色底上出现发暗的绿色文字
    vars["--positive-text"] = dark ? "#34dfaa" : "#007544";
    vars["--negative-text"] = dark ? "#ff6b87" : "#bf0024";
    vars["--positive-soft"] = dark ? "rgba(52, 223, 170, 0.14)" : "rgba(0, 191, 111, 0.08)";
    vars["--negative-soft"] = dark ? "rgba(255, 107, 135, 0.14)" : "rgba(255, 45, 85, 0.08)";
  } else if (pageInput) {
    vars["--background"] = pageInput;
    vars["--foreground"] = readableForeground(pageInput);
  } else if (card) {
    vars["--card"] = card;
    vars["--popover"] = card;
  }

  if (accent) {
    const accentFg = readableAccentForeground(accent);
    vars["--accent"] = accent;
    vars["--accent-hover"] = mixHex(accent, accentFg, 0.16);
    vars["--accent-foreground"] = accentFg;
    vars["--accent-soft"] = hexToRgba(accent, 0.14);
    vars["--ring"] = hexToRgba(accent, 0.45);
  }

  return vars;
}

/* -------------------------------------------------------------------------- */
/*  随机配色                                                                    */
/* -------------------------------------------------------------------------- */

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const h = ((hue % 360) + 360) % 360;
  const s = Math.max(0, Math.min(1, saturation));
  const l = Math.max(0, Math.min(1, lightness));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const segment = Math.floor(h / 60) % 6;
  const [r, g, b] =
    segment === 0
      ? [c, x, 0]
      : segment === 1
        ? [x, c, 0]
        : segment === 2
          ? [0, c, x]
          : segment === 3
            ? [0, x, c]
            : segment === 4
              ? [x, 0, c]
              : [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/**
 * 随机配色：不是三团乱色，而是先挑一个「和谐关系」（同类 / 互补 / 三分），
 * 再在这个关系里取底色与按钮色，最后按对比度兜底，保证生成出来能看。
 *
 * 2024-12 调参：之前的浅色只到 L≈0.92–0.98、饱和锁在 0.26 以内，
 * 抽到浅色时页面几乎还是白的 —— 用户会觉得「点了随机但没变」。
 * 现在浅色拉到 L 0.87–0.95 / S 0.22–0.55，深色也拉开层次，
 * 并且强制页面与卡片之间有明显明度差（≥ 4 个百分点），一眼能看出换主题了。
 */
export function randomPalette(random: () => number = Math.random): AdminPalette {
  const pair = randomPalettePair(random);
  return pair.theme === "dark" ? pair.dark : pair.light;
}

/** 一次随机得到的亮 / 暗两套配色 + 建议切到的明暗 */
export interface RandomPalettePair {
  theme: AdminTheme;
  light: AdminPalette;
  dark: AdminPalette;
}

/** 在某个明暗下，按给定的基础色相生成一套「页面 + 卡片 + 按钮」 */
function paletteForTheme(
  theme: AdminTheme,
  baseHue: number,
  accentHue: number,
  random: () => number,
): AdminPalette {
  const dark = theme === "dark";

  // 页面：浅色是「明显的淡彩」，深色是「有色相的暗底」
  // 与卡片刻意留出明度差（浅色 ≥3.5 个百分点、深色 ≥3 个百分点），保证层次一眼可见
  const page = dark
    ? hslToHex(baseHue, 0.28 + random() * 0.34, 0.04 + random() * 0.05)
    : hslToHex(baseHue, 0.22 + random() * 0.33, 0.87 + random() * 0.06);

  // 卡片：比页面更亮/更白，饱和度更低，保证「卡片浮在页面上」的层次
  const card = dark
    ? hslToHex(baseHue, 0.2 + random() * 0.3, 0.12 + random() * 0.06)
    : hslToHex(baseHue, 0.08 + random() * 0.22, 0.965 + random() * 0.025);

  // 按钮：高饱和，浅色底用深一点的色阶、深色底用亮一点的色阶
  let accent = hslToHex(
    accentHue,
    0.62 + random() * 0.33,
    dark ? 0.58 + random() * 0.14 : 0.42 + random() * 0.12,
  );

  // 按钮色与卡片底色至少要有 3:1，否则按钮会「陷」进卡片里
  for (let guard = 0; guard < 12 && contrastRatio(accent, card) < 3; guard += 1) {
    accent = dark ? mixHex(accent, "#ffffff", 0.08) : mixHex(accent, "#000000", 0.08);
  }

  return { page, card, accent };
}

/**
 * 一次生成「同一色系的亮 + 暗两套」配色，并随机决定切到哪一边。
 *
 * 为什么成对生成：界面只留一个「换一套配色」按钮，但如果只存一套，
 * 用户之后再点右上角明暗切换，配色就会配错背景。成对生成后，
 * 手动切明暗也始终有对应对的一版。
 */
export function randomPalettePair(random: () => number = Math.random): RandomPalettePair {
  const baseHue = random() * 360;
  const rule = Math.floor(random() * 3);
  // 0 = 同类色（色相接近，稳）；1 = 互补；2 = 三分（对比最强）
  const accentHue = baseHue + (rule === 0 ? 26 : rule === 1 ? 180 : 120);

  return {
    theme: random() < 0.5 ? "dark" : "light",
    light: paletteForTheme("light", baseHue, accentHue, random),
    dark: paletteForTheme("dark", baseHue, accentHue, random),
  };
}


/* -------------------------------------------------------------------------- */
/*  亮 / 暗两套配色                                                              */
/* -------------------------------------------------------------------------- */

/**
 * 三个色槽在两种明暗下的取法：
 * - `shared`  两边共用的那一套（默认）
 * - `light` / `dark` 只在对应明暗下生效，填了就盖过 `shared`
 *
 * 任一项为 `null` 表示「这一格跟随站点」。
 */
export interface AdminPaletteSet {
  shared: AdminPalette | null;
  light: AdminPalette | null;
  dark: AdminPalette | null;
}

export type AdminPaletteScope = keyof AdminPaletteSet;

export const EMPTY_PALETTE_SET: AdminPaletteSet = { shared: null, light: null, dark: null };

/** 当前明暗下真正生效的配色；`null` = 跟随站点。 */
export function resolvePalette(
  set: AdminPaletteSet | null | undefined,
  theme: AdminTheme,
): AdminPalette | null {
  if (!set) return null;
  return set[theme] ?? set.shared ?? null;
}

/**
 * 真正画到页面上的配色。
 *
 * 旧数据只有一套 `shared`，自带明暗倾向；用户切到另一边时如果照用，
 * 就会出现「选了亮色，页面还是深色」。这种情况回到站点默认。
 */
export function paletteToApply(
  set: AdminPaletteSet | null | undefined,
  theme: AdminTheme,
): AdminPalette | null {
  const palette = resolvePalette(set, theme);
  if (!palette || set?.[theme]) return palette;
  return isDarkColor(palette.card) === (theme === "dark") ? palette : null;
}

/**
 * 面板正在编辑某个作用域时用哪套配色当「底」：
 * 该作用域自己的 → 共用的 → 站点默认。这样第一次调某个色槽不会突然跳色。
 */
export function paletteForScope(
  set: AdminPaletteSet | null | undefined,
  scope: AdminPaletteScope,
  theme: AdminTheme,
): AdminPalette {
  const own = set?.[scope];
  if (own) return own;
  if (set?.shared) return set.shared;
  // 编辑亮/暗作用域时按那个明暗的站点默认打底；编辑「共用」时按当前看到的明暗打底
  return sitePalette(scope === "shared" ? theme : scope);
}

/** 只改一个作用域，另外两个原样保留；传 `null` 即该作用域回到「跟随站点」。 */
export function withPaletteScope(
  set: AdminPaletteSet | null | undefined,
  scope: AdminPaletteScope,
  palette: AdminPalette | null,
): AdminPaletteSet {
  return { ...(set ?? EMPTY_PALETTE_SET), [scope]: palette ? normalizePalette(palette) : null };
}

/** 三个作用域都是「跟随站点」。 */
export function isPaletteSetEmpty(set: AdminPaletteSet): boolean {
  return !set.shared && !set.light && !set.dark;
}

/**
 * 宽松解析：某一格坏掉只丢那一格，不整份作废。
 * 本地缓存与云端数据都走这里（服务端也用同一个函数，避免两边规则漂移）。
 */
export function sanitizeAdminPaletteSet(raw: unknown): AdminPaletteSet {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...EMPTY_PALETTE_SET };
  const source = raw as Record<string, unknown>;
  return {
    shared: normalizePalette(source.shared),
    light: normalizePalette(source.light),
    dark: normalizePalette(source.dark),
  };
}

/* -------------------------------------------------------------------------- */
/*  持久化                                                                      */
/* -------------------------------------------------------------------------- */

type ReadableStorage = { getItem: (key: string) => string | null };
type WritableStorage = {
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
};

/** 三个色槽都合法才算有效配色；缺一个就整体作废，避免出现半套主题。 */
export function normalizePalette(value: unknown): AdminPalette | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const page = normalizeHex(record.page);
  const card = normalizeHex(record.card);
  const accent = normalizeHex(record.accent);
  if (!page || !card || !accent) return null;
  return { page, card, accent };
}

/** v2 存储键：三个作用域 + 变更时间。 */
export const ADMIN_APPEARANCE_KEY = "data-insider:admin-appearance:v2";

/** 本地记录：`updatedAt` 用来和云端比较谁更新（和 `/api/me/settings` 的分区同构）。 */
export interface AdminAppearanceRecord {
  updatedAt: number;
  set: AdminPaletteSet;
}

function readUpdatedAt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/**
 * 读本地偏好。优先 v2；没有 v2 时把旧版的单套配色迁移成 `shared`
 * （`updatedAt` 记 0，云端若有更新的记录会盖过它）。
 */
export function readAdminAppearance(storage?: ReadableStorage | null): AdminAppearanceRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ADMIN_APPEARANCE_KEY);
    // 空串 = 显式清空过，此时不再回看旧键，否则「跟随站点」会被旧配色复活
    if (raw === "") return null;
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
      const record = parsed as Record<string, unknown>;
      return { updatedAt: readUpdatedAt(record.updatedAt), set: sanitizeAdminPaletteSet(record.set) };
    }

    const legacy = storage.getItem(ADMIN_PALETTE_KEY);
    if (!legacy) return null;
    const palette = normalizePalette(JSON.parse(legacy));
    if (!palette) return null;
    return { updatedAt: 0, set: { ...EMPTY_PALETTE_SET, shared: palette } };
  } catch {
    // JSON 损坏 / 隐私模式读取失败 → 当作没设置过
    return null;
  }
}

export function writeAdminAppearance(
  storage: WritableStorage | null | undefined,
  record: AdminAppearanceRecord | null,
): void {
  if (!storage) return;
  try {
    if (!record) {
      storage.setItem(ADMIN_APPEARANCE_KEY, "");
    } else {
      storage.setItem(
        ADMIN_APPEARANCE_KEY,
        JSON.stringify({ updatedAt: readUpdatedAt(record.updatedAt), set: sanitizeAdminPaletteSet(record.set) }),
      );
    }
    // 迁移完成：删掉旧键，否则以后清空 v2 时旧配色又会被读回来
    try {
      storage.removeItem?.(ADMIN_PALETTE_KEY);
    } catch {
      // 只读存储
    }
  } catch {
    // 配额 / 隐私模式写入失败不影响当前会话
  }
}


