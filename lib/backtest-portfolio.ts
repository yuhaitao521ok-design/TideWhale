/**
 * 整组（组合）层面的回测分析。
 *
 * 单只结果只能给出「平均」和「仓位加权收益」，做不出**组合净值**——
 * 而组合净值才决定真实的最大回撤、波动、夏普，以及「分散化到底省了多少波动」。
 *
 * 这里把每只标的的归一化净值曲线按仓位合成一条组合曲线：
 *  - 每个交易日的组合收益 = Σ(仓位 × 当日策略收益)，未分配部分是现金（收益 0）；
 *  - 隐含「每日再平衡到目标仓位」的假设（与多数组合回测口径一致，页面已注明）；
 *  - 基准同理：Σ(仓位 × 当日买入持有收益)。
 *
 * 输出净值 / 回撤序列 + 一组整体指标 + 每只标的的贡献 + 分散化对比。
 */

import type { BatchBacktestRow, BatchCurvePoint } from "@/lib/backtest-batch";
import { toMillis } from "@/lib/backtest-batch";
import { barsPerYear } from "@/lib/backtest-frame";
import type { IntervalKey } from "@/lib/types";

/** 样本 ≥ 这个交易日数的配对才计入平均相关性（与相关性矩阵一致） */
export const MIN_CORRELATION_SAMPLES = 20;

export interface PortfolioPoint {
  t: number;
  /** 组合净值（1 = 初始） */
  equity: number;
  /** 同仓位买入持有净值（1 = 初始） */
  benchmark: number;
  /** 回撤（%，≤ 0） */
  drawdown: number;
}

export interface PortfolioContribution {
  symbol: string;
  weight: number;
  /** 该标的策略收益（%） */
  returnPct: number | null;
  /** 对组合总收益的贡献（百分点）= 仓位 × 收益 */
  contribution: number | null;
}

export interface PortfolioMetrics {
  /** 区间总收益（%） */
  totalReturn: number;
  /** 同仓位买入持有收益（%） */
  benchmarkReturn: number;
  /** 超额（百分点） */
  excessReturn: number;
  /** 年化收益（%） */
  cagr: number | null;
  /** 年化波动（%） */
  volatility: number | null;
  /** 夏普（无风险利率 0） */
  sharpe: number | null;
  /** 最大回撤（%，≤ 0） */
  maxDrawdown: number;
  /** 上涨的 K 线占比（%），日线时就是日胜率 */
  winRate: number | null;
  /** K 线根数，日线时就是交易日数 */
  days: number;
}

export interface PortfolioDiversification {
  /** 组合年化波动（%） */
  portfolioVolatility: number;
  /** 按仓位加权的单只年化波动（%） */
  weightedVolatility: number;
  /** 波动被摊薄的比例（%，正数表示分散化有效） */
  reduction: number;
  /** 池内平均两两相关性（样本 ≥ 20 日才计入） */
  averageCorrelation: number | null;
}

export interface BatchPortfolio {
  /** 仓位合计（%），未分配部分按现金处理 */
  invested: number;
  cash: number;
  points: PortfolioPoint[];
  metrics: PortfolioMetrics;
  contributions: PortfolioContribution[];
  diversification: PortfolioDiversification | null;
  /** 参与合成的标的数 */
  symbols: number;
}

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  const variance =
    values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/** 皮尔逊相关系数（样本不足返回 null） */
export function pearson(a: number[], b: number[]): number | null {
  if (a.length !== b.length || a.length < 3) return null;
  const meanA = mean(a);
  const meanB = mean(b);
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let index = 0; index < a.length; index += 1) {
    const da = a[index] - meanA;
    const db = b[index] - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  if (varA <= 0 || varB <= 0) return null;
  return cov / Math.sqrt(varA * varB);
}

/**
 * 一根 K 线属于哪个时间段。不同数据源给同一天 / 同一周的时间戳不一样
 * （Yahoo 是开盘时刻，Nasdaq 是午夜），按时间段对齐才能把它们的收益放在一起。
 */
