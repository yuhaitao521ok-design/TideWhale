import { test } from "node:test";
import assert from "node:assert/strict";

import { runHealthCheck, type Env } from "../workers/alerts/src/index";

const ENV: Env = {
  SUPABASE_URL: "https://db.example.test/",
  SUPABASE_SECRET_KEY: "service-key",
  MAIN_WORKER_URL: "https://app.example.test/",
  INTERNAL_API_TOKEN: "internal-token",
  ADMIN_ALERT_EMAIL: "admin@example.test",
  RESEND_API_KEY: "re_test",
  ALERT_EMAIL_FROM: "TideWhale <alerts@example.test>",
  PUBLIC_APP_URL: "https://offlineinvest.com",
};

interface RecordedCall {
  method: string;
  url: string;
  body: string;
}

function stubFetch(handler: (call: RecordedCall) => Response | Promise<Response> | undefined): {
  calls: RecordedCall[];
  restore: () => void;
} {
  const original = globalThis.fetch;
  const calls: RecordedCall[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = {
      method: init?.method ?? "GET",
      url: String(input),
      body: String(init?.body ?? ""),
    };
    calls.push(call);
    const response = await handler(call);
    if (!response) throw new Error(`unexpected fetch ${call.method} ${call.url}`);
    return response;
  }) as typeof fetch;

  return { calls, restore: () => (globalThis.fetch = original) };
}

function healthEnv(status: number, body: unknown): Env {
  return {
    ...ENV,
    MAIN_WORKER: {
      async fetch() {
        return Response.json(body, { status });
      },
    },
  };
}

test("runHealthCheck：单轮 503 只记 pending，不发信", async () => {
  const stub = stubFetch((call) => {
    if (call.url.includes("/rest/v1/job_runs?select=status&job=eq.health_check")) {
      return Response.json([]);
    }
    if (call.url.endsWith("/rest/v1/job_runs") && call.method === "POST") {
      return Response.json([{ id: "hc-1" }]);
    }
    if (call.url.includes("/rest/v1/job_runs?id=eq.hc-1") && call.method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    return undefined;
  });

  try {
    const result = await runHealthCheck(
      healthEnv(503, {
        status: "degraded",
        auth: { supabaseReachable: false },
        database: { reachable: true, latencyMs: 400 },
        cron: { lastRunAgeMinutes: 0, stale: false },
      }),
      new Date("2026-12-23T10:00:00Z"),
      true,
    );

    assert.equal(result.checked, true);
    assert.equal(result.ok, false);
    assert.equal(result.alert, "pending");
    assert.equal(result.reason, "http_503");
    assert.equal(
      stub.calls.some((call) => call.url.includes("job=eq.health_alert")),
      false,
    );
    assert.equal(
      stub.calls.some((call) => call.url.includes("api.resend.com")),
      false,
    );
  } finally {
    stub.restore();
  }
});

test("runHealthCheck：连续第二轮 503 才发信", async () => {
  const stub = stubFetch((call) => {
    if (call.url.includes("/rest/v1/job_runs?select=status&job=eq.health_check")) {
      return Response.json([{ status: "error" }]);
    }
    if (call.url.includes("/rest/v1/job_runs?select=id&job=eq.health_alert")) {
      return Response.json([]);
    }
    if (call.url.endsWith("/rest/v1/job_runs") && call.method === "POST") {
      const job = JSON.parse(call.body || "{}") as { job?: string };
      return Response.json([{ id: job.job === "health_alert" ? "ha-1" : "hc-2" }]);
    }
    if (call.url.includes("/rest/v1/job_runs?id=eq.") && call.method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    if (call.url === "https://api.resend.com/emails" && call.method === "POST") {
      return Response.json({ id: "email-1" });
    }
    return undefined;
  });

  try {
    const result = await runHealthCheck(
      healthEnv(503, { status: "degraded", auth: { supabaseReachable: false } }),
      new Date("2026-12-23T10:10:00Z"),
      true,
    );

    assert.equal(result.ok, false);
    assert.equal(result.alert, "sent");
    assert.ok(stub.calls.some((call) => call.url === "https://api.resend.com/emails"));
  } finally {
    stub.restore();
  }
});

test("runHealthCheck：恢复为 ok 时写 health_check 且不发信", async () => {
  const stub = stubFetch((call) => {
    if (call.url.endsWith("/rest/v1/job_runs") && call.method === "POST") {
      return Response.json([{ id: "hc-ok" }]);
    }
    if (call.url.includes("/rest/v1/job_runs?id=eq.hc-ok") && call.method === "PATCH") {
      return new Response(null, { status: 204 });
    }
    return undefined;
  });

  try {
    const result = await runHealthCheck(
      healthEnv(200, { status: "ok" }),
      new Date("2026-12-23T10:20:00Z"),
      true,
    );

    assert.deepEqual(result, { checked: true, ok: true, reason: "ok" });
    const patch = stub.calls.find((call) => call.method === "PATCH");
    assert.equal(JSON.parse(patch?.body ?? "{}").status, "ok");
  } finally {
    stub.restore();
  }
});
