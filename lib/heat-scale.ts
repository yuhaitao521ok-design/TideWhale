/**
 * 相关性热力图的色阶（只服务「相关性矩阵」这类双极热力图）。
 *
 * 为什么不用 `color-mix(基色 X%, transparent)`：
 * 半透明叠加在卡片底色上会把颜色洗淡，|r| 在 0.2~0.6 这一段几乎分不出深浅；
 * 而且数字只能用深色字，反过来逼着填充必须保持很浅。
 *
 * 这里改成**不透明色阶**，并按 CIE L*（感知亮度）构梯：
 *   1. 每一档先定一个目标 L*，再用 HSL 二分求解色值 —— 所以**档间等距**，
 *      相邻两档的深浅差一样大，|r| 差 0.15 就能一眼看出来；
 *   2. 正负两侧共用同一组目标 L*，只换色相（绿=同涨同跌 / 红=反向），
 *      同 |r| 的红格与绿格看起来一样重，不会一边显眼一边发闷；
 *   3. 文字色在近白 / 近黑之间按 WCAG 对比度挑（取更强那一侧），
 *      深色块自动变白字，数字始终能读。
 */

export type HeatTheme = "light" | "dark";

type Anchor = { at: number; hex: string };

/** |r| 小于这个值就当「几乎不相关」，用中性灰，不涂红绿。 */
export const HEAT_NEUTRAL_CUTOFF = 0.05;

const NEUTRAL: Record<HeatTheme, string> = {
  light: "#f4f5f6",
  dark: "#16171a",
};

/** 各档在 |r| 上的位置（第 0 档是中性，之后越来越强）。 */
const ANCHOR_AT = [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1];

/** 绿 = 正相关，红 = 负相关（与页面文案「绿=同涨同跌，红=反向」一致）。 */
const HUE: Record<"positive" | "negative", number> = { positive: 152, negative: 356 };

/**
 * 每档的目标 L*（0 = 黑，100 = 白）。
 * 亮色主题从接近白卡片的 93 一路压到深色 28；暗色主题从接近暗卡片的 10 提到 68，
 * 两头的色块都能在卡片上「浮」出来。
 */
const LADDER: Record<HeatTheme, number[]> = {
  light: [93, 84, 73, 62, 51, 39, 28],
  dark: [10, 18, 27, 36, 45, 56, 68],
};

/** 每档的饱和度：越强越艳，避免强档看起来发灰。 */
const SATURATION: Record<HeatTheme, number[]> = {
  light: [18, 34, 46, 55, 62, 68, 74],
  dark: [24, 38, 48, 56, 62, 68, 76],
};

/* ------------------------------- 颜色数学 --------------------------------- */

function hexToRgb(hex: string): [number, number, number] {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const part = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

function srgbChannel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 相对亮度（0 = 黑，1 = 白）。 */
export function heatLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * srgbChannel(r) + 0.7152 * srgbChannel(g) + 0.0722 * srgbChannel(b);
}

/** CIE L\* 感知亮度（0 = 黑，100 = 白）—— 保证色阶等距、正负两侧对称。 */
export function heatLightness(hex: string): number {
  const y = heatLuminance(hex);
  const f = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
  return 116 * f - 16;
}

/** WCAG 对比度（1 ~ 21）。 */
export function heatContrast(a: string, b: string): number {
  const la = heatLuminance(a);
  const lb = heatLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** HSL（h: 0~360，s / l: 0~1）→ RGB。 */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const light = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  const segment = Math.floor(hue / 60) % 6;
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
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** 固定色相与饱和度，二分出落在目标 L* 上的色值。 */
function hslAtLightness(hue: number, saturation: number, targetLightness: number): string {
  let lo = 0;
  let hi = 1;
  let best: [number, number, number] = hslToRgb(hue, saturation, 0.5);
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    const rgb = hslToRgb(hue, saturation, mid);
    if (heatLightness(rgbToHex(rgb[0], rgb[1], rgb[2])) < targetLightness) {
      lo = mid;
    } else {
      hi = mid;
      best = rgb;
    }
  }
  return rgbToHex(best[0], best[1], best[2]);
}

