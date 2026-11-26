import { test } from "node:test";
import assert from "node:assert/strict";

import { disableAlertEmails, hasAdminConfig } from "@/lib/db/admin";

const USER_ID = "11111111-1111-4111-8111-111111111111";

async function withEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SECRET_KEY;
  const prevFetch = globalThis.fetch;

  process.env.SUPABASE_URL = "https://db.example.test/";
  process.env.SUPABASE_SECRET_KEY = "service-key";

  try {
    return await fn();
  } finally {
    process.env.SUPABASE_URL = prevUrl;
    process.env.SUPABASE_SECRET_KEY = prevKey;
    globalThis.fetch = prevFetch;
  }
}

test("hasAdminConfig：缺少 URL 或 secret 时为 false", () => {
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SECRET_KEY;
  try {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SECRET_KEY;
    assert.equal(hasAdminConfig(), false);
    process.env.SUPABASE_URL = "https://db.test";
    assert.equal(hasAdminConfig(), false);
    process.env.SUPABASE_SECRET_KEY = "k";
    assert.equal(hasAdminConfig(), true);
  } finally {
    process.env.SUPABASE_URL = prevUrl;
    process.env.SUPABASE_SECRET_KEY = prevKey;
  }
});

test("disableAlertEmails：PATCH 命中就直接结束", async () => {
  await withEnv(async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      return Response.json([{ user_id: USER_ID, email_enabled: false }]);
    }) as typeof fetch;

    await disableAlertEmails(USER_ID);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "PATCH");
    assert.ok(calls[0].url.endsWith(`/rest/v1/notification_preferences?user_id=eq.${USER_ID}`));
    assert.deepEqual(JSON.parse(calls[0].body ?? "{}"), { email_enabled: false });
  });
});

test("disableAlertEmails：没有行时补一条 INSERT", async () => {
  await withEnv(async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? init.body : undefined,
      });
      if ((init?.method ?? "GET") === "PATCH") return Response.json([]);
      return new Response(null, { status: 201 });
    }) as typeof fetch;

    await disableAlertEmails(USER_ID);

    assert.equal(calls.length, 2);
    assert.equal(calls[1].method, "POST");
    assert.ok(calls[1].url.endsWith("/rest/v1/notification_preferences"));
    assert.deepEqual(JSON.parse(calls[1].body ?? "[]"), [
      { user_id: USER_ID, email_enabled: false },
    ]);
  });
});
