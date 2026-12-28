import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_PARAMS,
  buildSignalMatrix,
  buildSignals,
  drawdownInfo,
  entryAttribution,
  exitAttribution,
  resolveStrategyParams,
  NO_RISK,
  parseRisk,
  parseTuning,
  runBacktest,
  serializeTuning,
  setStrategyParam,
} from "@/lib/backtest";
import { STRATEGY_MAP } from "@/lib/backtest-catalog";
import {
  addSnapshot,
  buildSnapshot,
  downsample,
  removeSnapshot,
  MAX_SNAPSHOTS,
  type BacktestSnapshot,
} from "@/lib/backtest-snapshot";
import {
  barsPerYear,
  defaultBacktestInterval,
  estimateBars,
  intervalsForBacktest,
} from "@/lib/backtest-frame";
import type { ChartPoint } from "@/lib/types";

function makeSeries(count: number, stepSeconds: number): ChartPoint[] {
  const start = 1_600_000_000;
  const points: ChartPoint[] = [];
  let price = 100;
  for (let i = 0; i < count; i += 1) {
    price = price * (1 + 0.004 * Math.sin(i / 7) + 0.0025);
    points.push({
      t: start + i * stepSeconds,
      open: price,
      high: price * 1.01,
      low: price * 0.99,
      close: price,
      volume: 1_000_000 + i * 1000,
    });
  }
  return points;
}

const params = { ...DEFAULT_PARAMS, strategies: ["ma-cross"] };

test("回测口径：区间 × 周期矩阵与默认值", () => {
  assert.deepEqual(intervalsForBacktest("3M"), ["60m", "1d"]);
  assert.deepEqual(intervalsForBacktest("5Y"), ["1d", "1wk", "1mo"]);
  assert.ok(intervalsForBacktest("MAX").includes("1mo"));
  assert.equal(defaultBacktestInterval("5Y"), "1d");
  assert.equal(barsPerYear("1wk"), 52);
  assert.equal(barsPerYear("1d"), 252);
  // 1 年月线不足 40 根，必须被过滤
  assert.ok(estimateBars("1Y", "1mo") < 40);
  assert.ok(!intervalsForBacktest("1Y").includes("1mo"));
});

test("回测引擎：净值长度、基准起点、自然日持有天数", () => {
  const daily = makeSeries(300, 86_400);
  const result = runBacktest(daily, params, "1d");

  assert.equal(result.equity.length, daily.length);
  assert.equal(result.benchmark[0].value, result.stats.initialCapital);
  assert.ok(result.trades.length > 0);

  const first = result.trades[0];
  const expectedDays = Math.max(1, Math.round((first.exitDate - first.entryDate) / 86_400));
  assert.equal(first.days, expectedDays);
  assert.ok(first.bars >= 1);
});

test("年化口径随周期换算（周线按 52 根/年）", () => {
  const weekly = makeSeries(60, 7 * 86_400);
  const result = runBacktest(weekly, params, "1wk");
  const years = weekly.length / 52;
  const expected =
    ((result.stats.finalValue! / result.stats.initialCapital) ** (1 / years) - 1) * 100;

  assert.ok(result.stats.cagr !== null);
  assert.ok(Math.abs(result.stats.cagr! - expected) < 0.01);
  assert.ok(result.stats.sharpe !== null);
});

test("数据不足时返回空结果而不是报错", () => {
  const result = runBacktest(makeSeries(10, 86_400), params);
  assert.equal(result.stats.finalValue, null);
  assert.equal(result.equity.length, 0);
  assert.equal(result.trades.length, 0);
});

test("回撤水下图：序列全为负值且最长回撤天数按自然日统计", () => {
  const daily = makeSeries(300, 86_400);
  const result = runBacktest(daily, params, "1d");

  assert.equal(result.drawdown.length, daily.length);
  assert.ok(result.drawdown.every((item) => item.value <= 0));
  assert.equal(result.drawdown[0].value, 0);

  const worst = Math.min(...result.drawdown.map((item) => item.value));
  assert.ok(Math.abs(worst - (result.stats.maxDrawdown ?? 0)) < 0.05);

  assert.ok(result.stats.maxDrawdownDays !== null);
  assert.ok(result.stats.maxDrawdownDays! > 0);
});

