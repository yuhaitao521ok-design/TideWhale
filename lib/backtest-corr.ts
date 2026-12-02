/**
 * 单只股票 × 全部策略的「收益相关性矩阵」。
 *
 * 为什么放在回测页而不是研究页：
 *  - 只有回测引擎能产出「策略净值」——研究页只有行情指标，没有信号 / 手续费口径；
 *  - 行情点已经在页面上（`points`），矩阵是纯本地计算，不额外发请求；
 *  - 用户「点一只股票」的动作本来就在这里（批量结果点行 = 切换当前标的）。
 *
 * 口径：
 *  - 每个策略都用**同一份行情点 + 同一套其它参数**单独跑一遍（只替换 `strategies: [key]`），
 *    所以差异只来自策略本身，不来自参数漂移；
 *  - 相关性算的是**净值日收益**的皮尔逊系数，按 UTC 交易日对齐（复用 lib/quant）；
 *  - 「买入持有」也作为一条序列参与，方便直接看出「这个策略是不是只是另一种持股」。
 */

import { STRATEGIES } from "@/lib/backtest-catalog";
import { runBacktest, type BacktestParams } from "@/lib/backtest";
import { MIN_BACKTEST_BARS } from "@/lib/backtest-frame";
import {
  alignReturns,
  correlation,
  fisherAverageCorrelation,
  seriateCorrelation,
  timedReturns,
  type TimedReturn,
} from "@/lib/quant";
import type { ChartPoint, IntervalKey } from "@/lib/types";

/** 买入持有的伪策略 key（不会与真实策略冲突） */
export const BUY_HOLD_KEY = "buy-hold";

/**
 * 配对样本下限：共同交易日少于这个数就不算相关性。
 * 与研究页的相关性矩阵保持一致，避免同名词条口径不一。
 */
export const MIN_CORR_SAMPLES = 20;

export interface StrategyCorrEntry {
  key: string;
  /** 中文标签（渲染时走 t()） */
  label: string;
  /** 净值日收益，带时间戳，用于两两对齐 */
  timed: TimedReturn[];
  /** 区间总收益（%），方便在行标题里对照 */
  totalReturn: number | null;
  tradeCount: number;
  /** 区间内是否有过交易；全程空仓时收益恒为 0，相关性无意义 */
  active: boolean;
}

export interface StrategyCorrPair {
  a: number;
  b: number;
  value: number;
}

export interface StrategyCorrResult {
  entries: StrategyCorrEntry[];
  /** 对称矩阵，对角为 1；null = 样本不足或其中一条序列没有波动 */
  matrix: (number | null)[][];
  /** 配对共同交易日数（对称） */
  samples: number[][];
  /** 按相关聚类排好的下标顺序 */
  order: number[];
  average: number | null;
  best: StrategyCorrPair | null;
  worst: StrategyCorrPair | null;
  validPairs: number;
  totalPairs: number;
  /** 区间内从未触发的策略（相关性无法计算） */
  inactive: string[];
}

const EMPTY: StrategyCorrResult = {
  entries: [],
  matrix: [],
  samples: [],
  order: [],
  average: null,
  best: null,
  worst: null,
  validPairs: 0,
  totalPairs: 0,
  inactive: [],
};

/** 净值曲线 → 带时间戳的日收益（复用 research 口径的 timedReturns） */
function equityReturns(series: { t: number; value: number }[]): TimedReturn[] {
  const points: ChartPoint[] = series.map((point) => ({
    t: point.t,
    open: point.value,
    high: point.value,
    low: point.value,
    close: point.value,
    volume: null,
  }));
  return timedReturns(points);
}

/**
 * 计算单只股票的策略相关性矩阵。
 * 行情点不足（< MIN_BACKTEST_BARS）时返回空结构，界面据此显示提示。
 */
export function buildStrategyCorrelation(
  points: ChartPoint[],
  params: BacktestParams,
  interval: IntervalKey = "1d",
): StrategyCorrResult {
  if (points.length < MIN_BACKTEST_BARS) return EMPTY;

  const entries: StrategyCorrEntry[] = [];

  // 第 0 条：买入持有（收盘价归一化，与回测里的 benchmark 同口径）
  const closes: { t: number; value: number }[] = points
    .filter((point) => point.close > 0)
    .map((point) => ({ t: point.t, value: point.close }));
  if (closes.length >= 2) {
    const base = closes[0].value;
    const last = closes[closes.length - 1].value;
    entries.push({
      key: BUY_HOLD_KEY,
      label: "买入持有",
      timed: equityReturns(closes),
      totalReturn: Number(((last / base - 1) * 100).toFixed(2)),
      tradeCount: 1,
      active: true,
    });
  }

  for (const meta of STRATEGIES) {
    let result;
    try {
      result = runBacktest(points, { ...params, strategies: [meta.key] }, interval);
    } catch {
      // 单个策略崩了不能拖垮整张表：这条序列置空，矩阵里对应行列显示 --
      entries.push({
        key: meta.key,
        label: meta.label,
        timed: [],
        totalReturn: null,
        tradeCount: 0,
        active: false,
      });
      continue;
    }

    const tradeCount = result.stats.tradeCount;
    entries.push({
      key: meta.key,
      label: meta.label,
      timed: equityReturns(result.equity),
      totalReturn: result.stats.totalReturn,
      tradeCount,
      active: tradeCount > 0,
    });
  }

  const count = entries.length;
  const matrix: (number | null)[][] = Array.from({ length: count }, () =>
    Array<number | null>(count).fill(null),
  );
  const samples: number[][] = Array.from({ length: count }, () => Array<number>(count).fill(0));

  const pairs: StrategyCorrPair[] = [];
  for (let i = 0; i < count; i += 1) {
    matrix[i][i] = 1;
    samples[i][i] = entries[i].timed.length;
    for (let j = i + 1; j < count; j += 1) {
      const aligned = alignReturns(entries[i].timed, entries[j].timed);
      const sampleCount = aligned.a.length;
      const value =
        sampleCount >= MIN_CORR_SAMPLES ? correlation(aligned.a, aligned.b) : null;
      const rounded = value === null ? null : Number(value.toFixed(3));
      matrix[i][j] = rounded;
      matrix[j][i] = rounded;
      samples[i][j] = sampleCount;
      samples[j][i] = sampleCount;
      if (rounded !== null) pairs.push({ a: i, b: j, value: rounded });
    }
  }

  const sorted = [...pairs].sort((left, right) => right.value - left.value);

  return {
    entries,
    matrix,
    samples,
    order: seriateCorrelation(matrix),
    average: pairs.length > 0 ? fisherAverageCorrelation(pairs.map((pair) => pair.value)) : null,
    best: sorted[0] ?? null,
    worst: sorted[sorted.length - 1] ?? null,
    validPairs: pairs.length,
    totalPairs: (count * (count - 1)) / 2,
    inactive: entries.filter((entry) => !entry.active).map((entry) => entry.label),
  };
}
