import type { ChartPoint, IntervalKey } from "@/lib/types";

/** 回测引擎：多策略（见 backtest-catalog）自由组合，全部本地计算。 */

import {
  BASE_STRATEGY_PARAMS,
  FIELD_CONFIG,
  STRATEGIES,
  STRATEGY_MAP,
  type StrategyField,
  type StrategyMeta,
  type StrategyParams,
} from "@/lib/backtest-catalog";
import { barsPerYear } from "@/lib/backtest-frame";

export const STRATEGY_KEYS = STRATEGIES.map((item) => item.key);
export type StrategyKey = string;

/** 多策略联动方式：any = 任一给出买入即持有；all = 全部看多才持有 */
export type CombineMode = "any" | "all";

export { STRATEGIES };

/** 策略 key → 用户改过的参数 */
export type StrategyTuning = Record<string, Partial<StrategyParams>>;

/** 风险控制，对所有策略通用；0 = 关闭 */
export interface RiskSettings {
  /** 比买入价跌这么多就卖出（%） */
  stopLoss: number;
  /** 比买入后的最高价回落这么多就卖出（%） */
  trailingStop: number;
  /** 目标年化波动（%）：近期波动比它大就少买，剩下的留现金；不加杠杆 */
  targetVolatility: number;
}

export type RiskField = keyof RiskSettings;

export const NO_RISK: RiskSettings = { stopLoss: 0, trailingStop: 0, targetVolatility: 0 };

/** `initial` 是打开开关时填入的值，`query` 是分享链接里的参数名 */
export const RISK_CONFIG: Record<
  RiskField,
  { label: string; query: string; initial: number; min: number; max: number; step: number }
> = {
  stopLoss: { label: "止损 %", query: "stop", initial: 8, min: 1, max: 50, step: 0.5 },
  trailingStop: { label: "移动止损 %", query: "trail", initial: 15, min: 1, max: 50, step: 0.5 },
  targetVolatility: { label: "目标波动 %", query: "vol", initial: 15, min: 1, max: 100, step: 1 },
};

export const RISK_FIELDS = Object.keys(RISK_CONFIG) as RiskField[];

/** 从链接读风险控制；没写或无效的视为关闭 */
export function parseRisk(query: URLSearchParams): RiskSettings {
  const risk = { ...NO_RISK };
  for (const field of RISK_FIELDS) {
    const { query: name, min, max } = RISK_CONFIG[field];
    const value = Number.parseFloat(query.get(name) ?? "");
    if (Number.isFinite(value) && value > 0) risk[field] = Math.min(max, Math.max(min, value));
  }
  return risk;
}

/** 计算近期波动用多少根 K 线 */
const VOLATILITY_BARS = 20;

/** 截至 `index` 收盘的近期年化波动（%）；数据不足返回 null */
function recentVolatility(
  points: ChartPoint[],
  index: number,
  periodsPerYear: number,
): number | null {
  if (index < VOLATILITY_BARS) return null;
  const returns: number[] = [];
  for (let cursor = index - VOLATILITY_BARS + 1; cursor <= index; cursor += 1) {
    returns.push(points[cursor].close / points[cursor - 1].close - 1);
  }
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance =
    returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
  const annualised = Math.sqrt(variance * periodsPerYear) * 100;
  return Number.isFinite(annualised) ? annualised : null;
}

export interface BacktestParams {
  /** 启用的策略（至少一个） */
  strategies: StrategyKey[];
  combineMode: CombineMode;
  /** 初始资金（美元） */
  initialCapital: number;
  /** 用户改过的策略参数，按策略分开存；没改的用策略自己的默认值 */
  tuning: StrategyTuning;
  /** 手续费，单位 bp（万分之） */
  feeBps: number;
  risk: RiskSettings;
}

export const DEFAULT_PARAMS: BacktestParams = {
  strategies: ["ma-cross"],
  combineMode: "any",
  initialCapital: 10_000,
  tuning: {},
  feeBps: 5,
  risk: NO_RISK,
};

