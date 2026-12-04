import assert from "node:assert/strict";
import test from "node:test";

import {
  AUTH_ERROR_TEXT,
  authErrorSource,
  authErrorSourceByCode,
  authErrorSourceFromQuery,
} from "@/lib/auth/errors";

test("错误码表：每个码都有中文源文案，且不含空值", () => {
  const entries = Object.entries(AUTH_ERROR_TEXT);
  assert.ok(entries.length >= 18);
  for (const [code, text] of entries) {
    assert.match(code, /^[a-z][a-z0-9_]*$/, `错误码格式异常：${code}`);
    assert.ok(text.trim().length > 0, `${code} 文案为空`);
    assert.match(text, /[\u4e00-\u9fff]/, `${code} 应该是中文源文案`);
  }
});

test("authErrorSourceByCode：已知码命中，未知 / 非字符串返回 null", () => {
  assert.equal(authErrorSourceByCode("invalid_credentials"), "登录失败，请检查邮箱和密码");
  assert.equal(authErrorSourceByCode("email_exists"), "该邮箱已注册，请直接登录");
  assert.equal(authErrorSourceByCode("nope"), null);
  assert.equal(authErrorSourceByCode(undefined), null);
  assert.equal(authErrorSourceByCode(42), null);
});

test("authErrorSource：优先 code，其次接口文案，最后兜底", () => {
  // code 命中时忽略接口里的原始 error，保证文案可控
  assert.equal(
    authErrorSource({ code: "rate_limited", error: "随便什么" }, "兜底"),
    "发送过于频繁，请稍后再试",
  );
  // 没有 code：用接口文案（可能是网关英文，t() 会原样返回）
  assert.equal(authErrorSource({ error: "Bad gateway" }, "兜底"), "Bad gateway");
  // 空对象 / 非对象 / 空白文案 → 兜底
  assert.equal(authErrorSource({}, "兜底"), "兜底");
  assert.equal(authErrorSource(null, "兜底"), "兜底");
  assert.equal(authErrorSource("oops", "兜底"), "兜底");
  assert.equal(authErrorSource({ error: "   " }, "兜底"), "兜底");
});

test("authErrorSourceFromQuery：识别 OAuth 回调的 ?error=", () => {
  assert.equal(
    authErrorSourceFromQuery("?error=google_unavailable"),
    "Google 登录暂不可用，请用邮箱密码登录",
  );
  assert.equal(
    authErrorSourceFromQuery("?next=%2Fbacktest&error=callback_failed"),
    "Google 登录失败，请重试",
  );
  assert.equal(authErrorSourceFromQuery(""), null);
  assert.equal(authErrorSourceFromQuery("?error=unknown_code"), null);
  assert.equal(authErrorSourceFromQuery("?next=%2Fbacktest"), null);
});
