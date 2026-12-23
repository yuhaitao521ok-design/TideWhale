import { test } from "node:test";
import assert from "node:assert/strict";

import { runAlertCycle, type Env } from "../workers/alerts/src/index";
import { chunk, parseEvaluateResult, quotesToPayload } from "../workers/alerts/src/payload";

const ENV: Env = {
  SUPABASE_URL: "https://db.example.test/",
  SUPABASE_SECRET_KEY: "service-key",
  MAIN_WORKER_URL: "https://app.example.test/",
  INTERNAL_API_TOKEN: "internal-token",
  ALERT_BATCH_SIZE: "2",
};

test("chunk：按批切分，不产生空批", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 3), []);
  assert.deepEqual(chunk([1], 0), [[1]]);
});

test("quotesToPayload：清洗代码与价格，丢弃非法项", () => {
  assert.deepEqual(
    quotesToPayload([
      { symbol: " aapl ", price: 210.5 },
      { symbol: "msft", price: "0" },
      { symbol: "bad symbol", price: 10 },
      { symbol: "NVDA", price: null },
      null,
      42,
    ]),
    [{ symbol: "AAPL", price: 210.5 }],
  );
  assert.deepEqual(quotesToPayload(null), []);
});

test("parseEvaluateResult：丢弃非法触发项，默认值安全", () => {
  const parsed = parseEvaluateResult({
    evaluated: 3.9,
    quietDeferred: 2.2,
    minute: 123.7,
    triggered: [
      {
        eventId: "e1",
        alertId: "a1",
        userId: "u1",
        symbol: "AAPL",
        direction: "above",
        targetPrice: "200",
        price: "210.5",
        note: null,
        channels: ["email", 7],
      },
      { eventId: "e2", alertId: "a2" },
      { eventId: "e3", alertId: "a3", userId: "u3", symbol: "bad symbol", direction: "above", targetPrice: 1, price: 2 },
    ],
  });

  assert.equal(parsed.evaluated, 3);
  assert.equal(parsed.quietDeferred, 2);
  assert.equal(parsed.minute, 123);
  assert.equal(parsed.triggered.length, 1);
  assert.deepEqual(parsed.triggered[0], {
    eventId: "e1",
    alertId: "a1",
    userId: "u1",
    symbol: "AAPL",
    direction: "above",
    targetPrice: 200,
    price: 210.5,
    note: null,
    channels: ["email"],
  });

  assert.deepEqual(parseEvaluateResult(null), {
    evaluated: 0,
    quietDeferred: 0,
    triggered: [],
    minute: null,
  });
});