export interface Trade {
  entryDate: number;
  entryPrice: number;
  exitDate: number;
  exitPrice: number;
  /** 买入股数 */
  shares: number;
  /** 买入时用了多少比例的资金（%） */
  weight: number;
  /** 盈亏金额（已扣买卖两次手续费，含持有期间的分红） */
  pnl: number;
  /** 百分比 */
  pnlPercent: number;
  /** 持有天数（自然日，与所选 K 线周期无关） */
  days: number;
  /** 持有多少根 K 线 */
  bars: number;
  /** 进场策略 key（多策略联动时可能多个） */
  entryKeys: string[];
  /** 出场策略 key（多策略联动时可能多个）；止损离场时为空 */
  exitKeys: string[];
  /** 被哪种止损卖出；策略正常离场为 null */
  stop: "fixed" | "trailing" | null;
  /** 出场原因（语义化文本，已拼装，兼容旧展示） */
  reason: string;
}

/** 回测结束时还没卖出的持仓，按最后一根收盘价估值（未扣卖出手续费） */
export interface OpenPosition {
  entryDate: number;
  entryPrice: number;
  lastDate: number;
  lastPrice: number;
  shares: number;
  /** 买入时用了多少比例的资金（%） */
  weight: number;
  pnl: number;
  pnlPercent: number;
  days: number;
  entryKeys: string[];
}

export interface BacktestResult {
  /** 策略净值（金额） */
  equity: { t: number; value: number }[];
  /** 买入持有净值（金额） */
  benchmark: { t: number; value: number }[];
  /** 标的收盘价（用于叠加价格轴） */
  price: { t: number; value: number }[];
  /** 回撤序列（百分比，<= 0），与净值同长，用于水下图 */
  drawdown: { t: number; value: number }[];
  trades: Trade[];
  openPosition: OpenPosition | null;
  /** 行情带复权价时为 true：策略与买入持有都计入分红（按再投资） */
  dividendsIncluded: boolean;
  stats: {
    initialCapital: number;
    finalValue: number | null;
    profit: number | null;
    totalReturn: number | null;
    benchmarkReturn: number | null;
    cagr: number | null;
    maxDrawdown: number | null;
    /** 最长回撤持续天数（峰值到收复，自然日） */
    maxDrawdownDays: number | null;
    sharpe: number | null;
    /** 只统计已经卖出的交易 */
    winRate: number | null;
    /** 买入次数，包含还没卖出的那一笔 */
    tradeCount: number;
    avgDays: number | null;
    exposure: number | null;
  };
}

/** 某条策略实际使用的参数：通用默认 → 策略默认 → 用户改动 */
export function resolveStrategyParams(
  meta: StrategyMeta,
  params: Pick<BacktestParams, "tuning">,
): StrategyParams {
  const resolved = { ...BASE_STRATEGY_PARAMS, ...meta.defaults };
  const tuned = params.tuning[meta.key];
  if (!tuned) return resolved;
  for (const field of meta.fields) {
    const value = tuned[field];
    if (typeof value === "number" && Number.isFinite(value)) resolved[field] = value;
  }
  return resolved;
}

function clampField(field: StrategyField, value: number): number {
  const { min, max } = FIELD_CONFIG[field];
  return Math.min(max, Math.max(min, value));
}

/** 改一条策略的一个参数；改回默认值时把这条记录去掉 */
export function setStrategyParam(
  tuning: StrategyTuning,
  key: string,
  field: StrategyField,
  value: number,
): StrategyTuning {
  const meta = STRATEGY_MAP[key];
  if (!meta || !meta.fields.includes(field) || !Number.isFinite(value)) return tuning;
  const next = clampField(field, value);
  const tuned = { ...tuning[key] };
  if (next === resolveStrategyParams(meta, { tuning: {} })[field]) delete tuned[field];
  else tuned[field] = next;
  const output = { ...tuning };
  if (Object.keys(tuned).length > 0) output[key] = tuned;
  else delete output[key];
  return output;
}

/** 写进链接：`rsi-reversal.slow:20,macd-cross.fast:8`，只带改过的参数 */
export function serializeTuning(tuning: StrategyTuning, strategies: string[]): string {
  return strategies
    .flatMap((key) =>
      Object.entries(tuning[key] ?? {}).map(([field, value]) => `${key}.${field}:${value}`),
    )
    .join(",");
}

/** 旧链接里所有策略共用一套参数，当时的默认值 */
const LEGACY_DEFAULTS: StrategyParams = {
  fast: 10,
  slow: 30,
  oversold: 30,
  overbought: 70,
  multiplier: 2,
  signal: 9,
  exitLookback: 10,
  threshold: 25,
};

/**
 * 从链接读策略参数。旧链接（`slow=50` 这种共用参数）里和旧默认值不同的，
 * 视为用户当时改过，套用到所选的每条策略。
 */
