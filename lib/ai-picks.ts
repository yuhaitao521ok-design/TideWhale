/**
 * 「AI 选股」的纯逻辑：候选池、因子快照、提示词、模型输出校验。
 *
 * 为什么要把这些放在 lib 而不是路由里：
 *  - 因子计算和输出校验都是纯函数，可以单测（模型返回的脏数据必须被挡在渲染之前）；
 *  - 页面要展示「AI 看到的原始数据」，同一份快照既喂模型也喂表格，口径不会跑偏。
 *
 * 数据来源：`lib/market.ts` 的日线（Yahoo / Nasdaq 兜底），指标复用 `lib/quant.ts`。
 */

import { riskMetrics } from "@/lib/quant";
import { isValidSymbol, type ChartPoint, type RangeKey } from "@/lib/types";

/** 一次分析用多大区间：半年足够算 20/60 日动量，也不会让上游拉太久 */
export const AI_PICKS_RANGE: RangeKey = "6M";

/** 候选池上限（每只都要拉一次日线，太多会拖慢首屏） */
export const AI_PICKS_MAX_CANDIDATES = 24;
/** 最多给几只推荐 */
export const AI_PICKS_MAX_PICKS = 5;
/** 最多给几只「回避」 */
export const AI_PICKS_MAX_AVOID = 3;

/**
 * 默认候选池：高流动性的大盘 / 热门赛道。
 * 只放代码不放公司名 —— 名字由模型按代码自己写，避免长期维护中文名。
 */
export const AI_PICK_UNIVERSE = [
  "NVDA",
  "MSFT",
  "AAPL",
  "GOOGL",
  "AMZN",
  "META",
  "TSLA",
  "AVGO",
  "AMD",
  "NFLX",
  "PLTR",
  "COIN",
  "CRM",
  "ORCL",
  "MU",
  "TSM",
  "UBER",
  "LLY",
  "JPM",
  "V",
  "XOM",
  "COST",
  "SHOP",
  "IBIT",
] as const;

export interface PickFactor {
  symbol: string;
  /** 最新收盘价 */
  last: number | null;
  /** 近 20 / 60 个交易日动量（%） */
  ret20: number | null;
  ret60: number | null;
  /** 年化波动（%） */
  volatility: number | null;
  /** 区间最大回撤（%） */
  maxDrawdown: number | null;
  /** 现价在区间高低点之间的位置（0 = 区间最低，100 = 区间最高） */
  position: number | null;
  /** 参与计算的 K 线根数 */
  samples: number;
}

export interface AiPick {
  symbol: string;
  /** 0–100，模型给的相对吸引力 */
  score: number;
  /** 建议持有周期（模型自由文本，例如「1–3 个月」） */
  horizon: string;
  /** 一句话逻辑 */
  thesis: string;
  catalysts: string[];
  risks: string[];
}

export interface AiAvoid {
  symbol: string;
  reason: string;
}

export interface AiPicksPayload {
  marketView: string;
  picks: AiPick[];
  avoid: AiAvoid[];
}

/** `/api/ai/picks` 的完整返回（页面直接用这个类型） */
export interface AiPicksResponse extends AiPicksPayload {
  /** 喂给模型的因子快照，页面上原样展示，方便核对 */
  factors: PickFactor[];
  provider: string;
  model: string;
  generatedAt: string;
  citations: { title: string; url: string }[];
  /** 命中服务端缓存（同一候选池 10 分钟内不重复调用模型） */
  cached?: boolean;
  stale?: boolean;
}

/**
 * 把一只标的的日线压成一行量化因子。数据不足（< 30 根）返回 null，直接不参与。
 */
export function buildPickFactor(symbol: string, points: ChartPoint[]): PickFactor | null {
  if (points.length < 30) return null;
  const closes = points.map((point) => point.close).filter((value) => value > 0);
  if (closes.length < 30) return null;

  const metrics = riskMetrics(points);
  const last = closes[closes.length - 1];
  const high = Math.max(...closes);
  const low = Math.min(...closes);
  const spread = high - low;

  return {
    symbol,
    last,
    ret20: metrics.momentum.d20,
    ret60: metrics.momentum.d60,
    volatility: metrics.volatility,
    maxDrawdown: metrics.maxDrawdown,
    position: spread > 0 ? ((last - low) / spread) * 100 : null,
    samples: points.length,
  };
}

const fixed = (value: number | null, digits = 1): string =>
  value === null || !Number.isFinite(value) ? "n/a" : value.toFixed(digits);

/** 把因子表拼成给模型看的事实清单（表格比散文更不容易被读错） */
export function formatPickFacts(factors: readonly PickFactor[]): string {
  const header = "symbol | last | ret20% | ret60% | annVol% | maxDD% | rangePos%";
  const rows = factors.map((item) =>
    [
      item.symbol,
      fixed(item.last, 2),
      fixed(item.ret20),
      fixed(item.ret60),
      fixed(item.volatility),
      fixed(item.maxDrawdown),
      fixed(item.position, 0),
    ].join(" | "),
  );
  return [header, ...rows].join("\n");
}

