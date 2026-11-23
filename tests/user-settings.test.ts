import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_SETTINGS_BYTES,
  chartSection,
  exceedsSettingsLimit,
  parseSettingsCache,
  pickNewerSection,
  sanitizeChartSettings,
  sanitizeSettingsData,
  serializeSettingsCache,
  type SettingsData,
} from "@/lib/user-settings";

test("sanitizeChartSettings：合法值归一化，保留周期与间隔", () => {
  const value = sanitizeChartSettings({
    range: "1M",
    mode: "candle",
    intervals: { "1M": "1d", "1D": "5m", "3M": "1mo" },
    indicators: [{ type: "MA", params: { lines: 2, period1: 5, period2: 20 } }],
  });

  assert.ok(value);
  assert.equal(value.range, "1M");
  assert.equal(value.mode, "candle");
  assert.equal(value.intervals["1M"], "1d");
  assert.equal(value.intervals["1D"], "5m");
  assert.equal(value.indicators.length, 1);
  assert.equal(value.indicators[0].type, "MA");
});

test("sanitizeChartSettings：丢弃该周期不允许的间隔组合", () => {
  const value = sanitizeChartSettings({
    range: "1D",
    mode: "line",
    intervals: { "1D": "1d" },
  });

  assert.ok(value);
  // 1D 只能选分时，1d 必须被丢掉
  assert.deepEqual(value.intervals, {});
});

test("sanitizeChartSettings：非法 range / mode / 非对象返回 null", () => {
  assert.equal(sanitizeChartSettings(null), null);
  assert.equal(sanitizeChartSettings("1M"), null);
  assert.equal(sanitizeChartSettings({ range: "10Y", mode: "line" }), null);
  assert.equal(sanitizeChartSettings({ range: "1M", mode: "area" }), null);
});

test("sanitizeSettingsData：只保留已知分区并规范 updatedAt", () => {
  const data = sanitizeSettingsData({
    chart: {
      updatedAt: 1760000000000.9,
      value: { range: "1Y", mode: "line" },
    },
    alerts: { updatedAt: 1, value: { evil: true } },
    watchlist: "nope",
  });

  assert.deepEqual(Object.keys(data), ["chart"]);
  assert.equal(data.chart?.updatedAt, 1760000000000);
  assert.equal(data.chart?.value.range, "1Y");
});

test("sanitizeSettingsData：updatedAt 缺失或非法时归零", () => {
  const data = sanitizeSettingsData({
    chart: { updatedAt: "yesterday", value: { range: "1M", mode: "line" } },
  });
  assert.equal(data.chart?.updatedAt, 0);
});

test("pickNewerSection：缺失、领先与相同时间戳", () => {
  const older = chartSection({ range: "1M", mode: "line", intervals: {}, indicators: [] }, 100);
  const newer = chartSection({ range: "1Y", mode: "candle", intervals: {}, indicators: [] }, 200);

  assert.equal(pickNewerSection(undefined, undefined), "none");
  assert.equal(pickNewerSection(older, undefined), "local");
  assert.equal(pickNewerSection(undefined, newer), "remote");
  assert.equal(pickNewerSection(older, newer), "remote");
  assert.equal(pickNewerSection(newer, older), "local");
  assert.equal(pickNewerSection(newer, newer), "none");
});

test("chartSection：负数或 NaN 时间戳归零", () => {
  const value = { range: "1M" as const, mode: "line" as const, intervals: {}, indicators: [] };
  assert.equal(chartSection(value, -5).updatedAt, 0);
  assert.equal(chartSection(value, Number.NaN).updatedAt, 0);
});

test("缓存序列化：解析失败或畸形数据回退为空对象", () => {
  const sections: SettingsData = {
    chart: chartSection(
      { range: "3M", mode: "candle", intervals: { "3M": "1d" }, indicators: [] },
      1234,
    ),
  };

  const roundTrip = parseSettingsCache(serializeSettingsCache(sections));
  assert.equal(roundTrip.chart?.updatedAt, 1234);
  assert.equal(roundTrip.chart?.value.mode, "candle");

  assert.deepEqual(parseSettingsCache("not json"), {});
  assert.deepEqual(parseSettingsCache(null), {});
  assert.deepEqual(parseSettingsCache('{"chart":42}'), {});
});

test("exceedsSettingsLimit：超过 16KB 判定为超限", () => {
  const small: SettingsData = {
    chart: chartSection({ range: "1M", mode: "line", intervals: {}, indicators: [] }, 1),
  };
  assert.equal(exceedsSettingsLimit(small), false);

  const huge = {
    chart: { updatedAt: 1, value: { padding: "x".repeat(MAX_SETTINGS_BYTES + 10) } },
  } as unknown as SettingsData;
  assert.equal(exceedsSettingsLimit(huge), true);
});