export function parseTuning(query: URLSearchParams, strategies: string[]): StrategyTuning {
  let tuning: StrategyTuning = {};
  const tune = query.get("tune");
  if (tune !== null) {
    for (const part of tune.split(",")) {
      const match = /^([a-z0-9-]+)\.([a-zA-Z]+):([\d.]+)$/.exec(part);
      if (match) {
        tuning = setStrategyParam(tuning, match[1], match[2] as StrategyField, Number(match[3]));
      }
    }
    return tuning;
  }
  for (const field of Object.keys(FIELD_CONFIG) as StrategyField[]) {
    const value = Number.parseFloat(query.get(field) ?? "");
    if (!Number.isFinite(value) || value === LEGACY_DEFAULTS[field]) continue;
    for (const key of strategies) tuning = setStrategyParam(tuning, key, field, value);
  }
  return tuning;
}

/** 各策略在当前数据上的「看多占比」（帮助理解联动效果与参数是否合理） */
export function computeSignalDuties(
  points: ChartPoint[],
  params: BacktestParams,
): { key: string; label: string; duty: number }[] {
  const enabled = params.strategies.length > 0 ? params.strategies : ["ma-cross"];
  return enabled.flatMap((key) => {
    const meta = STRATEGY_MAP[key];
    if (!meta || points.length === 0) return [];
    const signal = safeSignal(points, meta, params);
    const duty = signal.reduce((sum, value) => sum + value, 0) / signal.length;
    return [{ key: meta.key, label: meta.label, duty }];
  });
}

export interface SignalSeries {
  key: string;
  label: string;
  series: number[];
}

/**
 * 安全包装策略信号：长度对齐 K 线数、取值严格 0/1、异常时退化为全 0。
 * 以后新增策略即使写错也不会把整个回测拖挂。
 */
function safeSignal(
  points: ChartPoint[],
  meta: StrategyMeta,
  params: BacktestParams,
): number[] {
  const length = points.length;
  let raw: number[] = [];
  try {
    raw = meta.signal(points, resolveStrategyParams(meta, params));
  } catch {
    raw = [];
  }
  const output = new Array<number>(length).fill(0);
  for (let index = 0; index < length; index += 1) {
    output[index] = raw[index] === 1 ? 1 : 0;
  }
  return output;
}

/** 每个策略各自的信号序列（用于组合 + 出场归因） */
export function buildSignalMatrix(points: ChartPoint[], params: BacktestParams): SignalSeries[] {
  const enabled = params.strategies.length > 0 ? params.strategies : ["ma-cross"];
  return enabled.flatMap((key) => {
    const meta = STRATEGY_MAP[key];
    if (!meta) return [];
    return [
      {
        key: meta.key,
        label: strategyLabel(meta.key),
        series: safeSignal(points, meta, params),
      },
    ];
  });
}

function combineSignals(
  matrix: SignalSeries[],
  combineMode: CombineMode,
  length: number,
): number[] {
  return Array.from({ length }, (_, index) => {
    if (matrix.length === 0) return 0;
    const on =
      combineMode === "all"
        ? matrix.every((item) => item.series[index] === 1)
        : matrix.some((item) => item.series[index] === 1);
    return on ? 1 : 0;
  });
}

/** 组合策略信号：any = 并集（任一策略看多即持有），all = 交集（全部看多才持有） */
export function buildSignals(points: ChartPoint[], params: BacktestParams): number[] {
  return combineSignals(buildSignalMatrix(points, params), params.combineMode, points.length);
}

/**
 * 归因：某根 K 线的信号变化由哪些策略造成。返回策略 key 列表。
 *  - 单策略：该策略本身
 *  - 出场 + 全部共振：出场时仍看空的策略 = 破坏共振的人
 *  - 出场 + 任一信号：这一根刚刚由多转空的策略 = 直接触发离场的人
 *  - 进场：这一根刚刚由空转多的策略 = 触发进场的人
 */
