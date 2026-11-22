import { test } from "node:test";
import assert from "node:assert/strict";

import {
  normalizeDisplayName,
  readEmail,
  readPassword,
} from "@/lib/auth/validation";

test("readEmail：去空格、转小写，拒绝非法邮箱", () => {
  assert.equal(readEmail("  Alex@Example.COM "), "alex@example.com");
  assert.equal(readEmail("not-an-email"), null);
  assert.equal(readEmail("a@b"), null);
  assert.equal(readEmail(123), null);
});

test("readPassword：要求 8–72 位", () => {
  assert.equal(readPassword("12345678"), "12345678");
  assert.equal(readPassword("1234567"), null);
  assert.equal(readPassword("x".repeat(73)), null);
  assert.equal(readPassword(null), null);
});

test("normalizeDisplayName：去空格、截断到 60 字、空值返回 null", () => {
  assert.equal(normalizeDisplayName("  Alex  "), "Alex");
  assert.equal(normalizeDisplayName("   "), null);
  assert.equal(normalizeDisplayName("x".repeat(80))?.length, 60);
  assert.equal(normalizeDisplayName(42), null);
});
