import { test } from "node:test";
import assert from "node:assert/strict";

import type { BatchBacktestRow } from "@/lib/backtest-batch";
import { buildBatchPortfolio, pearson } from "@/lib/backtest-portfolio";

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 2);

/** 用一串净值（起点 1）造一行结果；基准默认与策略相同 */
function makeRow(
  symbol: string,
  weight: number,
  values: number[],
  benchmarkValues: number[] = values,
): BatchBacktestRow {
  const curve = values.map((value, index) => ({
    t: START + index * DAY,
    s: value,
    b: benchmarkValues[index] ?? value,
  }));
  return {
    symbol,
    weight,
    totalReturn: (values[values.length - 1] - 1) * 100,
    benchmarkReturn: (benchmarkValues[benchmarkValues.length - 1] - 1) * 100,
    excessReturn: null,
    cagr: null,
    maxDrawdown: null,
    sharpe: null,
    winRate: null,
    tradeCount: 1,
    curve,
  };
}

/** 常量日收益的净值序列 */
function compound(rate: number, length: number): number[] {
  return Array.from({ length }, (_, index) => (1 + rate) ** index);
}

test("组合净值：50/50 两只标的的组合收益 = 每日按仓位加权的复利", () => {
  const portfolio = buildBatchPortfolio([
    makeRow("A", 50, compound(0.01, 11)),
    makeRow("B", 50, compound(0.02, 11)),
  ]);
  assert.ok(portfolio);
  // 每日组合收益 = 0.5×1% + 0.5×2% = 1.5%，10 个交易日复利
  const expected = ((1.015 ** 10 - 1) * 100);
  assert.ok(Math.abs(portfolio.metrics.totalReturn - expected) < 0.05, `${portfolio.metrics.totalReturn}`);
  assert.equal(portfolio.invested, 100);
  assert.equal(portfolio.cash, 0);
  assert.equal(portfolio.symbols, 2);
  assert.equal(portfolio.points.length, 11);
});

test("组合净值：未分配仓位按现金（0% 收益）摊薄，和单只收益不是简单平均", () => {
  const portfolio = buildBatchPortfolio([
    makeRow("A", 25, compound(0.01, 11)),
    makeRow("B", 25, compound(0.02, 11)),
  ]);
  assert.ok(portfolio);
  assert.equal(portfolio.invested, 50);
  assert.equal(portfolio.cash, 50);
  const expected = (1.0075 ** 10 - 1) * 100; // 0.25×1% + 0.25×2%
  assert.ok(Math.abs(portfolio.metrics.totalReturn - expected) < 0.05);
});

test("组合回撤：按组合净值自身的峰谷算，而不是单只回撤的平均", () => {
  const portfolio = buildBatchPortfolio([makeRow("A", 100, [1, 1.1, 0.99, 1.21])]);
  assert.ok(portfolio);
  // 1 → 1.1 → 0.99（自高点 1.1 回撤 10%）→ 1.21
  assert.equal(portfolio.metrics.maxDrawdown, -10);
  assert.equal(portfolio.metrics.totalReturn, 21);
  assert.equal(portfolio.points[2].drawdown, -10);
});

test("贡献分解：仓位 × 单只收益（百分点），且按贡献从高到低排", () => {
  const portfolio = buildBatchPortfolio([
    makeRow("A", 60, [1, 1.1]),
    makeRow("B", 40, [1, 0.9]),
  ]);
  assert.ok(portfolio);
  assert.deepEqual(
    portfolio.contributions.map((item) => [item.symbol, item.contribution]),
    [
      ["A", 6],
      ["B", -4],
    ],
  );
  // 贡献合计 ≈ 组合总收益（算术口径）
  const sum = portfolio.contributions.reduce((total, item) => total + (item.contribution ?? 0), 0);
  assert.equal(Math.round(sum), 2);
  assert.equal(portfolio.metrics.totalReturn, 2);
});

test("分散化：完全相关时波动不被摊薄，反向相关时组合波动明显降低", () => {
  // 用有波动的序列（常量收益的标准差为 0，分摊比例没有意义）
  const noisy = [
    1, 1.02, 0.99, 1.05, 1.01, 1.08, 1.03, 1.12, 1.06, 1.15, 1.1, 1.2, 1.14, 1.25, 1.18, 1.3, 1.22,
    1.35, 1.26, 1.4, 1.32, 1.45,
  ];

  const correlated = buildBatchPortfolio([makeRow("A", 50, noisy), makeRow("B", 50, noisy)]);
  assert.ok(correlated?.diversification);
  assert.equal(correlated.diversification.averageCorrelation, 1);
  assert.ok(Math.abs(correlated.diversification.reduction) < 0.5);

  // B 与 A 反向（净值互为倒数 → 日收益近似相反）
  const inverse = noisy.map((value) => 1 / value);
  const hedge = buildBatchPortfolio([makeRow("A", 50, noisy), makeRow("B", 50, inverse)]);
  assert.ok(hedge?.diversification);
  assert.ok(hedge.diversification.averageCorrelation !== null);
  assert.ok(hedge.diversification.averageCorrelation < -0.9);
  assert.ok(hedge.diversification.reduction > 60);
});

test("组合合成：没有仓位 / 没有曲线 / 失败的标的都不参与", () => {
  assert.equal(buildBatchPortfolio([]), null);
  assert.equal(buildBatchPortfolio([makeRow("A", 0, compound(0.01, 5))]), null);

  const withError: BatchBacktestRow = { ...makeRow("B", 50, compound(0.02, 5)), error: "加载失败" };
  const portfolio = buildBatchPortfolio([makeRow("A", 50, compound(0.01, 5)), withError]);
  assert.ok(portfolio);
  assert.equal(portfolio.symbols, 1);
  assert.equal(portfolio.contributions.length, 1);
});

test("皮尔逊相关系数：完全正/负相关与样本不足", () => {
  assert.equal(pearson([1, 2, 3], [2, 4, 6]), 1);
  assert.equal(pearson([1, 2, 3], [3, 2, 1]), -1);
  assert.equal(pearson([1, 2], [1, 2]), null);
  assert.equal(pearson([1, 1, 1], [1, 2, 3]), null);
});