function attribution(
  matrix: SignalSeries[],
  index: number,
  combineMode: CombineMode,
  direction: "entry" | "exit",
): string[] {
  if (matrix.length === 0) return [];
  if (matrix.length === 1) return [matrix[0].key];

  if (direction === "exit" && combineMode === "all") {
    const bearish = matrix.filter((item) => item.series[index] !== 1).map((item) => item.key);
    return bearish.length > 0 ? bearish : matrix.map((item) => item.key);
  }

  // entry：刚由空转多（0 -> 1）；exit：刚由多转空（1 -> 0）
  const from = direction === "entry" ? 0 : 1;
  const to = direction === "entry" ? 1 : 0;
  const flipped = matrix
    .filter(
      (item) =>
        index > 0 && item.series[index - 1] !== to && item.series[index] === to && item.series[index - 1] === from,
    )
    .map((item) => item.key);
  if (flipped.length > 0) return flipped;
  // 没有策略翻转：止损后买回时，算在正看多的策略头上；其余（数据缺口 / 首根）退化为全部
  if (direction === "entry") {
    const bullish = matrix.filter((item) => item.series[index] === 1).map((item) => item.key);
    if (bullish.length > 0) return bullish;
  }
  return matrix.map((item) => item.key);
}

/** 出场归因（策略 key） */
export function exitAttribution(
  matrix: SignalSeries[],
  index: number,
  combineMode: CombineMode,
): string[] {
  return attribution(matrix, index, combineMode, "exit");
}

/** 进场归因（策略 key） */
export function entryAttribution(
  matrix: SignalSeries[],
  index: number,
  combineMode: CombineMode,
): string[] {
  return attribution(matrix, index, combineMode, "entry");
}

/** 策略 key → 语义文案（进场 / 出场），未知 key 回退到策略名 */
export function strategyEntryText(key: string): string {
  return STRATEGY_MAP[key]?.entryText ?? strategyLabel(key);
}

export function strategyExitText(key: string): string {
  return STRATEGY_MAP[key]?.exitText ?? strategyLabel(key);
}

export function strategyLabel(key: StrategyKey): string {
  return STRATEGY_MAP[key]?.label ?? key;
}

/** 止损离场的文案（渲染时走 t()） */
export function stopText(stop: "fixed" | "trailing"): string {
  return stop === "fixed" ? "触发止损" : "触发移动止损";
}

/** 出场原因展示：最多列 2 个策略，多于 2 个时折叠 */
function formatExitReason(labels: string[]): string {
  if (labels.length === 0) return "策略离场";
  const shown = labels.slice(0, 2).join(" / ");
  const extra = labels.length > 2 ? ` 等${labels.length - 2}项` : "";
  return `${shown}${extra} · 离场`;
}

interface DrawdownInfo {
  /** 回撤百分比序列（<= 0） */
  series: { t: number; value: number }[];
  /** 最长回撤持续天数（峰值 → 收复，自然日；未收复算到最后一根） */
  longestDays: number | null;
}

export function drawdownInfo(points: { t: number; value: number }[]): DrawdownInfo {
  if (points.length < 2) return { series: [], longestDays: null };
  let peak = points[0].value;
  let peakTime = points[0].t;
  let inDrawdown = false;
  let longest = 0;
  const series = points.map((point) => {
    if (point.value >= peak) {
      if (inDrawdown) {
        // 回到前高即算收复（峰值 → 收复当天，含收复日）
        longest = Math.max(longest, Math.round((point.t - peakTime) / 86_400));
        inDrawdown = false;
      }
      peak = point.value;
      peakTime = point.t;
    } else {
      inDrawdown = true;
    }
    const dd = peak > 0 ? (point.value / peak - 1) * 100 : 0;
    return { t: point.t, value: Number(dd.toFixed(3)) };
  });
  if (inDrawdown) {
    // 至今未收复：算到最后一根
    const last = points[points.length - 1];
    longest = Math.max(longest, Math.round((last.t - peakTime) / 86_400));
  }
  return { series, longestDays: longest > 0 ? longest : null };
}

function drawdownOf(values: number[]): number | null {
  if (values.length < 2) return null;
  let peak = values[0];
  let worst = 0;
  for (const value of values) {
    if (value > peak) peak = value;
    if (peak > 0) worst = Math.min(worst, (value / peak - 1) * 100);
  }
  return worst;
}

/**
 * 分红系数：复权价 ÷ 收盘价。相邻两根的比值就是这段时间分红再投资带来的份额增长。
 * 缺复权价的那几根沿用前一个系数；完全没有复权价时全部为 1（不计分红）。
 */
function dividendFactors(points: ChartPoint[]): { factors: number[]; available: boolean } {
  const raw = points.map((point) => {
    const value = point.adjClose;
    return typeof value === "number" && Number.isFinite(value) && value > 0 && point.close > 0
      ? value / point.close
      : null;
  });
  const first = raw.find((value): value is number => value !== null);
  if (first === undefined) return { factors: points.map(() => 1), available: false };
  let current = first;
  const factors = raw.map((value) => {
    if (value !== null) current = value;
    return current;
  });
  return { factors, available: true };
}