function periodOf(t: number, interval: IntervalKey): number {
  const day = Math.floor(t / 86_400_000);
  if (interval === "1d") return day;
  if (interval === "1wk") return Math.floor((day + 3) / 7); // 1970-01-01 是周四，+3 让每周从周一开始
  if (interval === "1mo") {
    const date = new Date(t);
    return date.getUTCFullYear() * 12 + date.getUTCMonth();
  }
  return t;
}

/** 同一时间段出现多根（例如本周还没走完的那根）时，只留最后一根 */
function alignCurve(curve: BatchCurvePoint[], interval: IntervalKey) {
  const byPeriod = new Map<number, { t: number; time: number; s: number; b: number }>();
  for (const point of curve) {
    // 防御式归一：即使传进来的是秒级时间戳，这里也统一成毫秒
    const time = toMillis(point.t);
    const t = periodOf(time, interval);
    byPeriod.set(t, { t, time, s: point.s, b: point.b });
  }
  return [...byPeriod.values()];
}

/** 把净值曲线拆成「时间 → 日收益」映射 */
function dailyReturns(curve: { t: number; value: number }[]): Map<number, number> {
  const out = new Map<number, number>();
  for (let index = 1; index < curve.length; index += 1) {
    const previous = curve[index - 1].value;
    if (!(previous > 0)) continue;
    out.set(curve[index].t, curve[index].value / previous - 1);
  }
  return out;
}

/**
 * 合成组合曲线并算出整体指标。
 * 没有任何「带曲线且有仓位」的标的时返回 null（此时表格照旧显示单只结果）。
 */
