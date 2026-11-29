import { test } from "node:test";
import assert from "node:assert/strict";

import { isCryptoSymbol, rescueQuotes } from "@/lib/quotes-rescue";
import type { Quote } from "@/lib/types";

function quote(symbol: string, price: number): Quote {
  return {
    symbol,
    name: symbol,
    price,
    previousClose: null,
    change: null,
    changePercent: null,
    currency: "USD",
    exchange: "NasdaqGS",
    marketTime: null,
    sparkline: [],
    source: "yahoo",
    estimated: false,
  };
}

test("isCryptoSymbol：识别加密对，放过普通代码", () => {
  assert.equal(isCryptoSymbol("BTC-USD"), true);
  assert.equal(isCryptoSymbol("ETH-USD"), true);
  assert.equal(isCryptoSymbol("AAPL"), false);
  assert.equal(isCryptoSymbol("DX-Y.NYB"), false);
  assert.equal(isCryptoSymbol("BRK-B"), false);
});

test("rescueQuotes：部分成功时返回成功项，失败项按输入顺序", async () => {
  const result = await rescueQuotes({
    symbols: ["AAPL", "BTC-USD", "SKHY"],
    attempt: async (symbol) => {
      if (symbol === "BTC-USD") throw new Error("chart failed");
      if (symbol === "SKHY") return null; // 脏数据 / 空结果
      return quote(symbol, 100);
    },
  });

  assert.deepEqual(result.quotes.map((item) => item.symbol), ["AAPL"]);
  assert.deepEqual(result.failed, ["BTC-USD", "SKHY"]);
});

test("rescueQuotes：价格非法（0 / NaN）视为失败", async () => {
  const result = await rescueQuotes({
    symbols: ["A", "B"],
    attempt: async (symbol) => quote(symbol, symbol === "A" ? 0 : Number.NaN),
  });
  assert.equal(result.quotes.length, 0);
  assert.deepEqual(result.failed, ["A", "B"]);
});

test("rescueQuotes：结果按输入顺序（并发不改变顺序）", async () => {
  const result = await rescueQuotes({
    symbols: ["C", "A", "B"],
    concurrency: 3,
    attempt: async (symbol) => {
      // 故意让后发的先完成
      await new Promise((resolve) => setTimeout(resolve, symbol === "C" ? 0 : 5));
      return quote(symbol, 10);
    },
  });
  assert.deepEqual(result.quotes.map((item) => item.symbol), ["C", "A", "B"]);
});

test("rescueQuotes：去重与空输入", async () => {
  const calls: string[] = [];
  const result = await rescueQuotes({
    symbols: ["AAPL", "AAPL"],
    attempt: async (symbol) => {
      calls.push(symbol);
      return quote(symbol, 1);
    },
  });
  assert.deepEqual(calls, ["AAPL"]);
  assert.equal(result.quotes.length, 1);

  const empty = await rescueQuotes({ symbols: [], attempt: async () => null });
  assert.deepEqual(empty, { quotes: [], failed: [] });
});