/** 含分红的买入持有价格序列（没有复权价时就是收盘价） */
export function totalReturnSeries(points: ChartPoint[]): { t: number; value: number }[] {
  const { factors } = dividendFactors(points);
  return points.map((point, index) => ({ t: point.t, value: point.close * factors[index] }));
}

/**
 * 执行回测：默认全仓进出，买卖各收一次手续费。
 *  - 收盘后才知道信号，所以在**下一根 K 线的开盘价**成交；最后一根的信号没有下一根，不成交
 *  - 分红按再投资计入，成交价仍是当时的真实股价
 *  - 止损在盘中触发：按止损价成交，开盘已经跌破则按开盘价；
 *    之后要等策略给出新的买入信号，或收盘价涨过止损前的最高价，才会重新买入
 *    （长线策略的信号可能几年不断，只等新信号就再也买不回来）
 *  - 移动止损只用**之前**各根的最高价，因为同一根里先涨还是先跌无从得知
 *  - 波动仓位只在买入时定一次，持有期间不调整
 * `interval` 决定年化 / 夏普的换算口径（默认日线）。
 */
export function runBacktest(
  points: ChartPoint[],
  params: BacktestParams,
  interval: IntervalKey = "1d",
): BacktestResult {
  const periodsPerYear = barsPerYear(interval);
  const initial = Math.max(100, params.initialCapital || 10_000);
  const empty: BacktestResult = {
    equity: [],
    benchmark: [],
    price: [],
    drawdown: [],
    trades: [],
    openPosition: null,
    dividendsIncluded: false,
    stats: {
      initialCapital: initial,
      finalValue: null,
      profit: null,
      totalReturn: null,
      benchmarkReturn: null,
      cagr: null,
      maxDrawdown: null,
      maxDrawdownDays: null,
      sharpe: null,
      winRate: null,
      tradeCount: 0,
      avgDays: null,
      exposure: null,
    },
  };
  if (points.length < 30) return empty;

  const fee = Math.max(0, params.feeBps) / 10_000;
  const matrix = buildSignalMatrix(points, params);
  const signals = combineSignals(matrix, params.combineMode, points.length);
  const dividends = dividendFactors(points);

  const risk = params.risk;

  let cash = initial;
  let shares = 0;
  /** 买入时的股数（之后分红再投资会让 shares 变多） */
  let boughtShares = 0;
  /** 买入花掉的全部资金，含手续费 */
  let entryCost = 0;
  let entryPrice = 0;
  let entryDate = 0;
  let entryIndex = 0;
  let entryWeight = 1;
  /** 买入以来的最高价（不含当前这根） */
  let peakPrice = 0;
  /** 被止损后先不买回，记下止损前的最高价；null = 没有这个限制 */
  let stoppedPeak: number | null = null;
  let entryAttributionKeys: string[] = [];
  let heldDays = 0;
  const equitySeries: { t: number; value: number }[] = [];
  const priceSeries: { t: number; value: number }[] = [];
  const trades: Trade[] = [];
  const dailyReturns: number[] = [];
  let previousEquity = initial;

  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    // 上一根收盘给出的信号，在这一根开盘执行
    const signal = index > 0 ? signals[index - 1] : 0;
    const fill = point.open !== null && point.open > 0 ? point.open : point.close;

    if (shares > 0) shares *= dividends.factors[index] / dividends.factors[index - 1];

    const sell = (price: number, exitKeys: string[], stop: Trade["stop"]) => {
      const proceeds = shares * price * (1 - fee);
      const pnl = proceeds - entryCost;
      cash += proceeds;
      shares = 0;
      trades.push({
        entryDate,
        entryPrice,
        exitDate: point.t,
        exitPrice: price,
        shares: Number(boughtShares.toFixed(4)),
        weight: entryWeight * 100,
        pnl: Number(pnl.toFixed(2)),
        pnlPercent: (pnl / entryCost) * 100,
        days: Math.max(1, Math.round((point.t - entryDate) / 86_400)),
        bars: index - entryIndex,
        entryKeys: entryAttributionKeys,
        exitKeys,
        stop,
        reason:
          stop === null
            ? formatExitReason(exitKeys.map(strategyExitText))
            : stopText(stop),
      });
    };

    if (signal === 0 || (stoppedPeak !== null && points[index - 1].close > stoppedPeak)) {
      stoppedPeak = null;
    }
    if (signal === 1 && shares === 0 && stoppedPeak === null) {
      const volatility =
        risk.targetVolatility > 0 ? recentVolatility(points, index - 1, periodsPerYear) : null;
      entryWeight =
        volatility !== null && volatility > 0 ? Math.min(1, risk.targetVolatility / volatility) : 1;
      entryCost = cash * entryWeight;
      shares = (entryCost * (1 - fee)) / fill;
      boughtShares = shares;
      cash -= entryCost;
      entryPrice = fill;
      peakPrice = fill;
      entryDate = point.t;
      entryIndex = index;
      entryAttributionKeys = entryAttribution(matrix, index - 1, params.combineMode);
    } else if (signal === 0 && shares > 0) {
      sell(fill, exitAttribution(matrix, index - 1, params.combineMode), null);
    }

    if (shares > 0) {
      heldDays += 1;
      const fixedStop = risk.stopLoss > 0 ? entryPrice * (1 - risk.stopLoss / 100) : 0;
      const trailingStop = risk.trailingStop > 0 ? peakPrice * (1 - risk.trailingStop / 100) : 0;
      const stopPrice = Math.max(fixedStop, trailingStop);
      if (stopPrice > 0 && Math.min(point.low ?? point.close, point.close) <= stopPrice) {
        sell(Math.min(fill, stopPrice), [], trailingStop > fixedStop ? "trailing" : "fixed");
        stoppedPeak = peakPrice;
      } else {
        peakPrice = Math.max(peakPrice, point.high ?? point.close);
      }
    }
    const equity = cash + shares * point.close;
    equitySeries.push({ t: point.t, value: Number(equity.toFixed(2)) });
    priceSeries.push({ t: point.t, value: point.close });
    if (index > 0) dailyReturns.push(previousEquity > 0 ? equity / previousEquity - 1 : 0);
    previousEquity = equity;
  }

  const holdSeries = totalReturnSeries(points);
  const benchmark = holdSeries.map((point) => ({
    t: point.t,
    value: Number((initial * (point.value / holdSeries[0].value)).toFixed(2)),
  }));

  const last = points[points.length - 1];
  let openPosition: OpenPosition | null = null;
  if (shares > 0) {
    const pnl = shares * last.close - entryCost;
    openPosition = {
      entryDate,
      entryPrice,
      lastDate: last.t,
      lastPrice: last.close,
      shares: Number(boughtShares.toFixed(4)),
      weight: entryWeight * 100,
      pnl: Number(pnl.toFixed(2)),
      pnlPercent: (pnl / entryCost) * 100,
      days: Math.max(0, Math.round((last.t - entryDate) / 86_400)),
      entryKeys: entryAttributionKeys,
    };
  }

  const finalValue = equitySeries[equitySeries.length - 1]?.value ?? initial;
  const profit = finalValue - initial;
  const totalReturn = (finalValue / initial - 1) * 100;
  const benchmarkReturn = (holdSeries[holdSeries.length - 1].value / holdSeries[0].value - 1) * 100;
  const years = points.length / periodsPerYear;
  const cagr = years > 0 && finalValue > 0 ? ((finalValue / initial) ** (1 / years) - 1) * 100 : null;

  const mean = dailyReturns.reduce((sum, value) => sum + value, 0) / Math.max(1, dailyReturns.length);
  const variance =
    dailyReturns.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    Math.max(1, dailyReturns.length - 1);
  const std = Math.sqrt(variance);
  const sharpe = std > 0 ? (mean / std) * Math.sqrt(periodsPerYear) : null;
  const wins = trades.filter((trade) => trade.pnl > 0).length;
  const dd = drawdownInfo(equitySeries);

  return {
    equity: equitySeries,
    benchmark,
    price: priceSeries,
    drawdown: dd.series,
    trades,
    openPosition,
    dividendsIncluded: dividends.available,
    stats: {
      initialCapital: initial,
      finalValue,
      profit,
      totalReturn,
      benchmarkReturn,
      cagr,
      maxDrawdown: drawdownOf(equitySeries.map((item) => item.value)),
      maxDrawdownDays: dd.longestDays,
      sharpe,
      winRate: trades.length > 0 ? (wins / trades.length) * 100 : null,
      tradeCount: trades.length + (openPosition ? 1 : 0),
      avgDays:
        trades.length > 0 ? trades.reduce((sum, trade) => sum + trade.days, 0) / trades.length : null,
      exposure: (heldDays / points.length) * 100,
    },
  };
}