test("快照：降采样保留首尾且不超上限", () => {
  const items = Array.from({ length: 1000 }, (_, index) => index);
  const sampled = downsample(items, 400);
  assert.equal(sampled.length, 400);
  assert.equal(sampled[0], 0);
  assert.equal(sampled[sampled.length - 1], 999);
  assert.deepEqual(downsample([1, 2, 3]), [1, 2, 3]);
});

test("快照：新增置顶、超限丢最旧、删除生效", () => {
  const build = (id: string): BacktestSnapshot =>
    buildSnapshot({
      id,
      label: `LBL-${id}`,
      symbol: "AAPL",
      range: "1Y",
      interval: "1d",
      params: DEFAULT_PARAMS,
      equity: [
        { t: 0, value: 100 },
        { t: 86_400, value: 110 },
      ],
      stats: {
        initialCapital: 100,
        totalReturn: 10,
        benchmarkReturn: 5,
        cagr: 8,
        maxDrawdown: -3,
        maxDrawdownDays: 12,
        sharpe: 1.2,
        tradeCount: 4,
      },
    });

  let list: BacktestSnapshot[] = [];
  for (let index = 0; index < MAX_SNAPSHOTS + 2; index += 1) {
    list = addSnapshot(list, build(`s${index}`));
  }
  assert.equal(list.length, MAX_SNAPSHOTS);
  assert.equal(list[0].id, `s${MAX_SNAPSHOTS + 1}`);
  assert.ok(!list.some((item) => item.id === "s0"));

  const afterRemove = removeSnapshot(list, list[0].id);
  assert.equal(afterRemove.length, MAX_SNAPSHOTS - 1);
  assert.ok(!afterRemove.some((item) => item.id === list[0].id));
});

test("最长回撤口径：峰值 → 回到前高（含收复日）", () => {
  const equity = [
    { t: 0, value: 100 },
    { t: 86_400, value: 90 },
    { t: 2 * 86_400, value: 95 },
    { t: 3 * 86_400, value: 100 }, // 回到前高 = 收复
    { t: 4 * 86_400, value: 110 },
    { t: 5 * 86_400, value: 105 },
    { t: 6 * 86_400, value: 110 }, // 3 天收复，短于第一段
  ];
  const info = drawdownInfo(equity);
  assert.equal(info.longestDays, 3);
  assert.equal(info.series[1].value, -10);
  assert.equal(info.series[3].value, 0);
});

test("最长回撤口径：未收复算到最后一根", () => {
  const equity = [
    { t: 0, value: 100 },
    { t: 86_400, value: 90 },
    { t: 2 * 86_400, value: 80 },
    { t: 3 * 86_400, value: 85 },
  ];
  assert.equal(drawdownInfo(equity).longestDays, 3);
});

test("策略参数：各用各的默认值，改动只影响被改的那条策略", () => {
  const rsi = STRATEGY_MAP["rsi-reversal"];
  const macd = STRATEGY_MAP["macd-cross"];
  assert.equal(resolveStrategyParams(rsi, DEFAULT_PARAMS).slow, 14);
  assert.equal(resolveStrategyParams(macd, DEFAULT_PARAMS).slow, 26);
  assert.equal(resolveStrategyParams(STRATEGY_MAP["momentum"], DEFAULT_PARAMS).threshold, 5);

  const tuning = setStrategyParam({}, "rsi-reversal", "slow", 30);
  assert.equal(resolveStrategyParams(rsi, { tuning }).slow, 30);
  assert.equal(resolveStrategyParams(macd, { tuning }).slow, 26);
  // 超出范围会夹住；改回默认值就不再记录
  assert.equal(setStrategyParam({}, "rsi-reversal", "slow", 999)["rsi-reversal"].slow, 200);
  assert.deepEqual(setStrategyParam(tuning, "rsi-reversal", "slow", 14), {});
  // 策略没有的参数不接受
  assert.deepEqual(setStrategyParam({}, "rsi-reversal", "fast", 5), {});
});

