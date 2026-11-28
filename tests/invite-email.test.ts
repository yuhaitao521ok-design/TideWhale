import { test } from "node:test";
import assert from "node:assert/strict";

import { daysUntil, escapeHtml, inviteEmailContent } from "@/lib/email/invite";

test("inviteEmailContent：双语正文 + 角色 + 有效期", () => {
  const content = inviteEmailContent({
    workspaceName: "Alpha Team",
    inviteUrl: "https://example.com/invite/tok",
    role: "viewer",
    inviterName: "Yuhai",
    expiresAt: "2026-12-05T00:00:00Z",
    now: new Date("2026-11-28T00:00:00Z"),
  });

  assert.match(content.subject, /Yuhai/);
  assert.match(content.subject, /Alpha Team/);
  assert.match(content.html, /只读成员/);
  assert.match(content.html, /viewer/);
  assert.match(content.text, /7 天/);
  assert.match(content.text, /expires in 7 day/);
  assert.ok(content.text.includes("https://example.com/invite/tok"));
});

test("inviteEmailContent：工作区名 / 邀请人做 HTML 转义", () => {
  const content = inviteEmailContent({
    workspaceName: "<script>alert(1)</script>",
    inviteUrl: "https://example.com/invite/a?b=1&c=<2>",
    role: "member",
    inviterName: 'A "B"',
    expiresAt: null,
  });

  assert.ok(!content.html.includes("<script>"));
  assert.ok(content.html.includes("&lt;script&gt;"));
  assert.ok(content.html.includes("&amp;c="));
  assert.equal(escapeHtml(`"'<>&`), "&quot;&#39;&lt;&gt;&amp;");
});

test("daysUntil：缺失/非法返回 null，已过期返回 0", () => {
  const now = new Date("2026-11-28T00:00:00Z");
  assert.equal(daysUntil(null, now), null);
  assert.equal(daysUntil("not-a-date", now), null);
  assert.equal(daysUntil("2026-11-27T00:00:00Z", now), 0);
  assert.equal(daysUntil("2026-12-01T00:00:00Z", now), 3);
});
