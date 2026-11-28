import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_SHARE_DAYS,
  MAX_SHARE_DAYS,
  MAX_SHARE_EQUITY_POINTS,
  buildBacktestShareSnapshot,
  buildReportShareSnapshot,
  buildShareSnapshot,
  downsamplePoints,
  generateShareToken,
  hashShareToken,
  isShareExpired,
  normalizeShareDays,
  parseShareSnapshot,
  shareLinkStatus,
} from "@/lib/share";

test("generateShareToken：URL 安全、每次不同", () => {
  const a = generateShareToken();
  const b = generateShareToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
});

test("hashShareToken：sha256 hex 且稳定", async () => {
  const token = "test-token";
  const first = await hashShareToken(token);
  const second = await hashShareToken(token);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(first, second);
  assert.notEqual(first, await hashShareToken("other"));
});

test("normalizeShareDays：默认 30，夹在 1..365", () => {
  assert.equal(normalizeShareDays(undefined), DEFAULT_SHARE_DAYS);
  assert.equal(normalizeShareDays("abc"), DEFAULT_SHARE_DAYS);
  assert.equal(normalizeShareDays(0), 1);
  assert.equal(normalizeShareDays(7.9), 7);
  assert.equal(normalizeShareDays(9999), MAX_SHARE_DAYS);
});

test("isShareExpired：空 / 未来 / 过去 / 非法", () => {
  const now = new Date("2026-11-27T12:00:00Z");
  assert.equal(isShareExpired(null, now), false);
  assert.equal(isShareExpired("2026-11-28T00:00:00Z", now), false);
  assert.equal(isShareExpired("2026-11-27T11:59:59Z", now), true);
  assert.equal(isShareExpired("not-a-date", now), true);
});

test("parseShareSnapshot：合法快照归一化，非法返回 null", () => {
  const parsed = parseShareSnapshot({
    type: "watchlist",
    title: "  My list  ",
    symbols: ["aapl", "AAPL", "bad symbol"],
    groups: [
      { name: "Tech", symbols: ["aapl"] },
      { name: "", symbols: ["MSFT"] },
    ],
    createdAt: "2026-11-27T10:00:00Z",
  });

  assert.ok(parsed);
  assert.equal(parsed.title, "My list");
  assert.deepEqual(parsed.symbols, ["AAPL"]);
  assert.deepEqual(parsed.groups, [{ name: "Tech", symbols: ["AAPL"] }]);
  assert.equal(parsed.createdAt, "2026-11-27T10:00:00.000Z");

  assert.equal(parseShareSnapshot(null), null);
  assert.equal(parseShareSnapshot({ type: "unknown", symbols: ["AAPL"] }), null);
  assert.equal(parseShareSnapshot({ type: "watchlist", symbols: [] }), null);
});

test("shareLinkStatus：撤销优先，其次过期", () => {
  const now = new Date("2026-11-27T12:00:00Z");

  assert.equal(shareLinkStatus({ revokedAt: null, expiresAt: null }, now), "active");
  assert.equal(
    shareLinkStatus({ revokedAt: null, expiresAt: "2026-11-28T00:00:00Z" }, now),
    "active",
  );
  assert.equal(
    shareLinkStatus({ revokedAt: null, expiresAt: "2026-11-27T11:00:00Z" }, now),
    "expired",
  );
  // 已撤销的链接即使过期也显示"已撤销"
  assert.equal(
    shareLinkStatus(
      { revokedAt: "2026-11-27T10:00:00Z", expiresAt: "2026-11-27T11:00:00Z" },
      now,
    ),
    "revoked",
  );
});

test("buildBacktestShareSnapshot：冻结指标 + 降采样曲线", () => {
  const equity = Array.from({ length: 500 }, (_, index) => ({ t: index, v: 100 + index }));
  const snapshot = buildBacktestShareSnapshot({
    title: "AAPL · 均线交叉",
    symbol: "aapl",
    range: "1y",
    interval: "1d",
    strategy: "均线交叉",
    initialCapital: 10000,
    totalReturn: 12.5,
    benchmarkReturn: 8.1,
    cagr: 9.2,
    maxDrawdown: -14.3,
    maxDrawdownDays: 42,
    sharpe: 0.87,
    tradeCount: 6,
    equity,
    createdAt: "2026-11-28T00:00:00Z",
  });

  assert.ok(snapshot);
  assert.equal(snapshot?.type, "backtest");
  assert.equal(snapshot?.backtest?.symbol, "AAPL");
  assert.equal(snapshot?.backtest?.totalReturn, 12.5);
  assert.equal(snapshot?.symbols[0], "AAPL");
  assert.equal(snapshot?.equity?.length, MAX_SHARE_EQUITY_POINTS);
  // 首尾必须保留，否则曲线形状会失真
  assert.equal(snapshot?.equity?.[0].t, 0);
  assert.equal(snapshot?.equity?.[MAX_SHARE_EQUITY_POINTS - 1].t, 499);
});