test("策略参数写进链接再读回来不变；旧链接只保留用户改过的值", () => {
  const tuning = setStrategyParam(
    setStrategyParam({}, "rsi-reversal", "slow", 20),
    "boll-breakout",
    "multiplier",
    2.5,
  );
  const keys = ["rsi-reversal", "boll-breakout"];
  const query = new URLSearchParams({ tune: serializeTuning(tuning, keys) });
  assert.deepEqual(parseTuning(new URLSearchParams(query.toString()), keys), tuning);
  assert.deepEqual(parseTuning(new URLSearchParams({ tune: "bad,__proto__.slow:3,x.y:1" }), keys), {});

  const old = new URLSearchParams("fast=10&slow=50&oversold=30&overbought=70");
  assert.deepEqual(parseTuning(old, ["rsi-reversal"]), { "rsi-reversal": { slow: 50 } });
  assert.deepEqual(parseTuning(new URLSearchParams("slow=30"), ["rsi-reversal"]), {});
});

/** 40 根平盘后连续上涨，最后按需要下跌；开盘价和收盘价故意不同 */
function openCloseSeries(closes: number[]): ChartPoint[] {
  return closes.map((close, index) => ({
    t: 1_600_000_000 + index * 86_400,
    open: close - 0.5,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1_000,
  }));
}
const RISE_FALL = [
  ...Array.from({ length: 40 }, () => 100),
  ...Array.from({ length: 20 }, (_, i) => 101 + i),
  ...Array.from({ length: 30 }, (_, i) => 119 - i),
];
const smaParams = { ...DEFAULT_PARAMS, strategies: ["price-vs-sma"] };

test("成交价：收盘出信号，下一根开盘成交；每笔盈亏和账户变化一致", () => {
  const points = openCloseSeries(RISE_FALL);
  const result = runBacktest(points, { ...smaParams, feeBps: 50 });
  assert.equal(result.trades.length, 1);
  const [trade] = result.trades;
  // 第 40 根收盘首次站上均线，第 41 根开盘买入
  assert.equal(trade.entryDate, points[41].t);
  assert.equal(trade.entryPrice, points[41].open);
  const exitIndex = points.findIndex((point) => point.t === trade.exitDate);
  assert.equal(trade.exitPrice, points[exitIndex].open);
  // 买卖两次手续费都算进盈亏
  assert.ok(Math.abs(trade.pnl - (result.stats.profit ?? 0)) < 0.02);
});

test("最后一根才出现的信号不成交", () => {
  const points = openCloseSeries([...Array.from({ length: 40 }, () => 100), 105]);
  const result = runBacktest(points, smaParams);
  assert.equal(result.openPosition, null);
  assert.equal(result.stats.tradeCount, 0);
  assert.equal(result.stats.finalValue, 10_000);
});

test("还没卖出的持仓：计入交易次数、不计入胜率，盈亏等于账户变化", () => {
  const result = runBacktest(openCloseSeries(RISE_FALL.slice(0, 60)), smaParams);
  assert.equal(result.trades.length, 0);
  assert.ok(result.openPosition);
  assert.equal(result.stats.tradeCount, 1);
  assert.equal(result.stats.winRate, null);
  assert.ok(Math.abs(result.openPosition.pnl - (result.stats.profit ?? 0)) < 0.02);
});

test("分红：有复权价时策略和买入持有都计入，成交价仍是真实股价", () => {
  const plain = openCloseSeries(RISE_FALL.slice(0, 60));
  // 第 50 根除息约 2%：之前的复权价都低 2%
  const paid = plain.map((point, index) => ({
    ...point,
    adjClose: index < 50 ? point.close * 0.98 : point.close,
  }));
  const before = runBacktest(plain, smaParams);
  const after = runBacktest(paid, smaParams);
  assert.equal(before.dividendsIncluded, false);
  assert.equal(after.dividendsIncluded, true);
  assert.equal(after.openPosition?.entryPrice, before.openPosition?.entryPrice);
  assert.ok(Math.abs(after.stats.finalValue! / before.stats.finalValue! - 1 / 0.98) < 1e-4);
  const growth = (value: number | null) => 1 + (value ?? 0) / 100;
  assert.ok(
    Math.abs(growth(after.stats.benchmarkReturn) / growth(before.stats.benchmarkReturn) - 1 / 0.98) < 1e-6,
  );
});

