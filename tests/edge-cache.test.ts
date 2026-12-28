import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";

import { edgeCached, readEdge, writeEdge } from "@/lib/edge-cache";
import { resetYahooAuth, yahooAuth } from "@/lib/yahoo-auth";

const scope = globalThis as { caches?: unknown };
const originalCaches = scope.caches;
const originalFetch = globalThis.fetch;
const originalNow = Date.now;

beforeEach(() => {
  const store = new Map<string, string>();
  scope.caches = {
    default: {
      match: async (key: string) => {
        const body = store.get(key);
        return body === undefined ? undefined : new Response(body);
      },
      put: async (key: string, response: Response) => void store.set(key, await response.text()),
    },
  };
});

afterEach(() => {
  scope.caches = originalCaches;
  globalThis.fetch = originalFetch;
  Date.now = originalNow;
  resetYahooAuth();
});

test("没有 Cache API 时直接加载，不报错", async () => {
  scope.caches = undefined;
  await writeEdge("k", 1, 60);
  assert.equal(await readEdge("k"), null);
  assert.equal(await edgeCached("k", 60, 600, async () => 2), 2);
});

test("新鲜期内共用结果；过期后加载失败时退回旧结果", async () => {
  let calls = 0;
  const ok = async () => ++calls;
  const fail = async (): Promise<number> => {
    throw new Error("down");
  };
  assert.equal(await edgeCached("k", 60, 600, ok), 1);
  assert.equal(await edgeCached("k", 60, 600, ok), 1);
  Date.now = () => originalNow() + 120_000;
  assert.equal(await edgeCached("k", 60, 600, fail), 1);
  assert.equal(await edgeCached("k", 60, 600, ok), 2);
  await assert.rejects(edgeCached("other", 60, 600, fail), /down/);
});

test("不完整的结果不写入共享缓存", async () => {
  await edgeCached("k", 60, 600, async () => "partial", () => false);
  assert.equal(await readEdge("k"), null);
});

test("Yahoo 授权：优先用共享的，被拒绝过的不再用", async () => {
  let handshakes = 0;
  globalThis.fetch = (async (input: unknown) => {
    if (String(input).includes("getcrumb")) return new Response(`new${++handshakes}`);
    return new Response("", { headers: { "set-cookie": "A3=x" } });
  }) as typeof fetch;

  await writeEdge("yahoo-auth", { cookie: "A3=s", crumb: "shared", expiresAt: Date.now() + 60_000 }, 60);
  assert.equal((await yahooAuth()).crumb, "shared");
  assert.equal(handshakes, 0);

  resetYahooAuth();
  assert.equal((await yahooAuth()).crumb, "new1");
  assert.equal((await readEdge<{ crumb: string }>("yahoo-auth"))?.crumb, "new1");
});
