import { test } from "node:test";
import assert from "node:assert/strict";

import { probeSupabaseAuth } from "@/lib/health-probe";

async function withAuthEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  const prevFetch = globalThis.fetch;

  process.env.SUPABASE_URL = "https://db.example.test/";
  process.env.SUPABASE_PUBLISHABLE_KEY = "publishable-key";

  try {
    return await fn();
  } finally {
    process.env.SUPABASE_URL = prevUrl;
    process.env.SUPABASE_PUBLISHABLE_KEY = prevKey;
    globalThis.fetch = prevFetch;
  }
}

test("probeSupabaseAuth：第一次超时后重试成功", async () => {
  await withAuthEnv(async () => {
    let calls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls += 1;
      assert.match(String(input), /\/auth\/v1\/health$/);
      if (calls === 1) {
        const error = new Error("The operation was aborted due to timeout");
        error.name = "TimeoutError";
        throw error;
      }
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    const reachable = await probeSupabaseAuth({ retryMs: 0 });
    assert.equal(reachable, true);
    assert.equal(calls, 2);
  });
});

test("probeSupabaseAuth：两次都失败才判定不可达", async () => {
  await withAuthEnv(async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response("nope", { status: 503 });
    }) as typeof fetch;

    const reachable = await probeSupabaseAuth({ retryMs: 0 });
    assert.equal(reachable, false);
    assert.equal(calls, 2);
  });
});

test("probeSupabaseAuth：第一次 200 不再重试", async () => {
  await withAuthEnv(async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response("ok", { status: 200 });
    }) as typeof fetch;

    const reachable = await probeSupabaseAuth({ retryMs: 0 });
    assert.equal(reachable, true);
    assert.equal(calls, 1);
  });
});