test("buildBacktestShareSnapshot：非法标的返回 null", () => {
  assert.equal(
    buildBacktestShareSnapshot({
      title: "bad",
      symbol: "not a symbol!",
      range: "1y",
      interval: "1d",
      strategy: "x",
      initialCapital: 1,
      totalReturn: null,
      benchmarkReturn: null,
      cagr: null,
      maxDrawdown: null,
      maxDrawdownDays: null,
      sharpe: null,
      tradeCount: 0,
      equity: [],
    }),
    null,
  );
});

test("parseShareSnapshot：回测快照可从 JSONB 还原，缺失指标变 null", () => {
  const parsed = parseShareSnapshot({
    type: "backtest",
    title: "MSFT · RSI",
    createdAt: "2026-11-28T00:00:00Z",
    backtest: { symbol: "MSFT", range: "6mo", interval: "1d", strategy: "RSI 反转" },
    equity: [
      { t: 1, v: 100 },
      { t: "bad", v: 101 },
      { t: 2, v: 102 },
    ],
  });

  assert.ok(parsed);
  assert.equal(parsed?.backtest?.totalReturn, null);
  assert.equal(parsed?.backtest?.tradeCount, 0);
  assert.equal(parsed?.equity?.length, 2);
});

test("downsamplePoints：点数不足时原样返回", () => {
  const points = [
    { t: 1, v: 1 },
    { t: 2, v: 2 },
  ];
  assert.deepEqual(downsamplePoints(points, 120), points);
  assert.deepEqual(downsamplePoints(points, 1), points);
});

test("buildReportShareSnapshot：简报复原、指标上限、空数据返回 null", () => {
  const snapshot = buildReportShareSnapshot({
    generatedAt: "2026-11-28T03:00:00Z",
    indices: [
      { symbol: "^gspc", name: "标普 500", price: 6123.4, changePercent: 0.62 },
      { symbol: "bad symbol", name: "nope", price: 1, changePercent: 1 },
    ],
    movers: [{ symbol: "nvda", price: 180.1, changePercent: -3.2 }],
    breadth: { count: 8, advancers: 5, decliners: 3, averageChangePercent: 0.4 },
    note: "关注半导体",
  });

  assert.ok(snapshot);
  assert.equal(snapshot?.type, "report");
  assert.equal(snapshot?.report?.indices.length, 1, "非法代码被丢弃");
  assert.equal(snapshot?.report?.indices[0].symbol, "^GSPC");
  assert.equal(snapshot?.report?.indices[0].name, "标普 500");
  assert.equal(snapshot?.report?.movers[0].symbol, "NVDA");
  assert.equal(snapshot?.report?.breadth?.advancers, 5);
  assert.equal(snapshot?.report?.note, "关注半导体");
  assert.match(snapshot?.title ?? "", /2026-11-28/);

  assert.equal(buildReportShareSnapshot({ indices: [], movers: [] }), null);
});

test("parseShareSnapshot：report 的字段缺失时降级而不是崩", () => {
  const parsed = parseShareSnapshot({
    type: "report",
    title: "手动标题",
    createdAt: "2026-11-28T03:00:00Z",
    report: {
      generatedAt: "2026-11-28T03:00:00Z",
      indices: [{ symbol: "AAPL", price: 1 }],
      movers: [],
    },
  });

  assert.ok(parsed);
  assert.equal(parsed?.title, "手动标题");
  assert.equal(parsed?.report?.indices[0].name, "AAPL", "缺 name 时回落到代码");
  assert.equal(parsed?.report?.indices[0].changePercent, null);
  assert.equal(parsed?.report?.breadth, null);
  assert.equal(parsed?.report?.note, "");
});

test("buildShareSnapshot：空列表也能构造出稳定结构", () => {
  const snapshot = buildShareSnapshot({
    type: "research_pool",
    title: "Research",
    symbols: [],
  });
  assert.equal(snapshot.type, "research_pool");
  assert.equal(snapshot.title, "Research");
  assert.deepEqual(snapshot.symbols, []);
});
