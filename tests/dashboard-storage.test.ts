import { test } from "node:test";
import assert from "node:assert/strict";

import {
  alertsCacheKey,
  cacheAlerts,
  cacheChartSettings,
  settingsCacheKey,
  watchlistActiveKey,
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
  };
  assert.doesNotThrow(() => cacheAlerts("u1", [ALERT], throwing));
  assert.doesNotThrow(() =>
    cacheChartSettings("u1", { chart: { updatedAt: 1, value: DEFAULT_CHART_SETTINGS } }, throwing),
  );
});
