import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_RESEARCH_SYMBOLS,
  parseResearchPool,
  parseResearchPoolCache,
  pickResearchSymbols,
  researchPoolCacheKey,
  sameResearchSymbols,
  sanitizeResearchSymbols,
  serializeResearchPoolCache,
} from "@/lib/research-pool-cloud";

test("sanitizeResearchSymbols：大写化、去重、保持顺序", () => {
  const cleaned = sanitizeResearchSymbols([" aapl ", "MSFT", "aapl", 42, "bad symbol", "BRK.B"]);
  assert.deepEqual(cleaned, ["AAPL", "MSFT", "BRK.B"]);
});

test("sanitizeResearchSymbols：非数组返回空，超过上限截断", () => {
  assert.deepEqual(sanitizeResearchSymbols(null), []);
  assert.deepEqual(sanitizeResearchSymbols("AAPL"), []);

  const many = Array.from({ length: MAX_RESEARCH_SYMBOLS + 5 }, (_, index) => `S${index}`);
  assert.equal(sanitizeResearchSymbols(many).length, MAX_RESEARCH_SYMBOLS);
});

test("parseResearchPool：还原本地模型，脏数据回退默认值", () => {
  const pool = parseResearchPool({
    id: "11111111-1111-4111-8111-111111111111",
    name: "  My Research ",
    version: 7.9,
    symbols: ["aapl", "msft"],
  });
  assert.ok(pool);
  assert.equal(pool.id, "11111111-1111-4111-8111-111111111111");
  assert.equal(pool.name, "My Research");
  assert.equal(pool.version, 7);
  assert.deepEqual(pool.symbols, ["AAPL", "MSFT"]);

  assert.equal(parseResearchPool(null), null);
  assert.equal(parseResearchPool([]), null);

  const fallback = parseResearchPool({ symbols: "AAPL", version: -3 });
  assert.ok(fallback);
  assert.equal(fallback.name, "My Research");
  assert.equal(fallback.version, 0);
  assert.deepEqual(fallback.symbols, []);
});

test("sameResearchSymbols：顺序敏感", () => {
  assert.equal(sameResearchSymbols(["AAPL", "MSFT"], ["AAPL", "MSFT"]), true);
  assert.equal(sameResearchSymbols(["AAPL", "MSFT"], ["MSFT", "AAPL"]), false);
  assert.equal(sameResearchSymbols(["AAPL"], ["AAPL", "MSFT"]), false);
});

test("pickResearchSymbols：云端优先，其次账号缓存（空缓存也算权威），最后本地", () => {
  assert.deepEqual(pickResearchSymbols(["AAPL"], ["MSFT"], ["NVDA"]), ["AAPL"]);
  assert.deepEqual(pickResearchSymbols([], ["MSFT"], ["NVDA"]), ["MSFT"]);
  assert.deepEqual(pickResearchSymbols([], [], ["NVDA"]), []);
  assert.deepEqual(pickResearchSymbols([], null, ["NVDA"]), ["NVDA"]);
  assert.deepEqual(pickResearchSymbols([], null, []), []);
});

test("缓存：按账号分 key，序列化后仍会清洗，没有缓存返回 null", () => {
  assert.equal(
    researchPoolCacheKey("11111111-1111-4111-8111-111111111111"),
    "data-insider:user:11111111-1111-4111-8111-111111111111:research-pool:v1",
  );

  assert.deepEqual(parseResearchPoolCache(serializeResearchPoolCache(["aapl", "MSFT", "aapl"])), [
    "AAPL",
    "MSFT",
  ]);
  assert.deepEqual(parseResearchPoolCache("[]"), []);
  assert.equal(parseResearchPoolCache("nope"), null);
  assert.equal(parseResearchPoolCache(null), null);
  assert.equal(parseResearchPoolCache(JSON.stringify({ symbols: ["AAPL"] })), null);
});
