import { test } from "node:test";
import assert from "node:assert/strict";

import { constantTimeEqual, isInternalAuthorized } from "@/lib/internal";

test("constantTimeEqual：只比较内容与长度", () => {
  assert.equal(constantTimeEqual("abc", "abc"), true);
  assert.equal(constantTimeEqual("abc", "abd"), false);
  assert.equal(constantTimeEqual("abc", "ab"), false);
  assert.equal(constantTimeEqual("", ""), true);
  assert.equal(constantTimeEqual("", "x"), false);
});

test("isInternalAuthorized：未配置 / 缺失 / 错误都拒绝", () => {
  assert.equal(isInternalAuthorized("secret", "secret"), true);
  assert.equal(isInternalAuthorized("secret ", "secret"), false);
  assert.equal(isInternalAuthorized("wrong", "secret"), false);
  assert.equal(isInternalAuthorized(null, "secret"), false);
  assert.equal(isInternalAuthorized(undefined, "secret"), false);
  assert.equal(isInternalAuthorized("secret", undefined), false);
  assert.equal(isInternalAuthorized("secret", ""), false);
});
