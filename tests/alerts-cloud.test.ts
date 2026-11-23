import { test } from "node:test";
import assert from "node:assert/strict";

import { MAX_ALERTS, type PriceAlert } from "@/lib/alerts";
import {
  alertKey,
  cloudToLocalAlerts,
  isUuid,
  localAlertsToPayload,
  mergeAlerts,
  normalizeAlertIds,
  parseAlertsCache,
  sameAlertPayload,
  serializeAlertsCache,
  type CloudAlert,
} from "@/lib/alerts-cloud";

function localAlert(overrides: Partial<PriceAlert> = {}): PriceAlert {
  return {
    id: "lz3k9-a1b2c",
    symbol: "AAPL",
    direction: "above",
    price: 250,
    createdAt: "2026-11-20T10:00:00.000Z",
    triggeredAt: null,
    triggeredPrice: null,
    ...overrides,
  };
}

function cloudAlert(overrides: Partial<CloudAlert> = {}): CloudAlert {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    symbol: "AAPL",
    direction: "above",
    targetPrice: 250,
    status: "active",
    triggeredAt: null,
    triggeredPrice: null,
    createdAt: "2026-11-20T10:00:00.000Z",
    ...overrides,
  };
}

test("isUuid：识别数据库 id", () => {
  assert.equal(isUuid(cloudAlert().id), true);
  assert.equal(isUuid("lz3k9-a1b2c"), false);
});

test("normalizeAlertIds：把旧 id 换成 uuid 且保持一一对应", () => {
  const legacy = localAlert();
  const { alerts, idMap } = normalizeAlertIds([legacy, localAlert({ id: "other", symbol: "MSFT" })]);

  assert.equal(isUuid(alerts[0].id), true);
  assert.equal(isUuid(alerts[1].id), true);
  assert.notEqual(alerts[0].id, alerts[1].id);
  assert.equal(idMap[legacy.id], alerts[0].id);
  assert.equal(alerts[0].symbol, "AAPL");
});

test("normalizeAlertIds：已经是 uuid 的保持不变", () => {
  const uuid = cloudAlert().id;
  const { alerts, idMap } = normalizeAlertIds([localAlert({ id: uuid })]);
  assert.equal(alerts[0].id, uuid);
  assert.equal(idMap[uuid], uuid);
});

test("localAlertsToPayload：price→targetPrice，triggeredAt 映射成 status", () => {
  const payload = localAlertsToPayload([
    localAlert({ id: cloudAlert().id }),
    localAlert({
      id: "22222222-2222-4222-8222-222222222222",
      symbol: "MSFT",
      direction: "below",
      price: 300,
      triggeredAt: "2026-11-21T10:00:00.000Z",
      triggeredPrice: 299.5,
    }),
  ]);

  assert.equal(payload[0].targetPrice, 250);
  assert.equal(payload[0].status, "active");
  assert.equal(payload[1].status, "triggered");
  assert.equal(payload[1].direction, "below");
  assert.equal(payload[1].triggeredPrice, 299.5);
});

test("localAlertsToPayload：最多 30 条", () => {
  const many = Array.from({ length: MAX_ALERTS + 5 }, (_, index) =>
    localAlert({ id: `id-${index}`, symbol: `S${index}` }),
  );
  assert.equal(localAlertsToPayload(many).length, MAX_ALERTS);
});

test("cloudToLocalAlerts：字段映射、ISO 归一化、脏数据丢弃", () => {
  const alerts = cloudToLocalAlerts([
    cloudAlert({ triggeredAt: "2026-11-21 10:00:00+00" , status: "triggered", triggeredPrice: 251.25 }),
    cloudAlert({ id: "bad-id" }),
    { symbol: "bad symbol", direction: "above", targetPrice: 1 },
    { symbol: "TSLA", direction: "sideways", targetPrice: 1 },
    cloudAlert({ id: "22222222-2222-4222-8222-222222222222", targetPrice: -1 }),
  ]);

  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].price, 250);
  assert.equal(alerts[0].triggeredAt, "2026-11-21T10:00:00.000Z");
  assert.equal(alerts[0].triggeredPrice, 251.25);
  // 非 uuid 的 id 会被替换成新的 uuid
  assert.equal(isUuid(alerts[1].id), true);
});

test("cloudToLocalAlerts：paused 视为已触发，避免误报", () => {
  const alerts = cloudToLocalAlerts([cloudAlert({ status: "paused" })]);
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].triggeredAt);
});

test("mergeAlerts：同 key 云端优先，本地独有的追加", () => {
  const cloud = cloudToLocalAlerts([
    cloudAlert({ status: "triggered", triggeredAt: "2026-11-22T00:00:00.000Z" }),
  ]);
  const local = [
    localAlert({ id: "aaaa" }), // 与云端同 key → 丢弃
    localAlert({ id: "bbbb", symbol: "NVDA", price: 100 }),
  ];

  const merged = mergeAlerts(local, cloud);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].triggeredAt, "2026-11-22T00:00:00.000Z");
  assert.equal(merged[1].symbol, "NVDA");
});

test("mergeAlerts：最多 30 条", () => {
  const cloud = cloudToLocalAlerts(
    Array.from({ length: 20 }, (_, index) =>
      cloudAlert({ id: `${index}1111111-1111-4111-8111-111111111111`, symbol: `C${index}` }),
    ),
  );
  const local = Array.from({ length: 20 }, (_, index) =>
    localAlert({ id: `l${index}`, symbol: `L${index}` }),
  );
  assert.equal(mergeAlerts(local, cloud).length, MAX_ALERTS);
});

test("alertKey：忽略大小写", () => {
  assert.equal(
    alertKey({ symbol: "aapl", direction: "above", price: 250 }),
    alertKey({ symbol: "AAPL", direction: "above", price: 250 }),
  );
  assert.notEqual(
    alertKey({ symbol: "AAPL", direction: "above", price: 250 }),
    alertKey({ symbol: "AAPL", direction: "below", price: 250 }),
  );
});

test("sameAlertPayload：与顺序无关", () => {
  const a = cloudAlert();
  const b = cloudAlert({ id: "22222222-2222-4222-8222-222222222222", symbol: "MSFT" });
  assert.equal(sameAlertPayload([a, b], [b, a]), true);
  assert.equal(sameAlertPayload([a], [a, b]), false);
});

test("缓存序列化：解析失败回退空数组", () => {
  const alerts = [localAlert({ id: cloudAlert().id })];
  assert.deepEqual(parseAlertsCache(serializeAlertsCache(alerts)), alerts);
  assert.deepEqual(parseAlertsCache("nope"), []);
  assert.deepEqual(parseAlertsCache(null), []);
  assert.deepEqual(parseAlertsCache('{"alerts":[]}'), []);
});