test("修复后：绝对动量 / 连跌反转在默认参数下能产生信号", () => {
  // 强上行 + 回调的合成数据：30 日 ROC 会超过 5%，也会出现连跌
  const points: ChartPoint[] = [];
  let price = 100;
  for (let index = 0; index < 400; index += 1) {
    const wave = index % 80 < 55 ? 1.004 : 0.996; // 先涨后跌的循环
    price = price * wave;
    points.push({
      t: 1_600_000_000 + index * 86_400,
      open: price,
      high: price * 1.01,
      low: price * 0.99,
      close: price,
      volume: 1_000_000,
    });
  }

  for (const key of ["momentum", "consecutive-reversal"] as const) {
    const meta = STRATEGY_MAP[key];
    const signal = meta.signal(points, resolveStrategyParams(meta, DEFAULT_PARAMS));
    const duty = signal.reduce((sum, value) => sum + value, 0) / signal.length;
    assert.ok(duty > 0.01, `${key} 应产生信号（duty=${(duty * 100).toFixed(1)}%）`);
  }
});

test("联动口径：any = 并集、all = 交集", () => {
  const points = makeSeries(300, 86_400);
  const strategies = ["ma-cross", "rsi-reversal"];
  const anySig = buildSignals(points, { ...DEFAULT_PARAMS, strategies, combineMode: "any" });
  const allSig = buildSignals(points, { ...DEFAULT_PARAMS, strategies, combineMode: "all" });
  const a = buildSignals(points, { ...DEFAULT_PARAMS, strategies: ["ma-cross"] });
  const b = buildSignals(points, { ...DEFAULT_PARAMS, strategies: ["rsi-reversal"] });

  for (let index = 0; index < anySig.length; index += 1) {
    assert.equal(anySig[index], a[index] === 1 || b[index] === 1 ? 1 : 0);
    assert.equal(allSig[index], a[index] === 1 && b[index] === 1 ? 1 : 0);
    assert.ok(allSig[index] <= anySig[index]);
  }
});

test("出场归因：任一信号 = 刚翻空的策略，全部共振 = 破坏共振的策略", () => {
  const matrix = [
    { key: "a", label: "A 策略", series: [1, 1, 1, 0, 0, 1, 1] },
    { key: "b", label: "B 策略", series: [1, 1, 0, 0, 1, 1, 1] },
    { key: "c", label: "C 策略", series: [1, 1, 1, 1, 1, 1, 1] },
  ];

  // any：index=2 时 B 刚翻空 → 归因 B；index=3 时 A 刚翻空 → 归因 A
  assert.deepEqual(exitAttribution(matrix, 2, "any"), ["b"]);
  assert.deepEqual(exitAttribution(matrix, 3, "any"), ["a"]);

  // all：index=2 时 B 看空（破坏共振）→ B；index=3 时 A、B 都空 → 两者
  assert.deepEqual(exitAttribution(matrix, 2, "all"), ["b"]);
  assert.deepEqual(exitAttribution(matrix, 3, "all"), ["a", "b"]);
});

test("出场归因：单策略返回自身；any 模式无翻空时退化为全部", () => {
  const single = [{ key: "a", label: "A 策略", series: [1, 1, 0] }];
  assert.deepEqual(exitAttribution(single, 2, "any"), ["a"]);

  const steady = [
    { key: "a", label: "A 策略", series: [1, 1, 0] },
    { key: "b", label: "B 策略", series: [1, 1, 0] },
  ];
  // index=1 没人翻空（数据缺口等罕见情形）→ 退化为全部 key
  assert.deepEqual(exitAttribution(steady, 1, "any"), ["a", "b"]);
});

