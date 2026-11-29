import { createContext, useContext } from "react";

import {
  CONTENT_CONS_EN,
  CONTENT_CONS_HANT,
  CONTENT_EN,
  CONTENT_HANT,
  CONTENT_PROS_EN,
  CONTENT_PROS_HANT,
  CONTENT_SUMMARY_EN,
  CONTENT_SUMMARY_HANT,
} from "@/lib/i18n-content";
import { UI_EN, UI_ZH_HANT } from "@/lib/i18n-messages";

/** 词典实体在 lib/i18n-messages.ts（本文件只管解析 / 回退 / React 上下文）。 */
const ZH_HANT = UI_ZH_HANT;
const EN = UI_EN;

/**
 * 轻量 i18n：以中文原文为 key。
 *  - 组件里直接 `t("自选股")`
 *  - 缺翻译时回退中文（不会出现空白或 key 泄漏）
 *  - 繁体 / 英文词典按需扩展
 */

export const LOCALES = ["zh-Hans", "zh-Hant", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_META: Record<Locale, { label: string; short: string; htmlLang: string }> = {
  "zh-Hans": { label: "简体中文", short: "简", htmlLang: "zh-Hans" },
  "zh-Hant": { label: "繁體中文", short: "繁", htmlLang: "zh-Hant" },
  en: { label: "English", short: "EN", htmlLang: "en" },
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** 繁体词典（key 为简体原文） */

const DICTIONARIES: Record<Locale, Record<string, string>> = {
  "zh-Hans": {},
  "zh-Hant": ZH_HANT,
  en: EN,
};

/**
 * 短语级替换：用于「62.1 偏强」「78% 上轨附近」这种带数字的拼接文案。
 * 精确 key 未命中时，依次替换这些片段。
 */
const PHRASES: { zh: string; hant: string; en: string }[] = [
  { zh: "多头排列", hant: "多頭排列", en: "bullish alignment" },
  { zh: "空头排列", hant: "空頭排列", en: "bearish alignment" },
  { zh: "价格在 MA20 上方", hant: "價格在 MA20 上方", en: "price above MA20" },
  { zh: "价格在 MA20 下方", hant: "價格在 MA20 下方", en: "price below MA20" },
  { zh: "超买", hant: "超買", en: "overbought" },
  { zh: "超卖", hant: "超賣", en: "oversold" },
  { zh: "偏强", hant: "偏強", en: "strong" },
  { zh: "偏弱", hant: "偏弱", en: "weak" },
  { zh: "中性", hant: "中性", en: "neutral" },
  { zh: "上轨附近", hant: "上軌附近", en: "near upper band" },
  { zh: "中轨上方", hant: "中軌上方", en: "above midline" },
  { zh: "中轨下方", hant: "中軌下方", en: "below midline" },
  { zh: "下轨附近", hant: "下軌附近", en: "near lower band" },
  { zh: "放量", hant: "放量", en: "high volume" },
  { zh: "缩量", hant: "縮量", en: "low volume" },
  { zh: "量能平稳", hant: "量能平穩", en: "steady volume" },
  { zh: "连涨", hant: "連漲", en: "up streak" },
  { zh: "连跌", hant: "連跌", en: "down streak" },
  { zh: "日均量", hant: "日均量", en: "avg volume" },
  { zh: "带宽", hant: "帶寬", en: "bandwidth" },
  { zh: "距高", hant: "距高", en: "from high" },
  { zh: "距低", hant: "距低", en: "from low" },
  { zh: "近 14 根平均真实波幅（占价格）", hant: "近 14 根平均真實波幅（佔價格）", en: "average true range over 14 bars (% of price)" },
  { zh: "≥70，注意回调风险", hant: "≥70，注意回調風險", en: "≥70, watch for a pullback" },
  { zh: "≤30，关注反弹", hant: "≤30，關注反彈", en: "≤30, watch for a rebound" },
  { zh: "40–70 为常态区间", hant: "40–70 為常態區間", en: "40–70 is the normal zone" },
  { zh: "短期动能偏强", hant: "短期動能偏強", en: "short-term momentum strong" },
  { zh: "短期动能偏弱", hant: "短期動能偏弱", en: "short-term momentum weak" },
  { zh: "（MA60 需要更多数据点）", hant: "（MA60 需要更多資料點）", en: "(MA60 needs more data)" },
  { zh: "（越宽波动越大）", hant: "（越寬波動越大）", en: "(wider = more volatile)" },
  { zh: "主图叠加", hant: "主圖疊加", en: "overlay" },
  { zh: "副图", hant: "副圖", en: "subchart" },
  { zh: "当前周期仅", hant: "目前週期僅", en: "Only" },
  { zh: "个数据点，", hant: "個資料點，", en: "data points in this range; " },
  { zh: "数据点才能完整计算。", hant: "資料點才能完整計算。", en: "data points to compute." },
  { zh: "52 周低", hant: "52 週低", en: "52W low" },
  { zh: "52 周高", hant: "52 週高", en: "52W high" },
  { zh: "现价距高", hant: "現價距高", en: "From 52W high" },
  { zh: "切换到", hant: "切換到", en: "Switch to" },
  { zh: "已启用", hant: "已啟用", en: "enabled" },
  { zh: "默认", hant: "預設", en: "defaults" },
  { zh: "第", hant: "第", en: "Period" },
  { zh: "条周期", hant: "條週期", en: "" },
  { zh: "快线周期", hant: "快線週期", en: "Fast period" },
  { zh: "中线周期", hant: "中線週期", en: "Mid period" },
  { zh: "慢线周期", hant: "慢線週期", en: "Slow period" },
  { zh: "周期", hant: "週期", en: "Period" },
  { zh: "信号周期", hant: "信號週期", en: "Signal period" },
  { zh: "标准差倍数", hant: "標準差倍數", en: "Std-dev multiplier" },
  { zh: "超买阈值", hant: "超買閾值", en: "Overbought" },
  { zh: "超卖阈值", hant: "超賣閾值", en: "Oversold" },
  { zh: " 需 ", hant: " 需 ", en: " needs " },
  { zh: "、", hant: "、", en: ", " },
  { zh: " 个", hant: " 個", en: " " },
];

/** 简单移动平均线（3 条），判断趋势方向与支撑压力 等描述也走短语表 */
const DESCRIPTIONS: { zh: string; hant: string; en: string }[] = [
  {
    zh: "简单移动平均线，可自定义 1–6 条（自动按周期排序）",
    hant: "簡單移動平均線，可自訂 1–6 條（自動按週期排序）",
    en: "Simple moving averages, 1–6 lines (auto sorted)",
  },
  {
    zh: "指数移动平均线，可自定义 1–6 条（虚线，对近期更敏感）",
    hant: "指數移動平均線，可自訂 1–6 條（虛線，對近期更敏感）",
    en: "Exponential moving averages, 1–6 dashed lines",
  },
  {
    zh: "指数平滑异同平均线，判断趋势与动量",
    hant: "指數平滑異同平均線，判斷趨勢與動量",
    en: "MACD: trend and momentum",
  },
  {
    zh: "相对强弱指标，衡量超买超卖（0–100）",
    hant: "相對強弱指標，衡量超買超賣（0–100）",
    en: "RSI: overbought / oversold (0–100)",
  },
  {
    zh: "布林带，用均线与标准差描述波动区间",
    hant: "布林帶，用均線與標準差描述波動區間",
    en: "Bollinger Bands: volatility around a moving average",
  },
];

/** 当前语言的词表命中（不含短语替换）；没有则 null。 */
function lookupCurrent(text: string, locale: Locale): string | null {
  const exact = DICTIONARIES[locale]?.[text];
  if (exact) return exact;

  const content =
    locale === "zh-Hant"
      ? (CONTENT_HANT[text] ??
        CONTENT_SUMMARY_HANT[text] ??
        CONTENT_PROS_HANT[text] ??
        CONTENT_CONS_HANT[text])
      : (CONTENT_EN[text] ??
        CONTENT_SUMMARY_EN[text] ??
        CONTENT_PROS_EN[text] ??
        CONTENT_CONS_EN[text]);
  return content ?? null;
}

/**
 * 回退顺序：当前语言 → English → null（调用方最后回退到中文原文）。
 * 只用于词表/长文命中，不做短语替换，避免把中文标点换成英文。
 */
export function pickTranslation(
  current: string | null | undefined,
  english: string | null | undefined,
): string | null {
  return current || english || null;
}

export function translate(text: string, locale: Locale): string {
  if (!text) return text;
  if (locale === "zh-Hans") return text;

  const direct = pickTranslation(
    lookupCurrent(text, locale),
    locale === "en" ? null : lookupCurrent(text, "en"),
  );
  if (direct) return direct;

  let output = text;
  for (const item of [...PHRASES, ...DESCRIPTIONS]) {
    const target = locale === "zh-Hant" ? item.hant : item.en;
    if (output.includes(item.zh)) output = output.split(item.zh).join(target);
  }
  return output;
}


export interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (text: string) => string;
}

export const I18nContext = createContext<I18nContextValue>({
  locale: "zh-Hans",
  setLocale: () => {},
  t: (text) => text,
});

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
