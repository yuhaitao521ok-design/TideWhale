import assert from "node:assert/strict";
import test from "node:test";

import { buildStrategyCorrelation, BUY_HOLD_KEY, MIN_CORR_SAMPLES } from "@/lib/backtest-corr";
import { DEFAULT_PARAMS } from "@/lib/backtest";
import { STRATEGIES } from "@/lib/backtest-catalog";
import type { ChartPoint } from "@/lib/types";

/** 造一段行情：趋势 + 波动（t 故意用**秒级**时间戳，和真实接口一致） */
function makeSeries(count: number, from = Date.UTC(2023, 0, 3) / 1000): ChartPoint[] {
  const points: ChartPoint[] = [];
  let price = 100;
  for (let index = 0; index < count; index += 1) {
    // 温和上行 + 周期性回撤，让不同策略的进出场时点产生差异
    price *= 1 + Math.sin(index / 9) * 0.012 + 0.0008;
    points.push({
      t: from + index * 86_400,
      open: price,
      high: price * 1.005,
      low: price * 0.995,
      close: price,
      volume: 1_000_000,
    });
  }
  return points;
}

test("矩阵规模：21 个策略 + 买入持有，对角为 1 且对称", () => {
  const result = buildStrategyCorrelation(makeSeries(320), DEFAULT_PARAMS, "1d");

  assert.equal(result.entries.length, STRATEGIES.length + 1);
  assert.equal(result.entries[0].key, BUY_HOLD_KEY);
  assert.equal(result.matrix.length, result.entries.length);
  assert.equal(result.totalPairs, (result.entries.length * (result.entries.length - 1)) / 2);
  assert.deepEqual(
    result.entries.slice(1).map((entry) => entry.key),
    STRATEGIES.map((item) => item.key),
  );

  for (let i = 0; i < result.entries.length; i += 1) {
    assert.equal(result.matrix[i][i], 1);
    for (let j = 0; j < result.entries.length; j += 1) {
      assert.equal(result.matrix[i][j], result.matrix[j][i]);
      assert.equal(result.samples[i][j], result.samples[j][i]);
      const value = result.matrix[i][j];
      if (value !== null) assert.ok(value >= -1 && value <= 1, `r 越界：${value}`);
    }
  }
});

test("统计口径：平均相关性、最高/最低配对都在合法区间内", () => {
  const result = buildStrategyCorrelation(makeSeries(320), DEFAULT_PARAMS, "1d");

  assert.ok(result.average !== null);
  assert.ok(result.average >= -1 && result.average <= 1);
  assert.ok(result.validPairs > 0 && result.validPairs <= result.totalPairs);
  assert.ok(result.best && result.worst);
  assert.ok(result.best.value >= result.worst.value);

  // 聚类顺序是 0..n-1 的一个排列（不重不漏）
  assert.deepEqual(
    [...result.order].sort((a, b) => a - b),
    result.entries.map((_, index) => index),
  );
});

test("样本口径：共同交易日数与对齐结果一致，且不达标的配对为 null", () => {
  const result = buildStrategyCorrelation(makeSeries(320), DEFAULT_PARAMS, "1d");
  const buyHold = 0;
  const maCross = result.entries.findIndex((entry) => entry.key === "ma-cross");
  assert.ok(maCross > 0);

  const samples = result.samples[buyHold][maCross];
  assert.ok(samples > MIN_CORR_SAMPLES);
  assert.ok(result.matrix[buyHold][maCross] !== null);

  // 极短序列：共同交易日不足 → 相关性为 null，但矩阵结构仍然完整
  const tiny = buildStrategyCorrelation(makeSeries(60), DEFAULT_PARAMS, "1d");
  const crossIndex = tiny.entries.findIndex((entry) => entry.key === "ma-cross");
  if (crossIndex > 0 && tiny.samples[0][crossIndex] < MIN_CORR_SAMPLES) {
    assert.equal(tiny.matrix[0][crossIndex], null);
  }
});

test("数据不足：少于引擎下限时返回空结构（界面据此显示提示）", () => {
  const result = buildStrategyCorrelation(makeSeries(20), DEFAULT_PARAMS, "1d");
  assert.equal(result.entries.length, 0);
  assert.equal(result.matrix.length, 0);
  assert.equal(result.average, null);
});

test("小时线：一天多根都参与计算，不会只剩每天最后一根", () => {
  const hourly = makeSeries(320).map((point, index) => ({
    ...point,
    t: Date.UTC(2023, 0, 3) / 1000 + Math.floor(index / 7) * 86_400 + (index % 7) * 3_600,
  }));
  const result = buildStrategyCorrelation(hourly, DEFAULT_PARAMS, "60m");
  assert.equal(result.samples[0][1], 319);
});
