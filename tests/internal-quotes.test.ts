import { test } from "node:test";
import assert from "node:assert/strict";

import { loadInternalQuotes, type QuoteLoader } from "@/lib/internal-quotes";

function loader(impl: QuoteLoader): QuoteLoader {
  return impl;
}

test("loadInternalQuotes：整批成功时原样返回", async () => {
  const result = await loadInternalQuotes(
    ["AAPL", "MSFT"],
    loader(async (symbols) => ({
      quotes: symbols.map((symbol) => ({ symbol, price: 10 })),
      errors: [],
      fetchedAt: "t",
      provider: "yahoo",
      stale: false,
    })),
  );
  assert.deepEqual(
    result.quotes.map((quote) => quote.symbol),
    ["AAPL", "MSFT"],
  );
  assert.deepEqual(result.errors, []);
});

test("loadInternalQuotes：部分缺失时逐符号补齐，失败项进 errors", async () => {
  const calls: string[][] = [];
  const result = await loadInternalQuotes(
    ["BTC-USD", "SKHY"],
    loader(async (symbols) => {
      calls.push(symbols);
      if (symbols.length === 2) {
        return {
          quotes: [{ symbol: "SKHY", price: 12.5 }],
          errors: [{ symbol: "BTC-USD", message: "nasdaq skip" }],
          fetchedAt: "t",
          provider: "nasdaq",
          stale: false,
        };
      }
      if (symbols[0] === "BTC-USD") {
        throw new Error("chart failed");
      }
      return {
        quotes: [{ symbol: symbols[0], price: 1 }],
        errors: [],
        fetchedAt: "t",
        provider: "yahoo",
        stale: false,
      };
    }),
  );

  assert.deepEqual(result.quotes, [{ symbol: "SKHY", price: 12.5 }]);
  assert.equal(result.errors.some((item) => item.symbol === "BTC-USD"), true);
  assert.deepEqual(calls[0], ["BTC-USD", "SKHY"]);
  assert.deepEqual(calls[1], ["BTC-USD"]);
});

test("loadInternalQuotes：整批抛错后逐符号，健康代码仍返回", async () => {
  const result = await loadInternalQuotes(
    ["BTC-USD", "SKHY"],
    loader(async (symbols) => {
      if (symbols.length > 1) throw new Error("batch 502");
      if (symbols[0] === "BTC-USD") throw new Error("btc failed");
      return {
        quotes: [{ symbol: "SKHY", price: 9 }],
        errors: [],
        fetchedAt: "t",
        provider: "yahoo",
        stale: false,
      };
    }),
  );

  assert.deepEqual(result.quotes, [{ symbol: "SKHY", price: 9 }]);
  assert.equal(result.errors[0]?.symbol, "BTC-USD");
});

test("loadInternalQuotes：全部失败才抛错", async () => {
  await assert.rejects(
    () =>
      loadInternalQuotes(
        ["BTC-USD", "SKHY"],
        loader(async () => {
          throw new Error("down");
        }),
      ),
    /down|取不到报价|不可用/,
  );
});
