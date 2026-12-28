import { test } from "node:test";
import assert from "node:assert/strict";

import { getEarningsCalendar, getEarningsDetail, parseMoney, parseStatement } from "@/lib/earnings";
import { parseYahooCalendar, parseYahooEps, parseYahooStatements } from "@/lib/earnings-yahoo";
import { resetYahooAuth } from "@/lib/yahoo-auth";

const COLUMNS = [
  "ticker", "companyshortname", "intradaymarketcap", "eventname",
  "startdatetime", "startdatetimetype", "epsestimate",
].map((id) => ({ id }));

const CALENDAR = {
  columns: COLUMNS,
  rows: [
    ["AAPL", "Apple Inc.", 5e12, "Q1 2027 Earnings Announcement", "2027-01-28T21:00:00.000Z", "AMC", 2.92],
    ["RHHVF", "Roche Holding AG", 3e11, null, "2027-01-28T10:00:00.000Z", "TNS", null],
    ["MU", "Micron", 8e11, null, "2027-01-28T21:01:00.000Z", "TAS", 38.4],
    ["GIS", "General Mills", 1e10, null, "2027-01-28T12:00:00.000Z", "TAS", 0.94],
    ["XYZ", "Unknown", null, null, "2027-01-28T10:00:00.000Z", "TNS", null],
  ],
};

/** Nasdaq 一律 520；Yahoo 由 handler 决定 */
async function withUpstream(yahoo: (url: string) => Response, run: () => Promise<void>) {
  const original = globalThis.fetch;
  resetYahooAuth();
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (url.includes("api.nasdaq.com")) return new Response("", { status: 520 });
    if (url.includes("fc.yahoo.com")) return new Response("", { headers: { "set-cookie": "A3=x" } });
    if (url.includes("getcrumb")) return new Response("crumb");
    return yahoo(url);
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = original;
    resetYahooAuth();
  }
}

test("parseMoney：会计写法的负数、缺失值", () => {
  assert.equal(parseMoney("($0.10)"), -0.1);
  assert.equal(parseMoney("$1,234.5"), 1234.5);
  assert.equal(parseMoney("N/A"), null);
});

test("parseStatement：Nasdaq 报表从千美元换算成美元", () => {
  const table = {
    headers: { value1: "Period Ending:", value2: "9/26/2026" },
    rows: [{ value1: "Total Revenue", value2: "$478,834,000" }],
  };
  assert.equal(parseStatement("利润表", table)?.rows[0].values[0], 478_834_000_000);
});

test("Yahoo 日历：时段、财季正确，去掉场外外国股票", () => {
  const rows = parseYahooCalendar(CALENDAR, "2027-01-28");
  assert.deepEqual(rows.map((row) => [row.symbol, row.session]), [
    ["AAPL", "post"], ["MU", "post"], ["GIS", "pre"], ["XYZ", "unknown"],
  ]);
  assert.equal(rows[0].fiscalQuarterEnding, "Q1 2027");
  assert.equal(rows[0].epsForecast, 2.92);
});

test("Yahoo EPS：从新到旧，百分比换算，只取未来季度", () => {
  const { surprise, forecast } = parseYahooEps({
    earningsHistory: {
      history: [
        { quarter: { fmt: "2026-06-30" }, epsActual: { raw: 2.02 }, epsEstimate: { raw: 1.89 }, surprisePercent: { raw: 0.0674 } },
        { quarter: { fmt: "2026-09-30" }, epsActual: { raw: 2.1 }, epsEstimate: { raw: 1.98 }, surprisePercent: { raw: 0.058 } },
      ],
    },
    earningsTrend: {
      trend: [
        { period: "0q", endDate: "2026-12-31", earningsEstimate: { avg: { raw: 2.9 }, numberOfAnalysts: { raw: 25 } } },
        { period: "0y", endDate: "2027-09-30", earningsEstimate: { avg: { raw: 9 } } },
      ],
    },
  });
  assert.deepEqual(surprise.map((row) => row.fiscalQuarterEnd), ["Sep 2026", "Jun 2026"]);
  assert.ok(Math.abs((surprise[0].surprisePercent ?? 0) - 5.8) < 1e-9);
  assert.deepEqual(forecast.map((row) => [row.fiscalEnd, row.estimates]), [["Dec 2026", 25]]);
});

test("Yahoo 报表：新的期次在前，没有数据的科目不显示", () => {
  const point = (asOfDate: string, raw: number) => ({ asOfDate, reportedValue: { raw } });
  const statements = parseYahooStatements([
    { meta: { type: ["annualNetIncome"] }, annualNetIncome: [point("2025-09-30", 1), null, point("2026-09-30", 2)] },
    { meta: { type: ["annualGrossProfit"] } },
  ]);
  assert.deepEqual(statements.income?.periods, ["2026-09-30", "2025-09-30"]);
  assert.deepEqual(statements.income?.rows, [{ label: "Net Income", values: [2, 1] }]);
  assert.equal(statements.balance, null);
});

test("Nasdaq 520 时日历改用 Yahoo", async () => {
  await withUpstream(
    () => Response.json({ finance: { result: [{ total: 5, documents: [CALENDAR] }] } }),
    async () => {
      const data = await getEarningsCalendar("2027-01-28");
      assert.equal(data.rows.length, 4);
    },
  );
});

test("两个数据源都失败时报错，不返回空的公司财报", async () => {
  await withUpstream(
    () => new Response("", { status: 500 }),
    async () => {
      await assert.rejects(getEarningsDetail("ZZZT"), /暂时不可用/);
    },
  );
});

test("EPS 请求失败、报表又是空的，也要报错", async () => {
  await withUpstream(
    (url) =>
      url.includes("timeseries")
        ? Response.json({ timeseries: { result: [] } })
        : new Response("", { status: 500 }),
    async () => {
      await assert.rejects(getEarningsDetail("ZZZU"), /暂时不可用/);
    },
  );
});
