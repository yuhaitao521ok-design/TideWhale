import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { chat } from "@/lib/llm";
import { clearModelOutcomes } from "@/lib/llm-status";
import { parseFreeQuota } from "@/lib/llm-usage";

const ENV: Record<string, string | undefined> = {
  LLM_PROVIDER: "openrouter",
  LLM_MODEL: "a/first:free",
  LLM_FALLBACK_MODELS: "b/second:free",
  LLM_BASE_URL: undefined,
  LLM_API_KEY: undefined,
  OPENROUTER_API_KEY: "or-test",
  SUPABASE_URL: "https://db.example.test",
  SUPABASE_SECRET_KEY: "service-key",
};

/** 依次用 replies 回答模型请求，返回写入的用量记录 */
async function usageOf(replies: Array<{ status: number; body: unknown }>, recordStatus = 204) {
  clearModelOutcomes();
  const originalFetch = globalThis.fetch;
  const backup = Object.keys(ENV).map((key) => [key, process.env[key]] as const);
  const apply = (entries: ReadonlyArray<readonly [string, string | undefined]>) => {
    for (const [key, value] of entries) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  const records: Array<Record<string, string>> = [];
  let index = 0;
  apply(Object.entries(ENV));
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    if (String(input).endsWith("/rest/v1/rpc/record_llm_call")) {
      records.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: recordStatus });
    }
    const reply = replies[index++];
    return Response.json(reply.body, { status: reply.status });
  }) as typeof fetch;
  try {
    const result = await chat("insight", [{ role: "user", content: "secret prompt" }], {
      feature: "insight",
    }).catch(() => null);
    return { result, records };
  } finally {
    globalThis.fetch = originalFetch;
    apply(backup);
  }
}

const OK = { status: 200, body: { choices: [{ message: { content: "好" } }] } };

test("用量：每次模型请求记一条，换备用模型时两条都记，且不含提示词", async () => {
  const { result, records } = await usageOf([{ status: 429, body: { error: { message: "busy" } } }, OK]);
  assert.equal(result?.content, "好");
  assert.deepEqual(records, [
    { p_feature: "insight", p_model: "a/first:free", p_outcome: "busy" },
    { p_feature: "insight", p_model: "b/second:free", p_outcome: "ok" },
  ]);
});

test("用量：账户额度用完记为 quota；写入失败不影响 AI 回答", async () => {
  const limited = await usageOf([
    { status: 429, body: { error: { message: "Rate limit exceeded: free-models-per-day" } } },
  ]);
  assert.deepEqual(limited.records.map((item) => item.p_outcome), ["quota"]);
  assert.equal((await usageOf([OK], 500)).result?.content, "好");
});

test("parseFreeQuota：字段缺失或异常时返回 null", () => {
  const quota = { used: 12, limit: 50, remaining: 38 };
  assert.deepEqual(parseFreeQuota({ data: { free_model_daily_requests: quota } }), quota);
  assert.equal(parseFreeQuota({ data: {} }), null);
  assert.equal(parseFreeQuota({ data: { free_model_daily_requests: { used: 1 } } }), null);
  assert.equal(parseFreeQuota(null), null);
});

test("迁移：用量表只对 service_role 开放", () => {
  const sql = readFileSync("supabase/migrations/20261228055502_llm_usage.sql", "utf8");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.llm_usage_daily from anon, authenticated/);
  assert.match(sql, /grant select, insert, update, delete on table public\.llm_usage_daily to service_role/);
  assert.match(sql, /revoke all on function public\.record_llm_call\(text, text, text\) from public, anon, authenticated/);
});