test("runAlertCycle：拉代码 → 分批报价 → 评估 → 写 job_runs", async () => {
  const calls: { url: string; method: string; body?: string; token?: string }[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : undefined;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, method, body, token: headers["X-Internal-Token"] });

    if (url.endsWith("/rest/v1/job_runs") && method === "POST") {
      return Response.json([{ id: "run-1" }]);
    }
    if (url.includes("/rest/v1/job_runs?id=eq.run-1") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json(["AAPL", "MSFT", "NVDA"]);
    }
    if (url.includes("/api/internal/quotes?symbols=")) {
      const symbols = decodeURIComponent(url.split("symbols=")[1] ?? "").split(",");
      return Response.json({
        quotes: symbols.map((symbol) => ({ symbol, price: symbol === "NVDA" ? 0 : 100 })),
      });
    }
    if (url.endsWith("/rest/v1/rpc/evaluate_price_alerts")) {
      return Response.json({
        evaluated: 2,
        minute: 123,
        triggered: [
          {
            eventId: "e1",
            alertId: "a1",
            userId: "u1",
            symbol: "AAPL",
            direction: "above",
            targetPrice: 90,
            price: 100,
            note: null,
            channels: ["email"],
          },
        ],
      });
    }

    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;

  try {
    const result = await runAlertCycle(ENV, new Date("2026-11-26T13:00:00Z"));

    assert.equal(result.symbols, 3);
    assert.equal(result.evaluated, 2);
    assert.equal(result.triggered.length, 1);

    const quoteCalls = calls.filter((call) => call.url.includes("/api/internal/quotes"));
    assert.equal(quoteCalls.length, 2); // 2 个一批 → AAPL/MSFT、NVDA
    assert.equal(quoteCalls[0].token, "internal-token");

    // 第二批只有 NVDA（price=0）→ 被清洗掉，不调用评估
    const evalCalls = calls.filter((call) =>
      call.url.endsWith("/rest/v1/rpc/evaluate_price_alerts"),
    );
    assert.equal(evalCalls.length, 1);

    assert.ok(
      calls.some((call) => call.method === "POST" && call.url.endsWith("/rest/v1/job_runs")),
    );
    const patch = calls.find(
      (call) => call.method === "PATCH" && call.url.includes("/job_runs?id=eq.run-1"),
    );
    assert.ok(patch);
    assert.equal(JSON.parse(patch?.body ?? "{}").status, "partial");
    assert.deepEqual(JSON.parse(patch?.body ?? "{}").detail.failedSymbols, ["NVDA"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runAlertCycle：配置 service binding 时不走公共网络取报价", async () => {
  const originalFetch = globalThis.fetch;
  const bindingCalls: { url: string; token: string | null }[] = [];
  const fetchCalls: string[] = [];

  const boundEnv: Env = {
    ...ENV,
    MAIN_WORKER: {
      async fetch(input) {
        const request = input instanceof Request ? input : new Request(input);
        bindingCalls.push({
          url: request.url,
          token: request.headers.get("X-Internal-Token"),
        });
        return Response.json({ quotes: [{ symbol: "AAPL", price: 100 }] });
      },
    },
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    fetchCalls.push(url);

    if (url.includes("/api/internal/quotes")) {
      throw new Error("同区公共域名请求应当被 service binding 取代");
    }
    if (url.endsWith("/rest/v1/job_runs") && method === "POST") {
      return Response.json([{ id: "run-3" }]);
    }
    if (url.includes("/job_runs?id=eq.run-3") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json(["AAPL"]);
    }
    if (url.endsWith("/rest/v1/rpc/evaluate_price_alerts")) {
      return Response.json({ evaluated: 1, minute: 1, triggered: [] });
    }

    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;

  try {
    const result = await runAlertCycle(boundEnv, new Date("2026-11-26T13:00:00Z"));

    assert.equal(result.evaluated, 1);
    assert.equal(bindingCalls.length, 1);
    assert.equal(bindingCalls[0].token, "internal-token");
    assert.match(bindingCalls[0].url, /\/api\/internal\/quotes\?symbols=AAPL$/);
    assert.ok(!fetchCalls.some((url) => url.includes("/api/internal/quotes")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runAlertCycle：报价 5xx 时重试一次后成功", async () => {
  const originalFetch = globalThis.fetch;
  let quoteCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url.endsWith("/rest/v1/job_runs") && method === "POST") {
      return Response.json([{ id: "run-4" }]);
    }
    if (url.includes("/job_runs?id=eq.run-4") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json(["AAPL"]);
    }
    if (url.includes("/api/internal/quotes?symbols=")) {
      quoteCalls += 1;
      if (quoteCalls === 1) return new Response("upstream_error", { status: 502 });
      return Response.json({ quotes: [{ symbol: "AAPL", price: 100 }] });
    }
    if (url.endsWith("/rest/v1/rpc/evaluate_price_alerts")) {
      return Response.json({ evaluated: 1, minute: 1, triggered: [] });
    }

    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;

  try {
    const result = await runAlertCycle(ENV, new Date("2026-11-26T13:00:00Z"));
    assert.equal(result.evaluated, 1);
    assert.equal(quoteCalls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runAlertCycle：整批 502 时逐符号重试，健康代码仍评估", async () => {
  const originalFetch = globalThis.fetch;
  const quoteUrls: string[] = [];
  const evalBodies: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : undefined;

    if (url.endsWith("/rest/v1/job_runs") && method === "POST") {
      return Response.json([{ id: "run-partial" }]);
    }
    if (url.includes("/job_runs?id=eq.run-partial") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json(["BTC-USD", "SKHY"]);
    }
    if (url.includes("/api/internal/quotes?symbols=")) {
      quoteUrls.push(url);
      const symbols = decodeURIComponent(url.split("symbols=")[1] ?? "");
      if (symbols === "BTC-USD,SKHY" || symbols === "BTC-USD") {
        return new Response("upstream_error", { status: 502 });
      }
      if (symbols === "SKHY") {
        return Response.json({ quotes: [{ symbol: "SKHY", price: 12.5 }], errors: [] });
      }
      return new Response("unexpected symbols", { status: 500 });
    }
    if (url.endsWith("/rest/v1/rpc/evaluate_price_alerts")) {
      evalBodies.push(body ?? "");
      return Response.json({ evaluated: 1, minute: 1, triggered: [] });
    }

    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;

  try {
    const result = await runAlertCycle(ENV, new Date("2026-11-26T13:00:00Z"));
    assert.equal(result.evaluated, 1);
    assert.equal(evalBodies.length, 1);
    assert.match(evalBodies[0] ?? "", /SKHY/);
    assert.ok(quoteUrls.some((url) => url.includes("BTC-USD%2CSKHY") || url.includes("BTC-USD,SKHY")));
    assert.ok(quoteUrls.some((url) => url.includes("symbols=SKHY")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runAlertCycle：报价 401 不重试", async () => {
  const originalFetch = globalThis.fetch;
  let quoteCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url.endsWith("/rest/v1/job_runs") && method === "POST") {
      return Response.json([{ id: "run-5" }]);
    }
    if (url.includes("/job_runs?id=eq.run-5") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json(["AAPL"]);
    }
    if (url.includes("/api/internal/quotes?symbols=")) {
      quoteCalls += 1;
      return new Response("unauthorized", { status: 401 });
    }

    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;

  try {
    const result = await runAlertCycle(ENV, new Date("2026-11-26T13:00:00Z"));
    assert.equal(result.evaluated, 0);
    assert.equal(quoteCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runAlertCycle：03:xx 且无标记时清理旧 job_runs", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; method: string; body?: string }[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : undefined;
    calls.push({ url, method, body });

    if (url.endsWith("/rest/v1/job_runs") && method === "POST") {
      const job = JSON.parse(body ?? "{}").job;
      return Response.json([{ id: job === "prune_job_runs" ? "run-marker" : "run-6" }]);
    }
    if (url.includes("/job_runs?id=eq.run-6") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.includes("/job_runs?id=eq.run-marker") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.includes("/job_runs?select=id&job=eq.prune_job_runs")) {
      return Response.json([]);
    }
    if (url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json(["AAPL"]);
    }
    if (url.includes("/api/internal/quotes?symbols=")) {
      return Response.json({ quotes: [{ symbol: "AAPL", price: 100 }] });
    }
    if (url.endsWith("/rest/v1/rpc/evaluate_price_alerts")) {
      return Response.json({ evaluated: 1, minute: 1, triggered: [] });
    }
    if (url.endsWith("/rest/v1/rpc/prune_job_runs")) {
      return Response.json(3);
    }

    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;

  try {
    await runAlertCycle(ENV, new Date("2026-11-26T03:05:00Z"));

    const pruneCalls = calls.filter((call) => call.url.endsWith("/rest/v1/rpc/prune_job_runs"));
    assert.equal(pruneCalls.length, 1);
    assert.deepEqual(JSON.parse(pruneCalls[0].body ?? "{}"), { p_keep_days: 7 });

    assert.ok(
      calls.some(
        (call) =>
          call.method === "POST" &&
          call.url.endsWith("/rest/v1/job_runs") &&
          JSON.parse(call.body ?? "{}").job === "prune_job_runs",
      ),
    );

    const finish = calls.find(
      (call) => call.method === "PATCH" && call.url.includes("/job_runs?id=eq.run-6"),
    );
    assert.equal(JSON.parse(finish?.body ?? "{}").detail.pruned, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runAlertCycle：12h 内已有标记时不重复清理", async () => {
  const originalFetch = globalThis.fetch;
  let pruneCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url.endsWith("/rest/v1/job_runs") && method === "POST") {
      return Response.json([{ id: "run-7" }]);
    }
    if (url.includes("/job_runs?id=eq.run-7") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.includes("/job_runs?select=id&job=eq.prune_job_runs")) {
      return Response.json([{ id: "marker-1" }]);
    }
    if (url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json([]);
    }
    if (url.endsWith("/rest/v1/rpc/prune_job_runs")) {
      pruneCalls += 1;
      return Response.json(0);
    }

    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;

  try {
    await runAlertCycle(ENV, new Date("2026-11-26T03:06:00Z"));
    assert.equal(pruneCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runAlertCycle：非 03:xx 完全不检查清理标记", async () => {
  const originalFetch = globalThis.fetch;
  let markerCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url.includes("/job_runs?select=id&job=eq.prune_job_runs")) {
      markerCalls += 1;
      return Response.json([]);
    }
    if (url.endsWith("/rest/v1/job_runs") && method === "POST") {
      return Response.json([{ id: "run-8" }]);
    }
    if (url.includes("/job_runs?id=eq.run-8") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json([]);
    }

    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;

  try {
    await runAlertCycle(ENV, new Date("2026-11-26T13:00:00Z"));
    assert.equal(markerCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runAlertCycle：配置 Resend 后发邮件并在 job_runs 记录数量", async () => {
  const calls: {
    url: string;
    method: string;
    body?: string;
    headers?: Record<string, string>;
  }[] = [];
  const originalFetch = globalThis.fetch;

  const emailEnv: Env = {
    ...ENV,
    RESEND_API_KEY: "re_test",
    ALERT_EMAIL_FROM: "alerts@example.test",
    PUBLIC_APP_URL: "https://app.example.test",
    UNSUBSCRIBE_SECRET: "unsub-secret",
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : undefined;
    calls.push({ url, method, body, headers: (init?.headers ?? {}) as Record<string, string> });

    if (url.endsWith("/rest/v1/job_runs") && method === "POST") {
      return Response.json([{ id: "run-2" }]);
    }
    if (url.includes("/job_runs?id=eq.run-2") && method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (url.endsWith("/rest/v1/rpc/active_alert_symbols")) {
      return Response.json(["AAPL"]);
    }
    if (url.includes("/api/internal/quotes?symbols=")) {
      return Response.json({ quotes: [{ symbol: "AAPL", price: 100 }] });
    }
    if (url.endsWith("/rest/v1/rpc/evaluate_price_alerts")) {
      return Response.json({
        evaluated: 1,
        minute: 1,
        triggered: [
          {
            eventId: "e1",
            alertId: "a1",
            userId: "11111111-1111-4111-8111-111111111111",
            symbol: "AAPL",
            direction: "above",
            targetPrice: 90,
            price: 100,
            note: null,
            channels: ["email"],
          },
        ],
      });
    }
    if (url.includes("/rest/v1/profiles?")) {
      return Response.json([
        {
          id: "11111111-1111-4111-8111-111111111111",
          email: "a@b.com",
          locale: "en",
        },
      ]);
    }
    if (url === "https://api.resend.com/emails") {
      return Response.json({ id: "mail-1" });
    }

    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as typeof fetch;

  try {
    const result = await runAlertCycle(emailEnv, new Date("2026-11-26T13:00:00Z"));
    assert.equal(result.triggered.length, 1);

    const mail = calls.find((call) => call.url === "https://api.resend.com/emails");
    assert.ok(mail);
    const payload = JSON.parse(mail?.body ?? "{}");
    assert.deepEqual(payload.to, ["a@b.com"]);
    assert.match(String(payload.html), /\/unsubscribe\?token=/);

    const patch = calls.find(
      (call) => call.method === "PATCH" && call.url.includes("/job_runs?id=eq.run-2"),
    );
    const patched = JSON.parse(patch?.body ?? "{}");
    assert.equal(patched.status, "ok");
    assert.deepEqual(patched.detail.emails, { sent: 1, skipped: 0, failed: 0 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