export const AI_PICKS_SYSTEM_PROMPT =
  "你是一名严谨的美股量化研究员。只依据用户给出的因子表做横向比较，不要编造新闻、财报数字或目标价。" +
  "结论要给出可验证的理由，避免空话。只输出 JSON，不要 markdown 代码块，不要额外解释。";

/** 提示词的「要求」部分（和系统提示分开，方便单测断言） */
export function buildPickPrompt(factors: readonly PickFactor[]): string {
  return [
    "下面是同一区间内若干美股标的的量化因子表（ret20/ret60 为 20/60 日动量百分比，annVol 为年化波动，" +
      "maxDD 为区间最大回撤，rangePos 为现价在区间高低点之间的位置）：",
    "",
    formatPickFacts(factors),
    "",
    `请从这些标的中选出最多 ${AI_PICKS_MAX_PICKS} 个当前更值得关注的（必须来自上表，不得新增代码），` +
      `并指出最多 ${AI_PICKS_MAX_AVOID} 个需要回避的（同样必须来自上表）。`,
    "",
    "输出 JSON：",
    '{"marketView":"两三句话的整体判断",',
    `"picks":[{"symbol":"代码","score":0到100的整数,"horizon":"建议持有周期",` +
      `"thesis":"不超过80字的逻辑","catalysts":["最多3条"],"risks":["最多3条"]}],`,
    '"avoid":[{"symbol":"代码","reason":"不超过60字"}]}',
  ].join("\n");
}

const clampText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const textList = (value: unknown, max: number, maxLength: number): string[] =>
  Array.isArray(value)
    ? value
        .map((item) => clampText(item, maxLength))
        .filter(Boolean)
        .slice(0, max)
    : [];

const clampScore = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(100, Math.round(parsed)));
};

/**
 * 校验模型输出：
 *  - 只能出现候选池里的代码（模型偶尔会「顺手」推荐表外的热门股）；
 *  - 分数夹到 0–100，文本截断，去重；
 *  - 一条有效推荐都没有时返回 null，让调用方走降级文案，而不是渲染空壳。
 */
export function parseAiPicks(raw: unknown, candidates: readonly string[]): AiPicksPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as { marketView?: unknown; picks?: unknown; avoid?: unknown };
  const allowed = new Set(candidates.map((symbol) => symbol.toUpperCase()));

  const picks: AiPick[] = [];
  const seen = new Set<string>();
  if (Array.isArray(record.picks)) {
    for (const item of record.picks) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const symbol = clampText(entry.symbol, 12).toUpperCase();
      if (!allowed.has(symbol) || seen.has(symbol)) continue;
      seen.add(symbol);
      picks.push({
        symbol,
        score: clampScore(entry.score),
        horizon: clampText(entry.horizon, 24),
        thesis: clampText(entry.thesis, 160),
        catalysts: textList(entry.catalysts, 3, 80),
        risks: textList(entry.risks, 3, 80),
      });
    }
  }
  if (picks.length === 0) return null;

  const avoid: AiAvoid[] = [];
  if (Array.isArray(record.avoid)) {
    for (const item of record.avoid) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const symbol = clampText(entry.symbol, 12).toUpperCase();
      if (!allowed.has(symbol) || seen.has(symbol)) continue;
      seen.add(symbol);
      avoid.push({ symbol, reason: clampText(entry.reason, 120) });
    }
  }

  return {
    marketView: clampText(record.marketView, 600),
    picks: picks.sort((a, b) => b.score - a.score).slice(0, AI_PICKS_MAX_PICKS),
    avoid: avoid.slice(0, AI_PICKS_MAX_AVOID),
  };
}

/** 缓存 key：候选池内容 + 模型，换池子或换模型都不会命中旧结果 */
export function aiPicksCacheKey(
  candidates: readonly string[],
  provider: string,
  model: string,
): string {
  return `ai-picks:${provider}:${model}:${[...candidates].sort().join(",")}`;
}

/**
 * 合并「默认池 + 用户自定义代码」，去重、校验、截断。
 * 非法代码直接丢弃（不做部分纠正，避免出现用户没输入过的标的）。
 */
export function resolveCandidateSymbols(extra: readonly string[] = []): string[] {
  const output: string[] = [];
  const seen = new Set<string>();
  for (const raw of [...AI_PICK_UNIVERSE, ...extra]) {
    const symbol = String(raw ?? "").trim().toUpperCase();
    if (!symbol || seen.has(symbol) || !isValidSymbol(symbol)) continue;
    seen.add(symbol);
    output.push(symbol);
    if (output.length >= AI_PICKS_MAX_CANDIDATES) break;
  }
  return output;
}
