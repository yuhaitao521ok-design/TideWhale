import { test } from "node:test";
import assert from "node:assert/strict";

import { pickTranslation, translate } from "@/lib/i18n";

test("translate：简体原样返回", () => {
  assert.equal(translate("自选股", "zh-Hans"), "自选股");
  assert.equal(translate("", "en"), "");
});

test("translate：繁体 / 英文命中词典", () => {
  assert.equal(translate("自选股", "zh-Hant"), "自選股");
  assert.equal(translate("自选股", "en"), "Watchlist");
});

test("translate：短语级替换（词典里没有整句）", () => {
  assert.equal(translate("多头排列", "en"), "bullish alignment");
  assert.equal(translate("多头排列", "zh-Hant"), "多頭排列");
});

test("translate：完全未知的文本原样返回（回退中文）", () => {
  const unknown = "这是一句完全未知的文案";
  assert.equal(translate(unknown, "en"), unknown);
  assert.equal(translate(unknown, "zh-Hant"), unknown);
});

test("pickTranslation：当前语言优先，其次英文，最后 null", () => {
  assert.equal(pickTranslation("目前", "English"), "目前");
  assert.equal(pickTranslation(null, "English"), "English");
  assert.equal(pickTranslation(undefined, undefined), null);
  assert.equal(pickTranslation("", ""), null);
});
