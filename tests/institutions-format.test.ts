import { test } from "node:test";
import assert from "node:assert/strict";

import {
  initials,
  quarterLabel,
  signedCompact,
  signedMoney,
} from "@/lib/institutions-format";

test("initials：中文取首字，西文取前两个词的首字母", () => {
  assert.equal(initials("沃伦·巴菲特"), "沃");
  assert.equal(initials("  南希 佩洛西 "), "南");
  assert.equal(initials("Warren Buffett"), "WB");
  assert.equal(initials("berkshire hathaway inc"), "BH");
  assert.equal(initials("Michael"), "M");
  assert.equal(initials(""), "");
});

test("quarterLabel：日期转季度，异常输入原样返回", () => {
  assert.equal(quarterLabel("2026-06-30"), "2026 Q2");
  assert.equal(quarterLabel("2025-01-15"), "2025 Q1");
  assert.equal(quarterLabel("2025-12-31"), "2025 Q4");
  assert.equal(quarterLabel(null), "--");
  assert.equal(quarterLabel(""), "--");
  assert.equal(quarterLabel("unknown"), "unknown");
  assert.equal(quarterLabel("2026-13-01"), "2026-13-01");
});

test("signedCompact：正负号与零值", () => {
  assert.equal(signedCompact(1500), "+1.5K");
  assert.equal(signedCompact(-1500), "−1.5K"); // U+2212，不是连字符
  assert.equal(signedCompact(0), "0"); // 零不显示符号，但保留数字
  assert.equal(signedCompact(null), "--");
  assert.equal(signedCompact(Number.NaN), "--");
});

test("signedMoney：带 $ 前缀，符号规则与 signedCompact 一致", () => {
  assert.equal(signedMoney(2500), "+$2.5K");
  assert.equal(signedMoney(-2500), "−$2.5K");
  assert.equal(signedMoney(0), "$0");
  assert.equal(signedMoney(null), "--");
  assert.equal(signedMoney(Number.POSITIVE_INFINITY), "--");
});
