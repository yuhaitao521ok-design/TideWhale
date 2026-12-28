import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_PARAMS, RISK_CONFIG, stopText, buildSignalMatrix, computeSignalDuties, resolveStrategyParams } from "@/lib/backtest";
import { STRATEGIES, STRATEGY_GROUPS, STRATEGY_MAP, type StrategyParams } from "@/lib/backtest-catalog";
import {
  adxSeries,
  atrSeries,
  cciSeries,
  ppoSeries,
  rocSeries,
  stochasticK,
  supertrendDirection,
  trixSeries,
  williamsR,
} from "@/lib/backtest-indicators";
import { translate } from "@/lib/i18n";
import { bollinger, ema, macd, rsi, sma } from "@/lib/indicators";
import type { ChartPoint } from "@/lib/types";

const BASE_PARAMS: StrategyParams = {
  fast: 10,
  slow: 30,
  oversold: 30,
  overbought: 70,
  multiplier: 2,
  signal: 9,
  exitLookback: 10,
  threshold: 25,
};

function walk(count: number, seed = 7): ChartPoint[] {
  let state = seed;
  const rand = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const points: ChartPoint[] = [];
  let price = 100;
  for (let index = 0; index < count; index += 1) {
    price = price * (1 + Math.sin(index / 30) * 0.002 + (rand() - 0.5) * 0.02);
    points.push({
      t: 1_600_000_000 + index * 86_400,
      open: price,
      high: price * 1.01,
      low: price * 0.99,
      close: price,
      volume: 1_000_000 + Math.round(rand() * 500_000),
    });
  }
  return points;
}

function flat(count: number): ChartPoint[] {
  return Array.from({ length: count }, (_, index) => ({
    t: 1_600_000_000 + index * 86_400,
    open: 100,
    high: 100,
    low: 100,
    close: 100,
    volume: 1_000,
  }));
}

function withMissingFields(count: number): ChartPoint[] {
  return walk(count).map((point, index) => ({
    ...point,
    high: index % 3 === 0 ? null : point.high,
    low: index % 5 === 0 ? null : point.low,
    volume: index % 7 === 0 ? null : point.volume,
  }));
}

const DATASETS: Array<[string, ChartPoint[]]> = [
  ["normal", walk(320)],
  ["tiny", walk(4)],
  ["empty", []],
  ["flat", flat(120)],
  ["missing-fields", withMissingFields(200)],
];

const EXTREME_PARAMS: Array<[string, StrategyParams]> = [
  ["min", { ...BASE_PARAMS, fast: 1, slow: 1, signal: 1, exitLookback: 1, multiplier: 0, threshold: 0, oversold: 0, overbought: 100 }],
  ["max", { ...BASE_PARAMS, fast: 500, slow: 800, signal: 200, exitLookback: 200, multiplier: 99, threshold: 9999, oversold: 50, overbought: 50 }],
  ["fractional", { ...BASE_PARAMS, fast: 2.7, slow: 30.4, signal: 8.6, exitLookback: 9.5, multiplier: 1.7, threshold: 4.4 }],
  ["non-finite", { ...BASE_PARAMS, fast: Number.NaN, slow: Number.POSITIVE_INFINITY, signal: Number.NaN, multiplier: Number.NaN, threshold: Number.NaN }],
];

for (const meta of STRATEGIES) {
  test(`策略 ${meta.key}：边界数据与极端参数下输出合法`, () => {
    for (const [dataName, points] of DATASETS) {
      for (const [paramName, params] of EXTREME_PARAMS) {
        let signal: number[] = [];
        assert.doesNotThrow(() => {
          signal = meta.signal(points, params);
        }, `${meta.key} / ${dataName} / ${paramName} 抛错`);

        assert.equal(signal.length, points.length, `${meta.key} / ${dataName} / ${paramName} 长度不一致`);
        for (const value of signal) {
          assert.ok(
            value === 0 || value === 1,
            `${meta.key} / ${dataName} / ${paramName} 出现非 0/1 值：${value}`,
          );
        }
      }
    }
  });
}

test("所有策略都声明了进场 / 出场语义文案", () => {
  for (const meta of STRATEGIES) {
    assert.ok(meta.entryText && meta.entryText.length > 1, `${meta.key} 缺少 entryText`);
    assert.ok(meta.exitText && meta.exitText.length > 1, `${meta.key} 缺少 exitText`);
    assert.notEqual(meta.entryText, meta.exitText, `${meta.key} 进出场文案相同`);
  }
});

test("safeSignal：未知策略被忽略，异常策略退化为全 0", () => {
  const points = walk(60);
  const matrix = buildSignalMatrix(points, {
    ...DEFAULT_PARAMS,
    strategies: ["ma-cross", "not-a-strategy"],
  });
  assert.equal(matrix.length, 1, "未知策略被过滤");
  assert.equal(matrix[0].series.length, points.length);

  const duties = computeSignalDuties(points, { ...DEFAULT_PARAMS, strategies: ["not-a-strategy"] });
  assert.deepEqual(duties, []);
});

const INDICATORS: Array<[string, (period: number) => Array<number | null>]> = [
  ["sma", (period) => sma(walk(120).map((p) => p.close), period)],
  ["ema", (period) => ema(walk(120).map((p) => p.close), period)],
  ["rsi", (period) => rsi(walk(120).map((p) => p.close), period)],
  ["bollinger.upper", (period) => bollinger(walk(120).map((p) => p.close), period).upper],
  ["macd.macd", (period) => macd(walk(120).map((p) => p.close), period, period + 5, Math.max(2, Math.round(period / 3))).macd],
  ["atr", (period) => atrSeries(walk(120), period)],
  ["stochastic", (period) => stochasticK(walk(120), period)],
  ["williams", (period) => williamsR(walk(120), period)],
  ["cci", (period) => cciSeries(walk(120), period)],
  ["adx", (period) => adxSeries(walk(120), period).adx],
  ["trix", (period) => trixSeries(walk(120).map((p) => p.close), period)],
  ["ppo", (period) => ppoSeries(walk(120).map((p) => p.close), Math.max(1, period), Math.max(2, period + 5), 5).ppo],
  ["roc", (period) => rocSeries(walk(120).map((p) => p.close), period)],
];

