import { test } from "node:test";
import assert from "node:assert/strict";

import { MAX_SNAPSHOTS, type BacktestSnapshot } from "@/lib/backtest-snapshot";
import {
  isUuid,
  mergeSnapshots,
  normalizeSnapshotIds,
  parseSnapshotsCache,
  payloadToSnapshots,
  sameSnapshotPayload,
  serializeSnapshotsCache,
  snapshotsToPayload,
} from "@/lib/backtest-cloud";

function snapshot(overrides: Partial<BacktestSnapshot> = {}): BacktestSnapshot {
  return {
    id: "1760000000000-AAPL",
    label: "AAPL · 均线交叉",
    symbol: "AAPL",
    range: "1Y",
    interval: "1d",
    params: { initialCapital: 10000 } as unknown as BacktestSnapshot["params"],
    equity: [
      { t: 1, value: 10000 },
      { t: 2, value: 10100 },
    ],
    stats: {
      initialCapital: 10000,
      totalReturn: 0.01,
      benchmarkReturn: 0.005,
      cagr: 0.1,
      maxDrawdown: -0.02,
      maxDrawdownDays: 3,
      sharpe: 1.2,
      tradeCount: 2,
    },
    createdAt: 1760000000000,
    ...overrides,
  };
}

test("isUuid：识别数据库 id", () => {
  assert.equal(isUuid("11111111-1111-4111-8111-111111111111"), true);
  assert.equal(isUuid("1760000000000-AAPL"), false);
});

test("normalizeSnapshotIds：旧 id 换成 uuid，已是 uuid 的不变", () => {
  const uuid = "11111111-1111-4111-8111-111111111111";
  const [a, b] = normalizeSnapshotIds([snapshot(), snapshot({ id: uuid })]);
  assert.equal(isUuid(a.id), true);
  assert.equal(b.id, uuid);
});

test("snapshotsToPayload：result 里带 symbol/equity/stats，createdAt 转 ISO", () => {
  const [row] = snapshotsToPayload([snapshot({ id: "11111111-1111-4111-8111-111111111111" })]);
  assert.equal(row.id, "11111111-1111-4111-8111-111111111111");
  assert.equal(row.label, "AAPL · 均线交叉");
  assert.equal(row.createdAt, new Date(1760000000000).toISOString());
  const result = row.result as Record<string, unknown>;
  assert.equal(result.symbol, "AAPL");
  assert.equal(result.range, "1Y");
  assert.equal((result.equity as unknown[]).length, 2);
});

test("payloadToSnapshots：还原本地模型，脏数据丢弃", () => {
  const valid = snapshotsToPayload([snapshot({ id: "11111111-1111-4111-8111-111111111111" })])[0];
  const restored = payloadToSnapshots([
    valid,
    { id: "bad-id", label: "x", result: valid.result, createdAt: valid.createdAt },
    { ...valid, id: "22222222-2222-4222-8222-222222222222", result: { symbol: "bad symbol" } },
    {
      ...valid,
      id: "33333333-3333-4333-8333-333333333333",
      result: { ...(valid.result as object), equity: [{ t: 1, value: 1 }] },
    },
  ]);

  assert.equal(restored.length, 2);
  assert.equal(restored[0].symbol, "AAPL");
  assert.equal(restored[0].createdAt, 1760000000000);
  // 非 uuid id 会被补一个新的
  assert.equal(isUuid(restored[1].id), true);
});

test("mergeSnapshots：同 key 云端优先，按 createdAt 倒序，封顶 6 组", () => {
  const local = [
    snapshot({ id: "l1", createdAt: 100 }),
    snapshot({ id: "l2", label: "MSFT · RSI", symbol: "MSFT", createdAt: 200 }),
  ];
  const cloud = [snapshot({ id: "c1", createdAt: 100, label: "AAPL · 均线交叉" })];

  const merged = mergeSnapshots(local, cloud);
  assert.equal(merged.length, 2);
  // 按 createdAt 倒序：l2(200) 在前；同 key 时云端 c1 取代本地 l1
  assert.equal(merged[0].id, "l2");
  assert.equal(merged[1].id, "c1");
  assert.ok(!merged.some((item) => item.id === "l1"));

  const many = Array.from({ length: 10 }, (_, index) =>
    snapshot({ id: `s${index}`, label: `L${index}`, symbol: `S${index}`, createdAt: index }),
  );
  assert.equal(mergeSnapshots(many, []).length, MAX_SNAPSHOTS);
});

test("sameSnapshotPayload：与顺序无关", () => {
  const a = snapshotsToPayload([snapshot({ id: "11111111-1111-4111-8111-111111111111" })])[0];
  const b = snapshotsToPayload([
    snapshot({ id: "22222222-2222-4222-8222-222222222222", symbol: "MSFT", label: "MSFT" }),
  ])[0];
  assert.equal(sameSnapshotPayload([a, b], [b, a]), true);
  assert.equal(sameSnapshotPayload([a], [a, b]), false);
});

test("缓存序列化：解析失败回退空数组", () => {
  const list = [snapshot({ id: "11111111-1111-4111-8111-111111111111" })];
  const restored = parseSnapshotsCache(serializeSnapshotsCache(list));
  assert.equal(restored.length, 1);
  assert.equal(restored[0].label, list[0].label);
  assert.deepEqual(parseSnapshotsCache("nope"), []);
  assert.deepEqual(parseSnapshotsCache(null), []);
});
