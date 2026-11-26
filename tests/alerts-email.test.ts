import { test } from "node:test";
import assert from "node:assert/strict";

import { alertEmailContent, sendAlertEmail } from "../workers/alerts/src/email";
import type { TriggeredAlert } from "../workers/alerts/src/payload";

const ALERT: TriggeredAlert = {
  eventId: "e1",
  alertId: "a1",
  userId: "u1",
  symbol: "AAPL",
  direction: "above",
  targetPrice: 200,
  price: 210.5,
  note: null,
  channels: ["email"],
};

const OPTIONS = {
  appUrl: "https://app.example.test",
  unsubscribeUrl: "https://app.example.test/unsubscribe?token=abc",
};

test("alertEmailContent：中文主题与正文", () => {
  const content = alertEmailContent({ ...ALERT, note: "突破前高" }, { ...OPTIONS, locale: "zh-Hans" });

  assert.match(content.subject, /AAPL/);
  assert.match(content.subject, /210\.50/);
  assert.match(content.subject, /已触发/);
  assert.match(content.html, /突破前高/);
  assert.match(content.html, /https:\/\/app\.example\.test\/unsubscribe\?token=abc/);
  assert.match(content.text, /退订/);
  assert.match(content.text, /AAPL/);
});

test("alertEmailContent：英文主题、HTML 转义、跌破方向", () => {
  const content = alertEmailContent(
    { ...ALERT, direction: "below", note: "<b>sell</b>" },
    { ...OPTIONS, locale: "en" },
  );

  assert.match(content.subject, /alert triggered at 210\.50/);
  assert.match(content.html, /&lt;b&gt;sell&lt;\/b&gt;/);
  assert.doesNotMatch(content.html, /<b>sell<\/b>/);
  assert.match(content.text, /Unsubscribe:/);
});

test("sendAlertEmail：未配置 Resend 时直接跳过", async () => {
  const result = await sendAlertEmail({}, "a@b.com", { subject: "s", html: "h", text: "t" }, OPTIONS.unsubscribeUrl);
  assert.deepEqual(result, { sent: false, skipped: true });
});

test("sendAlertEmail：请求 Resend 并带退订头", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    });
    return Response.json({ id: "mail-1" });
  }) as typeof fetch;

  try {
    const result = await sendAlertEmail(
      { RESEND_API_KEY: "re_test", ALERT_EMAIL_FROM: "alerts@example.test" },
      "a@b.com",
      { subject: "Subject", html: "<p>hi</p>", text: "hi" },
      OPTIONS.unsubscribeUrl,
    );

    assert.equal(result.sent, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.resend.com/emails");
    assert.equal(calls[0].headers.Authorization, "Bearer re_test");
    assert.equal(calls[0].body.from, "alerts@example.test");
    assert.deepEqual(calls[0].body.to, ["a@b.com"]);
    assert.deepEqual(calls[0].body.headers, {
      "List-Unsubscribe": `<${OPTIONS.unsubscribeUrl}>`,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("sendAlertEmail：Resend 非 2xx 返回错误", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("bad", { status: 422 })) as typeof fetch;

  try {
    const result = await sendAlertEmail(
      { RESEND_API_KEY: "re_test", ALERT_EMAIL_FROM: "alerts@example.test" },
      "a@b.com",
      { subject: "s", html: "h", text: "t" },
      OPTIONS.unsubscribeUrl,
    );
    assert.deepEqual(result, { sent: false, error: "resend_422" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
