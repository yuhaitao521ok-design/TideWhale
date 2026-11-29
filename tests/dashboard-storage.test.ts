import { test } from "node:test";
import assert from "node:assert/strict";

import {
  alertsCacheKey,
  cacheAlerts,
  cacheChartSettings,
  readScopedRaw,
  scopedStorageKey,
  settingsCacheKey,
  watchlistActiveKey,
  writeScopedRaw,
} from "@/lib/dashboard-storage";
import { DEFAULT_CHART_SETTINGS, parseSettingsCache } from "@/lib/user-settings";
import { parseAlertsCache } from "@/lib/alerts-cloud";
import type { PriceAlert } from "@/lib/alerts";

/** 最小可用的 localStorage 替身 */
function memoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    dump: () => Object.fromEntries(store),
  };
}

const ALERT: PriceAlert = {
  id: "a1",
  symbol: "AAPL",
  direction: "above",
  price: 200,
  createdAt: "2026-11-29T00:00:00.000Z",
  triggeredAt: null,
  triggeredPrice: null,
};

test("watchlistActiveKey：个人 / 工作区维度互不覆盖", () => {
  assert.equal(watchlistActiveKey("u1"), "data-insider:user:u1:watchlist:active");
  assert.equal(
    watchlistActiveKey("u1", "w1"),
    "data-insider:user:u1:watchlist:active:w1",
  );
});

test("settingsCacheKey / alertsCacheKey：按用户隔离", () => {
  assert.equal(settingsCacheKey("u1"), "data-insider:user:u1:settings:v1");
  assert.equal(alertsCacheKey("u1"), "data-insider:user:u1:alerts:v1");
  assert.notEqual(settingsCacheKey("u1"), settingsCacheKey("u2"));
});

test("cacheChartSettings：只写 chart 分区，且能读回", () => {
  const storage = memoryStorage();
  cacheChartSettings(
    "u1",
    { chart: { updatedAt: 123, value: { ...DEFAULT_CHART_SETTINGS, range: "6M" } } },
    storage,
  );

  const raw = storage.dump()[settingsCacheKey("u1")];
  assert.ok(raw);
  const parsed = parseSettingsCache(raw);
  assert.equal(parsed.chart?.value.range, "6M");
  assert.equal(parsed.chart?.updatedAt, 123);
});

test("cacheChartSettings：没有 chart 分区时保持缓存原样", () => {
  const storage = memoryStorage();
  cacheChartSettings("u1", {}, storage);
  const parsed = parseSettingsCache(storage.dump()[settingsCacheKey("u1")]);
  assert.equal(parsed.chart, undefined);
});

test("cacheAlerts：写入后能被解析回来", () => {
  const storage = memoryStorage();
  cacheAlerts("u1", [ALERT], storage);

  const raw = storage.dump()[alertsCacheKey("u1")];
  assert.ok(raw);
  const parsed = parseAlertsCache(raw);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].symbol, "AAPL");
});

test("storage 不可用时静默跳过，不抛异常", () => {
  assert.doesNotThrow(() => cacheAlerts("u1", [ALERT], null));
  assert.doesNotThrow(() =>
    cacheChartSettings("u1", { chart: { updatedAt: 1, value: DEFAULT_CHART_SETTINGS } }, null),
  );

  const throwing = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.doesNotThrow(() => cacheAlerts("u1", [ALERT], throwing));
  assert.doesNotThrow(() =>
    cacheChartSettings("u1", { chart: { updatedAt: 1, value: DEFAULT_CHART_SETTINGS } }, throwing),
  );
});

test("scopedStorageKey：登录后落到 per-user key，游客保持共享 key", () => {
  assert.equal(scopedStorageKey("data-insider:alerts:v1", null), "data-insider:alerts:v1");
  assert.equal(scopedStorageKey("data-insider:alerts:v1", ""), "data-insider:alerts:v1");
  assert.equal(
    scopedStorageKey("data-insider:alerts:v1", "u1"),
    "data-insider:user:u1:alerts:v1",
  );
});

test("readScopedRaw：优先读自己的副本，缺失时从共享 key 迁移一次", () => {
  const storage = memoryStorage({ "data-insider:range:v1": "1M" });
  // 首次读取：没有自己的副本 → 回退共享 key，并复制一份
  assert.equal(readScopedRaw("data-insider:range:v1", "u1", storage), "1M");
  assert.equal(storage.dump()["data-insider:user:u1:range:v1"], "1M");

  // 之后各账号独立：u2 迁移时也拿到共享值，之后互不影响
  assert.equal(readScopedRaw("data-insider:range:v1", "u2", storage), "1M");
  writeScopedRaw("data-insider:range:v1", "6M", "u1", storage);
  assert.equal(readScopedRaw("data-insider:range:v1", "u1", storage), "6M");
  assert.equal(readScopedRaw("data-insider:range:v1", "u2", storage), "1M");
  assert.equal(storage.dump()["data-insider:range:v1"], "1M"); // 共享 key 不被污染
});

test("writeScopedRaw：游客写共享 key，登录写自己的 key", () => {
  const storage = memoryStorage();
  writeScopedRaw("data-insider:chart-mode:v1", "candle", null, storage);
  writeScopedRaw("data-insider:chart-mode:v1", "line", "u1", storage);
  const dump = storage.dump();
  assert.equal(dump["data-insider:chart-mode:v1"], "candle");
  assert.equal(dump["data-insider:user:u1:chart-mode:v1"], "line");
});

test("readScopedRaw / writeScopedRaw：storage 不可用或抛异常时不崩", () => {
  assert.equal(readScopedRaw("data-insider:x", "u1", null), null);
  assert.doesNotThrow(() => writeScopedRaw("data-insider:x", "1", "u1", null));

  const throwing = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("quota");
    },
    removeItem: () => undefined,
  };
  assert.equal(readScopedRaw("data-insider:x", "u1", throwing), null);
  assert.doesNotThrow(() => writeScopedRaw("data-insider:x", "1", "u1", throwing));
});

