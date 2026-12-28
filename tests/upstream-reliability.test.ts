import { afterEach, test } from "node:test";
import assert from "node:assert/strict";

import { clearCache } from "@/lib/cache";
import { loadChart, startYahooCooldown } from "@/lib/market";
import { requestNasdaq } from "@/lib/nasdaq";
import { shareInflight, type InflightEntry } from "@/lib/shared-inflight";
import { extendedItemFromSpark, getQuotes } from "@/lib/yahoo";
import { resetYahooAuth, yahooFetch } from "@/lib/yahoo-auth";

const realFetch = globalThis.fetch;
const never = () => new Promise<never>(() => {});

function mockFetch(handler: (url: string) => Response | Promise<Response>) {
  const urls: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    urls.push(String(input));
    return handler(String(input));
  }) as typeof fetch;
  return urls;
}

afterEach(() => {
  globalThis.fetch = realFetch;
  clearCache();
  resetYahooAuth();
});

test("Yahoo 批量报价：每批最多 20 个代码，结果合并", async () => {
  const symbols = Array.from({ length: 45 }, (_, index) => `T${index}`);
  const sizes: number[] = [];
  mockFetch((url) => {
    if (!url.includes("/spark") || url.includes("includePrePost=true")) return new Response("", { status: 500 });
    const batch = (new URL(url).searchParams.get("symbols") ?? "").split(",");
    sizes.push(batch.length);
    return Response.json({
      spark: {
        result: batch.map((symbol) => ({
          symbol,
          response: [
            {
              meta: { symbol, regularMarketPrice: 10, chartPreviousClose: 9 },
              timestamp: [1_790_000_000],
              indicators: { quote: [{ close: [10] }] },
            },
          ],
        })),
        error: null,
      },
    });
  });
  const data = await getQuotes(symbols);
  assert.deepEqual(sizes.sort((a, b) => b - a), [20, 20, 5]);
  assert.deepEqual(data.quotes.map((quote) => quote.symbol), symbols);
});

test("Nasdaq：5xx 重试一次后成功，持续失败仍报错", async () => {
  let calls = 0;
  mockFetch(() => {
    calls += 1;
    return calls === 1 ? new Response("", { status: 520 }) : Response.json({ data: { ok: true } });
  });
  assert.deepEqual(await requestNasdaq("/x"), { ok: true });

  const urls = mockFetch(() => new Response("", { status: 520 }));
  await assert.rejects(requestNasdaq("/x"), /520/);
  assert.equal(urls.length, 2);
});

test("走势：Yahoo 冷却中且 Nasdaq 520 时，仍会改用 Yahoo", async () => {
  mockFetch((url) => {
    if (url.includes("nasdaq.com")) return new Response("", { status: 520 });
    return Response.json({
      chart: {
        result: [
          {
            meta: { symbol: "NVDA", currency: "USD", regularMarketPrice: 11, chartPreviousClose: 10 },
            timestamp: [1_790_000_000, 1_790_086_400],
            indicators: { quote: [{ open: [10, 10], high: [11, 11], low: [9, 9], close: [10, 11], volume: [1, 1] }] },
          },
        ],
        error: null,
      },
    });
  });
  startYahooCooldown();
  const chart = await loadChart("NVDA", "1M", "1d");
  assert.equal(chart.points.length, 2);
});

test("合并请求：发起方已被取消时由后来者重新加载，正常时只加载一次", async () => {
  const store = new Map<string, InflightEntry>();
  store.set("k", { promise: never(), lastBeat: Date.now() - 3_500, settled: false });
  assert.equal(await shareInflight(store, "k", async () => "fresh"), "fresh");
  assert.equal(store.size, 0);

  // Workers 也可能让等待者直接报错，而不是一直等
  const ended = Promise.reject(new Error("created by a request that has since ended"));
  ended.catch(() => {});
  store.set("k", { promise: ended, lastBeat: Date.now(), settled: false });
  assert.equal(await shareInflight(store, "k", async () => "fresh"), "fresh");

  let runs = 0;
  const run = async () => {
    runs += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return runs;
  };
  assert.deepEqual(await Promise.all([shareInflight(store, "k", run), shareInflight(store, "k", run)]), [1, 1]);

  // 失败要传给所有等待者，并允许下次重试
  const fail = async () => {
    throw new Error("boom");
  };
  const failed = await Promise.allSettled([shareInflight(store, "k", fail), shareInflight(store, "k", fail)]);
  assert.deepEqual(failed.map((item) => item.status), ["rejected", "rejected"]);
  assert.equal(store.size, 0);
});

test("Yahoo 闸门：名额未归还时，后续请求不会永远等待", async () => {
  mockFetch((url) => (url.includes("hang") ? never() : new Response("ok")));
  void yahooFetch("https://example.test/hang");
  void yahooFetch("https://example.test/hang");
  const response = await yahooFetch("https://example.test/ok");
  assert.equal(await response.text(), "ok");
});

const HOUR = 3600;

/** 以常规开盘时间为 0 的一天：盘前 5.5 小时，常规 6.5 小时，盘后 4 小时 */
function sparkDay(open: number) {
  const close = open + 6.5 * HOUR;
  return {
    meta: {
      symbol: "AAPL",
      regularMarketPrice: 100,
      previousClose: 98,
      currentTradingPeriod: {
        pre: { start: open - 5.5 * HOUR, end: open },
        regular: { start: open, end: close },
        post: { start: close, end: close + 4 * HOUR },
      },
    },
    timestamp: [open - HOUR, open + HOUR, close + HOUR, close + 2 * HOUR],
    indicators: { quote: [{ close: [101, 100, 103, null] }] },
  };
}

test("spark 盘前盘后：按时段取最后一笔成交", () => {
  const open = 1_790_000_000;
  const day = sparkDay(open);
  const at = (hours: number) => extendedItemFromSpark(day, open + hours * HOUR);
  assert.equal(at(-1)?.marketState, "PRE");
  assert.equal(at(-1)?.preMarketPrice, 101);
  assert.equal(at(1)?.marketState, "REGULAR");
  assert.equal(at(8)?.marketState, "POST");
  assert.equal(at(8)?.postMarketPrice, 103);
  assert.equal(at(12)?.marketState, "POSTPOST");
  assert.equal(at(12)?.postMarketPrice, 103);
  assert.equal(at(40)?.marketState, "CLOSED");
  assert.equal(at(-10), null);
  assert.equal(extendedItemFromSpark({ ...day, meta: { symbol: "X" } }, open), null);
});

test("crumb 被限流：改用 spark 补盘后价，冷却期内不再换 crumb", async () => {
  const now = Math.floor(Date.now() / 1000);
  const urls = mockFetch((url) => {
    if (url.includes("fc.yahoo.com")) return new Response("", { headers: { "set-cookie": "A3=x; Path=/" } });
    if (url.includes("getcrumb")) return new Response("", { status: 429 });
    return Response.json({
      spark: { result: [{ symbol: "AAPL", response: [sparkDay(now - 8 * HOUR)] }], error: null },
    });
  });
  const [quote] = (await getQuotes(["AAPL"])).quotes;
  assert.equal(quote.session, "post");
  assert.equal(quote.price, 103);
  assert.equal(quote.change, 3);

  clearCache();
  assert.equal((await getQuotes(["AAPL"])).quotes[0].price, 103);
  assert.equal(urls.filter((url) => url.includes("getcrumb")).length, 1);
});
