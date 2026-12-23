import assert from "node:assert/strict";
import test from "node:test";

import {
  hasAuthCookie,
  isAuthCookieName,
  isPublicAuthPath,
  loginRedirectPath,
  needsLogin,
  sanitizeNextPath,
} from "@/lib/auth/guard";

test("登录墙：受保护的页面都需要登录（含首页）", () => {
  for (const path of ["/", "/backtest", "/research", "/news", "/earnings", "/team", "/admin"]) {
    assert.equal(needsLogin(path), true, `${path} 应该要求登录`);
  }
});

test("登录墙：认证页 / 分享页 / 邀请预览 / 退订页免登录", () => {
  for (const path of [
    "/login",
    "/login/",
    "/signup",
    "/forgot-password",
    "/reset-password",
    "/auth/callback",
    "/unsubscribe",
    "/s/abc123",
    "/invite/tok_9f8",
    "/opengraph-image",
    "/opengraph-image/",
    "/robots.txt",
    "/sitemap.xml",
    "/icon.svg",
    "/favicon.ico",
  ]) {
    assert.equal(needsLogin(path), false, `${path} 不该被拦`);
    assert.equal(isPublicAuthPath(path), true);
  }
});

test("登录墙：/api 一律不拦（分享页与退订都要靠它工作）", () => {
  for (const path of ["/api", "/api/quotes", "/api/me/watchlist", "/api/auth/session"]) {
    assert.equal(needsLogin(path), false, `${path} 不该被拦`);
  }
});

test("登录墙：只有前缀匹配才对，路径片段不能冒充", () => {
  // /login-help 不是登录页；/share/x 也不是 /s/ 分享页
  assert.equal(needsLogin("/login-help"), true);
  assert.equal(needsLogin("/share/abc"), true);
  assert.equal(needsLogin("/s"), true);
  // 非站内路径不参与判断（middleware 只传 pathname）
  assert.equal(needsLogin("http://evil.com"), false);
});

test("未登录跳转：首页去 /login，深链带 ?next= 保参", () => {
  assert.equal(loginRedirectPath("/"), "/login");
  assert.equal(loginRedirectPath("/", "?symbol=AAPL"), "/login");
  assert.equal(loginRedirectPath("/backtest"), "/login?next=%2Fbacktest");
  assert.equal(
    loginRedirectPath("/backtest", "?range=5Y&interval=1d"),
    "/login?next=%2Fbacktest%3Frange%3D5Y%26interval%3D1d",
  );
  // 末尾斜杠先归一，避免 /login?next=%2Fbacktest%2F 这种二次跳转
  assert.equal(loginRedirectPath("/backtest/"), "/login?next=%2Fbacktest");
});

test("?next= 清洗：只认站内绝对路径，挡掉开放重定向", () => {
  assert.equal(sanitizeNextPath("/backtest?range=5Y"), "/backtest?range=5Y");
  assert.equal(sanitizeNextPath("//evil.com"), "");
  assert.equal(sanitizeNextPath("/\\evil.com"), "");
  assert.equal(sanitizeNextPath("https://evil.com"), "");
  assert.equal(sanitizeNextPath("backtest"), "");
  assert.equal(sanitizeNextPath("/login"), "");
  assert.equal(sanitizeNextPath("/login?next=/x"), "");
  assert.equal(sanitizeNextPath(null), "");
  assert.equal(sanitizeNextPath(42), "");
  assert.equal(sanitizeNextPath(`/${"a".repeat(600)}`), "");
});

test("会话 cookie 识别：认分片，不认 OAuth 的 code-verifier", () => {
  const names = [
    "sb-wosopzeikqyfgvhdyzw-auth-token",
    "sb-wosopzeikqyfgvhdyzw-auth-token.0",
    "sb-wosopzeikqyfgvhdyzw-auth-token.3",
  ];
  for (const name of names) assert.equal(isAuthCookieName(name), true, name);

  for (const name of [
    "sb-wosopzeikqyfgvhdyzw-auth-token-code-verifier",
    "sb-wosopzeikqyfgvhdyzw-auth-token.0.extra",
    "data-insider:theme",
    "sb-wosopzeikqyfgvhdyzw",
  ]) {
    assert.equal(isAuthCookieName(name), false, name);
  }

  assert.equal(hasAuthCookie([{ name: "data-insider:theme" }]), false);
  assert.equal(
    hasAuthCookie([{ name: "data-insider:theme" }, { name: "sb-abc-auth-token.1" }]),
    true,
  );
  assert.equal(hasAuthCookie([]), false);
});