test("进场归因：任一信号/全部共振都归因到刚转多的策略", () => {
  const matrix = [
    { key: "a", label: "A 策略", series: [0, 0, 1, 1, 1] },
    { key: "b", label: "B 策略", series: [0, 1, 1, 1, 1] },
    { key: "c", label: "C 策略", series: [0, 0, 0, 1, 1] },
  ];
  assert.deepEqual(entryAttribution(matrix, 1, "any"), ["b"]);
  assert.deepEqual(entryAttribution(matrix, 2, "any"), ["a"]);
  // all 模式：共识在 index=3 才形成，这一根刚转多的是 C
  assert.deepEqual(entryAttribution(matrix, 3, "all"), ["c"]);
});

test("多策略回测：每笔交易的归因 = 出场那根刚翻空的策略（含一致性校验）", () => {
  const points = makeSeries(400, 86_400);
  const strategies = ["ma-cross", "rsi-reversal", "boll-breakout"];
  const params = { ...DEFAULT_PARAMS, strategies, combineMode: "any" } as typeof DEFAULT_PARAMS;
  const result = runBacktest(points, params, "1d");
  const matrix = buildSignalMatrix(points, params);
  assert.equal(matrix.length, 3);
  assert.ok(result.trades.length > 0);

  for (const trade of result.trades) {
    assert.ok(trade.exitKeys.length > 0, "每笔交易都有出场归因");
    assert.ok(trade.entryKeys.length > 0, "每笔交易都有进场归因");
    assert.ok(trade.reason.includes("离场"));

    // 信号在成交的前一根
    const exitIndex = points.findIndex((point) => point.t === trade.exitDate) - 1;
    const entryIndex = points.findIndex((point) => point.t === trade.entryDate) - 1;
    // 归因必须与进出场时刻的信号矩阵一致（不再是拍脑袋取第一个策略）
    assert.deepEqual(trade.exitKeys, exitAttribution(matrix, exitIndex, "any"));
    assert.deepEqual(trade.entryKeys, entryAttribution(matrix, entryIndex, "any"));

    // 出场归因里的策略一定是「这一根刚由多转空」的
    for (const key of trade.exitKeys) {
      const series = matrix.find((item) => item.key === key)!.series;
      assert.equal(series[exitIndex], 0);
      assert.equal(series[exitIndex - 1], 1);
    }
    // 没有翻空的策略不应出现在出场归因里
    for (const item of matrix) {
      const flipped = item.series[exitIndex - 1] === 1 && item.series[exitIndex] === 0;
      assert.equal(trade.exitKeys.includes(item.key), flipped);
    }
  }
});

/* ------------------------------ 风险控制 ------------------------------ */

/** 40 根平盘 → 站上均线买入，之后按给定的几根走；信号由 price-vs-sma(30) 给出 */
function stopSeries(after: Array<Partial<ChartPoint> & { close: number }>): ChartPoint[] {
  const base = openCloseSeries([...Array.from({ length: 40 }, () => 100), 110]);
  return [
    ...base,
    ...after.map((bar, index) => ({
      open: bar.close,
      high: bar.close,
      low: bar.close,
      volume: 1_000,
      ...bar,
      t: 1_600_000_000 + (41 + index) * 86_400,
    })),
  ];
}
const withRisk = (risk: Partial<typeof NO_RISK>) => ({
  ...smaParams,
  feeBps: 0,
  risk: { ...NO_RISK, ...risk },
});

test("止损：盘中跌到止损价按止损价成交，没有新信号、也没涨过前高就不买回", () => {
  const points = stopSeries([
    { open: 200, high: 201, low: 199, close: 200 },
    { open: 195, high: 196, low: 175, close: 190 },
    { open: 190, high: 200, low: 189, close: 198 },
    { open: 198, high: 201, low: 195, close: 200 },
  ]);
  const result = runBacktest(points, withRisk({ stopLoss: 10 }));
  assert.equal(result.stats.tradeCount, 1);
  assert.equal(result.trades[0].entryPrice, 200);
  assert.equal(result.trades[0].exitPrice, 180);
  assert.equal(result.trades[0].stop, "fixed");
  assert.deepEqual(result.trades[0].exitKeys, []);
  assert.ok(Math.abs(result.trades[0].pnlPercent + 10) < 1e-9);
  assert.equal(result.openPosition, null);
});