export function buildBatchPortfolio(
  rows: BatchBacktestRow[],
  interval: IntervalKey = "1d",
): BatchPortfolio | null {
  const periodsPerYear = barsPerYear(interval);
  const usable = rows.filter(
    (row) =>
      !row.error && (row.curve?.length ?? 0) > 1 && Number.isFinite(row.weight) && row.weight > 0,
  );
  if (usable.length === 0) return null;

  const investedRaw = usable.reduce((sum, row) => sum + row.weight, 0);
  const invested = round(Math.min(100, investedRaw), 1);
  const cash = round(100 - invested, 1);

  // 每只标的的日收益映射（策略 / 买入持有）
  const entries = usable.map((row) => {
    const curve = alignCurve(row.curve ?? [], interval);
    const strategyCurve = curve.map((point) => ({ t: point.t, value: point.s }));
    const benchmarkCurve = curve.map((point) => ({ t: point.t, value: point.b }));
    const strategy = dailyReturns(strategyCurve);
    const benchmark = dailyReturns(benchmarkCurve);
    const returns = [...strategy.values()];
    return {
      row,
      curve,
      weight: row.weight / 100,
      strategy,
      benchmark,
      volatility: returns.length > 1 ? stdDev(returns) * Math.sqrt(periodsPerYear) * 100 : null,
    };
  });

  // 时间轴：所有标的出现过的交易日（升序）
  const stamps = new Map<number, number>();
  for (const entry of entries) {
    for (const point of entry.curve) {
      stamps.set(point.t, Math.max(stamps.get(point.t) ?? 0, point.time));
    }
  }
  const timeline = [...stamps.keys()].sort((a, b) => a - b);
  if (timeline.length < 2) return null;

  const points: PortfolioPoint[] = [];
  const portfolioReturns: number[] = [];
  let equity = 1;
  let benchmark = 1;
  let peak = 1;

  for (let index = 0; index < timeline.length; index += 1) {
    const t = timeline[index];
    let portfolioReturn = 0;
    let benchmarkReturn = 0;
    for (const entry of entries) {
      const strategyReturn = entry.strategy.get(t);
      if (strategyReturn !== undefined) portfolioReturn += entry.weight * strategyReturn;
      const benchReturn = entry.benchmark.get(t);
      if (benchReturn !== undefined) benchmarkReturn += entry.weight * benchReturn;
    }
    // 第一个时间点没有前一日，不算收益（否则会往波动里塞一个假的 0）
    if (index > 0) portfolioReturns.push(portfolioReturn);
    equity *= 1 + portfolioReturn;
    benchmark *= 1 + benchmarkReturn;
    peak = Math.max(peak, equity);
    points.push({
      t: stamps.get(t) ?? 0,
      equity: round(equity, 6),
      benchmark: round(benchmark, 6),
      drawdown: round((equity / peak - 1) * 100, 4),
    });
  }

  const totalReturn = round((equity - 1) * 100, 2);
  const benchmarkTotal = round((benchmark - 1) * 100, 2);
  const days = timeline.length;
  // 曲线时间戳已统一成毫秒；用「至少 1 天」兜住单点区间，避免 1/年数 爆掉
  const spanDays = Math.max(
    1,
    (points[days - 1].t - points[0].t) / 86_400_000,
  );
  const years = Math.max(spanDays / 365.25, 1 / 365.25);
  const rawCagr = equity > 0 ? (equity ** (1 / years) - 1) * 100 : null;
  // 护栏：年化只可能在 ±10000% 以内，超出就是时间轴 / 净值异常，显示 -- 而不是天文数字
  const cagr =
    rawCagr !== null && Number.isFinite(rawCagr) && Math.abs(rawCagr) <= 10_000
      ? round(rawCagr, 2)
      : null;
  const volatility =
    portfolioReturns.length > 1
      ? round(stdDev(portfolioReturns) * Math.sqrt(periodsPerYear) * 100, 2)
      : null;
  const dailyVol = stdDev(portfolioReturns);
  const sharpe =
    dailyVol > 0
      ? round((mean(portfolioReturns) * periodsPerYear) / (dailyVol * Math.sqrt(periodsPerYear)), 2)
      : null;
  const maxDrawdown = round(
    points.reduce((worst, point) => Math.min(worst, point.drawdown), 0),
    2,
  );
  const winRate =
    portfolioReturns.length > 0
      ? round(
          (portfolioReturns.filter((value) => value > 0).length / portfolioReturns.length) * 100,
          1,
        )
      : null;

  const contributions: PortfolioContribution[] = entries.map((entry) => {
    const curve = entry.row.curve ?? [];
    const last = curve[curve.length - 1]?.s ?? null;
    const returnPct = last === null ? null : round((last - 1) * 100, 2);
    return {
      symbol: entry.row.symbol,
      weight: entry.row.weight,
      returnPct,
      contribution: returnPct === null ? null : round((entry.row.weight / 100) * returnPct, 2),
    };
  });

  // 分散化：组合波动 vs 按仓位加权的单只波动；再给一个池内平均相关性
  const weightedVolatility = entries.reduce(
    (sum, entry) => sum + entry.weight * (entry.volatility ?? 0),
    0,
  );
  let diversification: PortfolioDiversification | null = null;
  if (volatility !== null && weightedVolatility > 1e-9) {
    const correlations: number[] = [];
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const left = entries[i].strategy;
        const right = entries[j].strategy;
        const common = [...left.keys()].filter((t) => right.has(t));
        if (common.length < MIN_CORRELATION_SAMPLES) continue;
        common.sort((a, b) => a - b);
        const value = pearson(
          common.map((t) => left.get(t) ?? 0),
          common.map((t) => right.get(t) ?? 0),
        );
        if (value !== null) correlations.push(value);
      }
    }
    diversification = {
      portfolioVolatility: volatility,
      weightedVolatility: round(weightedVolatility, 2),
      reduction: round(((weightedVolatility - volatility) / weightedVolatility) * 100, 1),
      averageCorrelation: correlations.length > 0 ? round(mean(correlations), 3) : null,
    };
  }

  return {
    invested,
    cash,
    points,
    metrics: {
      totalReturn,
      benchmarkReturn: benchmarkTotal,
      excessReturn: round(totalReturn - benchmarkTotal, 2),
      cagr,
      volatility,
      sharpe,
      maxDrawdown,
      winRate,
      days,
    },
    contributions: contributions.sort(
      (a, b) => (b.contribution ?? Number.NEGATIVE_INFINITY) - (a.contribution ?? Number.NEGATIVE_INFINITY),
    ),
    diversification,
    symbols: entries.length,
  };
}