/** 两个 hex 按 t（0 → a，1 → b）线性插值。 */
export function heatMix(a: string, b: string, t: number): string {
  const w = Math.max(0, Math.min(1, t));
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return rgbToHex(ar + (br - ar) * w, ag + (bg - ag) * w, ab + (bb - ab) * w);
}

/** 在锚点之间线性插值。 */
export function sampleRamp(anchors: Anchor[], magnitude: number): string {
  const m = Math.max(0, Math.min(1, magnitude));
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const left = anchors[i];
    const right = anchors[i + 1];
    if (m <= right.at) {
      const span = right.at - left.at;
      const t = span <= 0 ? 0 : (m - left.at) / span;
      return heatMix(left.hex, right.hex, t);
    }
  }
  return anchors[anchors.length - 1].hex;
}

/** 按目标 L* 构梯：第 0 档是中性色，其余用 HSL 二分求解。 */
function buildRamp(theme: HeatTheme, sign: "positive" | "negative"): Anchor[] {
  return ANCHOR_AT.map((at, index) => {
    if (index === 0) return { at, hex: NEUTRAL[theme] };
    return {
      at,
      hex: hslAtLightness(HUE[sign], SATURATION[theme][index] / 100, LADDER[theme][index]),
    };
  });
}

const RAMP: Record<HeatTheme, { positive: Anchor[]; negative: Anchor[] }> = {
  light: { positive: buildRamp("light", "positive"), negative: buildRamp("light", "negative") },
  dark: { positive: buildRamp("dark", "positive"), negative: buildRamp("dark", "negative") },
};

/* ------------------------------- 对外接口 --------------------------------- */

export interface HeatColor {
  /** 单元格底色（不透明） */
  background: string;
  /** 单元格文字色（按对比度自动挑） */
  color: string;
}

/** 中性格：样本不足 / 几乎不相关 / 对角线之外的缺值。 */
export function heatNeutral(theme: HeatTheme): HeatColor {
  const background = NEUTRAL[theme];
  return { background, color: heatTextColor(background) };
}

/**
 * 在给定底色上挑对比度更高的文字色。
 *
 * 用纯白 / 纯黑（而不是带灰的色阶）：中亮度底色（Y ≈ 0.18）上
 * 带灰的文字最高只能到 4.44:1，过不了 AA；纯白纯黑是 4.58:1。
 */
export function heatTextColor(background: string): string {
  return heatContrast(background, "#ffffff") >= heatContrast(background, "#000000")
    ? "#ffffff"
    : "#000000";
}

/**
 * 相关系数 → 单元格配色。
 * `null`（样本不足）与 |r| < 0.05 都返回中性色，避免「几乎不相关」也被涂成红绿。
 */
export function correlationHeatColor(value: number | null, theme: HeatTheme): HeatColor {
  if (value === null || !Number.isFinite(value)) return heatNeutral(theme);
  const magnitude = Math.min(1, Math.abs(value));
  if (magnitude < HEAT_NEUTRAL_CUTOFF) return heatNeutral(theme);

  const ramp = RAMP[theme];
  const background = sampleRamp(value >= 0 ? ramp.positive : ramp.negative, magnitude);
  return { background, color: heatTextColor(background) };
}

/**
 * 图例渐变色：负相关（强 → 弱）→ 中性 → 正相关（弱 → 强），
 * 与单元格用的是同一批锚点，图例和格子不会对不上。
 */
export function heatLegendGradient(theme: HeatTheme): string {
  const { positive, negative } = RAMP[theme];
  const steps: string[] = [];
  for (let i = negative.length - 1; i >= 0; i -= 1) {
    const position = ((negative.length - 1 - i) / (negative.length - 1 + positive.length - 1)) * 100;
    steps.push(`${negative[i].hex} ${position.toFixed(1)}%`);
  }
  for (let i = 1; i < positive.length; i += 1) {
    const position =
      ((negative.length - 1 + i) / (negative.length - 1 + positive.length - 1)) * 100;
    steps.push(`${positive[i].hex} ${position.toFixed(1)}%`);
  }
  return `linear-gradient(90deg, ${steps.join(", ")})`;
}