test("止损：开盘已经跌破止损价，按开盘价成交", () => {
  const points = stopSeries([
    { open: 200, high: 201, low: 199, close: 200 },
    { open: 170, high: 178, low: 165, close: 175 },
  ]);
  assert.equal(runBacktest(points, withRisk({ stopLoss: 10 })).trades[0].exitPrice, 170);
});

test("移动止损：跟着之前的最高价上移，不用同一根的最高价", () => {
  const points = stopSeries([
    { open: 200, high: 200, low: 200, close: 200 },
    // 最高 300、最低 210：按 300 算会触发，但这一根里先后顺序未知，不触发
    { open: 210, high: 300, low: 210, close: 290 },
    { open: 290, high: 295, low: 260, close: 265 },
  ]);
  const [trade] = runBacktest(points, withRisk({ trailingStop: 10 })).trades;
  assert.equal(trade.exitDate, points[43].t);
  assert.equal(trade.exitPrice, 270);
  assert.equal(trade.stop, "trailing");
});

test("止损之后，策略离场再给出新信号才重新买入", () => {
  const points = stopSeries([
    { open: 200, high: 200, low: 200, close: 200 },
    { open: 190, high: 190, low: 170, close: 185 },
    { close: 90 },
    { close: 250 },
    { close: 260 },
  ]);
  const result = runBacktest(points, withRisk({ stopLoss: 10 }));
  assert.equal(result.trades.length, 1);
  assert.equal(result.openPosition?.entryDate, points[45].t);
});

test("止损之后，信号一直没断，但收盘涨过止损前的最高价就买回", () => {
  const points = stopSeries([
    { open: 200, high: 210, low: 199, close: 205 },
    { open: 200, high: 200, low: 170, close: 195 },
    { open: 195, high: 209, low: 195, close: 209 },
    { open: 209, high: 212, low: 208, close: 211 },
    { open: 212, high: 214, low: 211, close: 213 },
  ]);
  const result = runBacktest(points, withRisk({ stopLoss: 10 }));
  assert.equal(result.trades.length, 1);
  // 第 44 根收盘 211 才超过 210，第 45 根开盘买回
  assert.equal(result.openPosition?.entryDate, points[45].t);
  assert.equal(result.openPosition?.entryPrice, 212);
});

test("波动仓位：波动大时少买、剩余留现金，不加杠杆；逐笔盈亏之和等于总盈亏", () => {
  const wild = openCloseSeries(
    Array.from({ length: 90 }, (_, i) => 100 + i + (i % 2 === 0 ? 4 : -4)),
  );
  const full = runBacktest(wild, { ...smaParams, feeBps: 10 });
  const sized = runBacktest(wild, { ...withRisk({ targetVolatility: 10 }), feeBps: 10 });
  const first = sized.trades[0] ?? sized.openPosition;
  assert.ok(first && first.weight > 0 && first.weight < 50, `${first?.weight}`);
  assert.ok(Math.abs(sized.stats.maxDrawdown!) < Math.abs(full.stats.maxDrawdown!));
  const sum = sized.trades.reduce((total, item) => total + item.pnl, 0) + (sized.openPosition?.pnl ?? 0);
  assert.ok(Math.abs(sum - sized.stats.profit!) < 0.1);
  // 目标远高于实际波动时就是满仓
  const loose = runBacktest(openCloseSeries(RISE_FALL), withRisk({ targetVolatility: 100 }));
  assert.equal(loose.trades[0].weight, 100);
});

test("风险控制：链接里没写就是关闭，超出范围会夹住", () => {
  assert.deepEqual(parseRisk(new URLSearchParams("")), NO_RISK);
  assert.deepEqual(parseRisk(new URLSearchParams("stop=8&trail=999&vol=-3")), {
    stopLoss: 8,
    trailingStop: 50,
    targetVolatility: 0,
  });
});

test("策略名里带数字也能写进链接", () => {
  const tuning = setStrategyParam({}, "rsi2-pullback", "oversold", 5);
  const tune = serializeTuning(tuning, ["rsi2-pullback"]);
  assert.deepEqual(parseTuning(new URLSearchParams({ tune }), ["rsi2-pullback"]), tuning);
});
