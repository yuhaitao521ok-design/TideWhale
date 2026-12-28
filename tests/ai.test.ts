import { test } from "node:test";
import assert from "node:assert/strict";

import { extractJson } from "@/lib/ai";
import {
  chat,
  hasLlmConfig,
  insightModelChoices,
  LLM_MODEL_UNAVAILABLE_MESSAGE,
  LLM_QUOTA_MESSAGE,
  resolveConfig,
  type LlmError,
} from "@/lib/llm";
import {
  clearModelOutcomes,
  parsePublicState,
  preferHealthyModels,
  recordModelOutcome,
  resolveModelStatus,
} from "@/lib/llm-status";

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const backup: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    backup[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(backup)) {
      if (backup[key] === undefined) delete process.env[key];
      else process.env[key] = backup[key];
    }
  }
}

test("extractJson：容忍 ```json 包裹与前后说明文字", () => {
  assert.deepEqual(extractJson<{ a: number }>('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson<{ a: number }>('好的，结果如下： {"a":2} 希望有帮助'), { a: 2 });
});

test("extractJson：无法解析时返回 null", () => {
  assert.equal(extractJson("这不是 JSON"), null);
  assert.equal(extractJson("{broken"), null);
});

const CLEAN_ENV: Record<string, string | undefined> = {
  LLM_PROVIDER: undefined,
  LLM_MODEL: undefined,
  LLM_BASE_URL: undefined,
  LLM_API_KEY: undefined,
  QUOTE_LLM_PROVIDER: undefined,
  QUOTE_LLM_MODEL: undefined,
  QUOTE_LLM_BASE_URL: undefined,
  DEEPSEEK_API_KEY: undefined,
  PERPLEXITY_API_KEY: undefined,
  CUSTOM_LLM_API_KEY: undefined,
  OPENROUTER_API_KEY: undefined,
  LLM_FALLBACK_MODELS: undefined,
};

test("默认配置：insight 用 perplexity，quote 用 deepseek", () => {
  withEnv(CLEAN_ENV, () => {
    const insight = resolveConfig("insight");
    assert.equal(insight.provider, "perplexity");
    assert.equal(insight.model, "sonar");
    assert.equal(insight.webSearch, true);
    assert.equal(insight.endpoint, "https://api.perplexity.ai/chat/completions");

    const quote = resolveConfig("quote");
    assert.equal(quote.provider, "deepseek");
    assert.equal(quote.model, "deepseek-flash");
    assert.equal(quote.webSearch, false);
    assert.equal(quote.endpoint, "https://api.deepseek.com/chat/completions");
  });
});

test("环境变量可切换 provider / model，legacy PERPLEXITY_API_KEY 仍生效", () => {
  withEnv(
    {
      ...CLEAN_ENV,
      LLM_PROVIDER: "deepseek",
      LLM_MODEL: "deepseek-v4.1-flash-1017",
      PERPLEXITY_API_KEY: undefined,
      DEEPSEEK_API_KEY: "sk-test",
      LLM_API_KEY: undefined,
      QUOTE_LLM_PROVIDER: undefined,
      QUOTE_LLM_MODEL: undefined,
    },
    () => {
      const insight = resolveConfig("insight");
      assert.equal(insight.provider, "deepseek");
      assert.equal(insight.model, "deepseek-v4.1-flash-1017");
      assert.equal(insight.apiKey, "sk-test");
      assert.equal(hasLlmConfig("insight"), true);
    },
  );

  withEnv(
    { ...CLEAN_ENV, PERPLEXITY_API_KEY: "pplx-old" },
    () => {
      const insight = resolveConfig("insight");
      assert.equal(insight.provider, "perplexity");
      assert.equal(insight.apiKey, "pplx-old");
    },
  );
});

test("custom provider 必须给出 LLM_BASE_URL 才算可用", () => {
  withEnv(
    {
      ...CLEAN_ENV,
      QUOTE_LLM_PROVIDER: "custom",
      QUOTE_LLM_MODEL: "mimo-v2.6-pro",
      CUSTOM_LLM_API_KEY: "key",
    },
    () => {
      const quote = resolveConfig("quote");
      assert.equal(quote.provider, "custom");
      assert.equal(quote.model, "mimo-v2.6-pro");
      assert.equal(quote.endpoint, "");
      assert.equal(hasLlmConfig("quote"), false);
    },
  );

  withEnv(
    {
      ...CLEAN_ENV,
      QUOTE_LLM_PROVIDER: "custom",
      QUOTE_LLM_MODEL: "mimo-v2.6-pro",
      QUOTE_LLM_BASE_URL: "https://example.com/v1/chat/completions",
      CUSTOM_LLM_API_KEY: "key",
    },
    () => {
      const quote = resolveConfig("quote");
      assert.equal(quote.endpoint, "https://example.com/v1/chat/completions");
      assert.equal(hasLlmConfig("quote"), true);
    },
  );
});

const OPENROUTER_ENV: Record<string, string | undefined> = {
  ...CLEAN_ENV,
  LLM_FALLBACK_MODELS: "google/gemma-4-31b-it:free",
  LLM_PROVIDER: "openrouter",
  OPENROUTER_API_KEY: "or-test",
};

/** 用假的 fetch 跑一次 chat()，返回结果（或抛出的错误）与实际发出的请求 */
async function runChat(
  status: number,
  body: unknown,
  next?: { status: number; body: unknown },
  model?: string,
) {
  clearModelOutcomes();
  const originalFetch = globalThis.fetch;
  const backup = Object.fromEntries(Object.keys(OPENROUTER_ENV).map((key) => [key, process.env[key]]));
  const apply = (vars: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(vars)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  let sent: Record<string, unknown> = {};
  const models: unknown[] = [];
  let url = "";
  apply(OPENROUTER_ENV);
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    url = String(input);
    sent = JSON.parse(String(init?.body));
    models.push(sent.model);
    const reply = models.length > 1 && next ? next : { status, body };
    return Response.json(reply.body, { status: reply.status });
  }) as typeof fetch;
  try {
    const result = await chat("insight", [{ role: "user", content: "hi" }], { feature: "insight", maxTokens: 700, model });
    return { result, error: null, sent, url, models };
  } catch (error) {
    return { result: null, error: error as LlmError, sent, url, models };
  } finally {
    globalThis.fetch = originalFetch;
    apply(backup);
  }
}

test("openrouter：专用 Key 不会泄给 quote 用途的 deepseek", () => {
  withEnv(OPENROUTER_ENV, () => {
    const insight = resolveConfig("insight");
    assert.equal(insight.endpoint, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(insight.model, "prime-intellect/intellect-4:free");
    assert.equal(insight.webSearch, false);
    assert.equal(hasLlmConfig("insight"), true);
    assert.equal(resolveConfig("quote").apiKey, "");
    assert.equal(hasLlmConfig("quote"), false);
  });
});

test("openrouter：低强度思考与预留 token，并返回实际作答的模型", async () => {
  const { result, sent, url } = await runChat(200, {
    model: "google/gemma-4-31b-it:free",
    choices: [{ message: { content: "ok" } }],
  });
  assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(sent.model, "prime-intellect/intellect-4:free");
  assert.deepEqual(sent.reasoning, { effort: "low", exclude: true });
  assert.equal(sent.max_tokens, 3700);
  assert.equal(result?.model, "google/gemma-4-31b-it:free");
});

test("openrouter：额度用完（含 HTTP 200 里的错误）统一为 429 rate_limited", async () => {
  for (const [status, body] of [
    [429, { error: { code: 429, message: "limit" } }],
    [402, { error: { code: 402, message: "credits" } }],
    [200, { choices: [{ message: { content: "半截" }, error: { code: 429, message: "limit" } }] }],
  ] as const) {
    const { error } = await runChat(status, body);
    assert.equal(error?.status, 429);
    assert.equal(error?.code, "rate_limited");
    assert.equal(error?.message, LLM_QUOTA_MESSAGE);
  }
});

test("openrouter：限流时日志记录真实原因，且不含密钥和提示词", async () => {
  const originalWarn = console.warn;
  const lines: string[] = [];
  console.warn = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    await runChat(429, {
      error: { code: 429, message: "free-models-per-day", metadata: { provider_name: "Decart" } },
    });
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(lines.length, 1);
  assert.match(lines[0], /"model":"prime-intellect\/intellect-4:free","status":429/);
  assert.match(lines[0], /free-models-per-day/);
  assert.match(lines[0], /Decart/);
  assert.doesNotMatch(lines[0], /or-test|"hi"/);
});

test("openrouter：主模型拥挤、下线或返回空内容时切换到备用模型", async () => {
  const ok = { status: 200, body: { choices: [{ message: { content: "ok" } }] } };
  for (const [status, body] of [
    [429, { error: { code: 429, message: "Provider returned error" } }],
    [400, { error: { code: 400, message: "not a valid model ID" } }],
    [403, { error: { code: 403, message: "region" } }],
    [404, { error: { code: 404, message: "No endpoints found" } }],
    [503, { error: { code: 503, message: "down" } }],
    [200, { choices: [{ message: { content: "" } }] }],
  ] as const) {
    const { result, models } = await runChat(status, body, ok);
    assert.deepEqual(models, ["prime-intellect/intellect-4:free", "google/gemma-4-31b-it:free"]);
    assert.equal(result?.content, "ok");
    assert.equal(result?.model, "google/gemma-4-31b-it:free");
  }
});

test("openrouter：账户级限制或密钥错误时不再尝试其他模型", async () => {
  for (const [status, message] of [
    [402, "credits"],
    [429, "Rate limit exceeded: free-models-per-day"],
    [401, "bad key"],
  ] as const) {
    const { models } = await runChat(status, { error: { code: status, message } });
    assert.equal(models.length, 1);
  }
});

test("openrouter：主模型限流、备用模型不可用时仍提示稍后再试", async () => {
  const { error, models } = await runChat(
    429,
    { error: { code: 429, message: "busy" } },
    { status: 404, body: { error: { code: 404, message: "No endpoints found" } } },
  );
  assert.equal(models.length, 2);
  assert.equal(error?.status, 429);
  assert.equal(error?.message, LLM_QUOTA_MESSAGE);
});

test("上游 401 不会原样透传成「未登录」", async () => {
  const { error } = await runChat(401, { error: { code: 401, message: "bad key" } });
  assert.equal(error?.status, 502);
});

test("openrouter：用户指定模型时只用该模型，失败给出换模型的提示", async () => {
  const picked = "google/gemma-4-31b-it:free";
  const { error, models } = await runChat(429, { error: { code: 429, message: "busy" } }, undefined, picked);
  assert.deepEqual(models, [picked]);
  assert.equal(error?.status, 429);
  assert.equal(error?.message, LLM_MODEL_UNAVAILABLE_MESSAGE);
  assert.equal(resolveModelStatus(picked, { name: null, online: true }), "busy");

  // 账户额度用完时换模型没用，不能建议用户换
  const account = await runChat(402, { error: { code: 402, message: "credits" } }, undefined, picked);
  assert.equal(account.error?.message, LLM_QUOTA_MESSAGE);
  assert.equal(resolveModelStatus(picked, { name: null, online: true }), "online");
});

test("可选模型：仅 openrouter 提供，主模型在前", () => {
  withEnv(OPENROUTER_ENV, () => {
    assert.deepEqual(insightModelChoices(), ["prime-intellect/intellect-4:free", "google/gemma-4-31b-it:free"]);
  });
  withEnv(CLEAN_ENV, () => assert.deepEqual(insightModelChoices(), []));
});

test("模型状态：真实调用结果优先于公开状态，过期后失效", () => {
  clearModelOutcomes();
  const online = { name: null, online: true };
  assert.equal(resolveModelStatus("m", null), "unknown");
  assert.equal(resolveModelStatus("m", online), "online");
  assert.equal(resolveModelStatus("m", { name: null, online: false }), "unavailable");
  recordModelOutcome("m", "ok", 0);
  assert.equal(resolveModelStatus("m", online, 1_000), "available");
  recordModelOutcome("m", "busy", 0);
  assert.equal(resolveModelStatus("m", online, 1_000), "busy");
  assert.deepEqual(preferHealthyModels(["m", "n"], 1_000), ["n", "m"]);
  assert.equal(resolveModelStatus("m", online, 11 * 60_000), "online");
  assert.deepEqual(preferHealthyModels(["m", "n"], 11 * 60_000), ["m", "n"]);
  clearModelOutcomes();
});

test("模型公开状态：解析名称，在线率优先于 status", () => {
  const parse = (endpoints: unknown[]) =>
    parsePublicState({ data: { name: "Prime Intellect: INTELLECT-4 (free)", endpoints } });
  assert.deepEqual(parse([{ status: 0, uptime_last_30m: 100 }]), { name: "INTELLECT-4", online: true });
  assert.equal(parse([{ status: -2, uptime_last_30m: 100 }]).online, true);
  assert.equal(parse([{ status: -5, uptime_last_30m: 0 }]).online, false);
  assert.equal(parse([{ status: 0, uptime_last_30m: null }]).online, true);
  assert.equal(parse([]).online, false);
  assert.deepEqual(parsePublicState(null), { name: null, online: false });
});
