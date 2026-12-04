import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = readFileSync(
  join(process.cwd(), "components", "research", "RiskReturnScatter.tsx"),
  "utf8",
);

test("收益-风险象限：信息卡片不跟随 focusSymbol，默认不挂卡片", () => {
  // 曾经的 bug：`hovered ?? focusSymbol` 让表格默认聚焦的那只永远挂着一张卡片
  assert.ok(
    !SOURCE.includes("hovered ?? focusSymbol"),
    "卡片不能回退到 focusSymbol，否则一进页面就有一张卡片常驻",
  );
  assert.ok(
    SOURCE.includes("const activePoint = hovered ?"),
    "activePoint 只能来自 hovered（悬停 / 按住 / 键盘聚焦）",
  );
});

test("收益-风险象限：触屏按下显示、抬起与取消都要收起", () => {
  assert.ok(SOURCE.includes("onPointerDown"), "缺少按下即显示的 handler");
  assert.ok(SOURCE.includes("onPointerUp"), "缺少抬起即收起的 handler");
  assert.ok(SOURCE.includes("onPointerLeave"), "缺少鼠标移出即收起的 handler");
  assert.ok(SOURCE.includes("onPointerCancel"), "缺少手势取消即收起的 handler");

  // 触屏抬起不一定补 pointerleave，必须有 window 级兜底
  assert.ok(
    SOURCE.includes('window.addEventListener("pointerup"'),
    "缺少 window 级 pointerup 兜底，手指在空白处抬起会留下卡片",
  );
  assert.ok(
    SOURCE.includes('window.addEventListener("pointercancel"'),
    "缺少 window 级 pointercancel 兜底，滚动打断手势会留下卡片",
  );
  // 兜底只清非鼠标指针，避免鼠标还停在点上却被清掉
  assert.ok(
    SOURCE.includes('event.pointerType !== "mouse"'),
    "window 兜底必须只作用于触屏 / 触控笔，不能清掉鼠标悬停态",
  );
});