test("指标层：异常周期（0 / 负数 / 小数 / 超大 / NaN）不产生 NaN", () => {
  for (const [name, compute] of INDICATORS) {
    for (const period of [0, -5, 2.7, 1e6, Number.NaN]) {
      let series: Array<number | null> = [];
      assert.doesNotThrow(() => {
        series = compute(period);
      }, `${name}(period=${period}) 抛错`);
      for (const value of series) {
        if (value === null) continue;
        assert.ok(Number.isFinite(value), `${name}(period=${period}) 出现非有限值：${value}`);
      }
    }
  }
});

test("指标层：空数组输入安全", () => {
  assert.deepEqual(sma([], 5), []);
  assert.deepEqual(ema([], 5), []);
  assert.deepEqual(rsi([], 5), []);
  assert.deepEqual(bollinger([], 5).upper, []);
  assert.deepEqual(rocSeries([], 5), []);
  assert.deepEqual(stochasticK([], 5), []);
});

test("所有策略都不偷看未来：只给前 N 根，信号与完整数据的前 N 根一致", () => {
  const points = walk(400);
  for (const meta of STRATEGIES) {
    const params = resolveStrategyParams(meta, DEFAULT_PARAMS);
    const full = meta.signal(points, params);
    for (let length = 60; length <= 400; length += 17) {
      const partial = meta.signal(points.slice(0, length), params);
      assert.deepEqual(partial, full.slice(0, length), `${meta.key} 在第 ${length} 根用到了之后的数据`);
    }
  }
});

test("TRIX：第一个有效值出现在三层 EMA 都算完之后", () => {
  const values = trixSeries(walk(120).map((point) => point.close), 15);
  assert.equal(values.findIndex((value) => value !== null), 3 * (15 - 1) + 1);
  assert.notEqual(values[119], null);
});

function signalOf(key: string, points: ChartPoint[]): number[] {
  const meta = STRATEGY_MAP[key];
  return meta.signal(points, resolveStrategyParams(meta, DEFAULT_PARAMS));
}

function fromCloses(closes: number[], times?: number[]): ChartPoint[] {
  return closes.map((close, index) => ({
    t: times?.[index] ?? 1_600_000_000 + index * 86_400,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1_000,
  }));
}

test("Supertrend：上涨转多、下跌转空，数据不足时为空", () => {
  const points = fromCloses([
    ...Array.from({ length: 40 }, (_, i) => 100 + i * 2),
    ...Array.from({ length: 40 }, (_, i) => 178 - i * 2),
  ]);
  const direction = supertrendDirection(points, 10, 3);
  assert.equal(direction[8], null);
  assert.equal(direction[39], 1);
  assert.equal(direction[79], -1);
});

test("RSI(2) 回调：长期均线上方急跌买入，站回短期均线卖出；均线下方不买", () => {
  const rise = Array.from({ length: 230 }, (_, i) => 100 + i);
  const signal = signalOf("rsi2-pullback", fromCloses([...rise, 322, 315, 330, 335]));
  assert.equal(signal[229], 0);
  assert.equal(signal[231], 1);
  assert.equal(signal[233], 0);
  const fall = Array.from({ length: 260 }, (_, i) => 500 - i);
  assert.ok(signalOf("rsi2-pullback", fromCloses(fall)).every((value) => value === 0));
});

test("12 个月动量：每月只判断一次，日线和月线都按 12 个月回看", () => {
  const monthly = Array.from({ length: 40 }, (_, i) => Date.UTC(2020, i, 1, 5) / 1000);
  const closes = monthly.map((_, i) => (i < 24 ? 100 + i : 60));
  const signal = signalOf("monthly-momentum", fromCloses(closes, monthly));
  assert.equal(signal[11], 0);
  assert.equal(signal[12], 1);
  assert.equal(signal[23], 1);
  assert.equal(signal[24], 0);

  const daily = Array.from({ length: 800 }, (_, i) => Date.UTC(2020, 0, 1 + i, 14) / 1000);
  const days = signalOf("monthly-momentum", fromCloses(walk(800).map((point) => point.close), daily));
  for (let index = 1; index < days.length; index += 1) {
    if (days[index] !== days[index - 1]) {
      assert.equal(new Date(daily[index] * 1000).getUTCDate(), 1, `第 ${index} 根在月中变化`);
    }
  }
  assert.ok(days.slice(0, 366).every((value) => value === 0));
});

test("所有策略和风险控制的文案都有英文翻译", () => {
  const texts = [
    ...STRATEGIES.flatMap((meta) => [
      meta.label, meta.summary, meta.pros, meta.cons, meta.entryText, meta.exitText,
      ...Object.values(meta.fieldLabels ?? {}),
    ]),
    ...Object.values(RISK_CONFIG).map((item) => item.label),
    ...STRATEGY_GROUPS.map((item) => item.label),
    stopText("fixed"),
    stopText("trailing"),
  ];
  const missing = [...new Set(texts)].filter((text) =>
    /[\u4e00-\u9fff]/.test(translate(text, "en")),
  );
  assert.deepEqual(missing, []);
});
