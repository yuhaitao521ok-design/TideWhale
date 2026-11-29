import { test } from "node:test";
import assert from "node:assert/strict";

import { buildLine, formatTick, numericValues } from "@/lib/chart";

const xFor = (index: number) => index * 10;
const yFor = (value: number) => 100 - value;

test("formatTick：固定两位小数", () => {
  assert.equal(formatTick(358.5), "358.50");
  assert.equal(formatTick(1), "1.00");
  assert.equal(formatTick(1234.567), "1,234.57");
});

test("numericValues：丢掉 null 与非有限数", () => {
  assert.deepEqual(numericValues([1, null, 2, Number.NaN, 3, Number.POSITIVE_INFINITY]), [1, 2, 3]);
  assert.deepEqual(numericValues([null, null]), []);
});

test("buildLine：连续数据是一条 M…L… 路径", () => {
  const { path, points } = buildLine([10, 20, 30], xFor, yFor);
  assert.equal(path, "M0.00 90.00 L10.00 80.00 L20.00 70.00");
  assert.deepEqual(points, [
    { x: 0, y: 90 },
    { x: 10, y: 80 },
    { x: 20, y: 70 },
  ]);
});

test("buildLine：null 处断开，产生新的 M 段", () => {
  const { path } = buildLine([10, null, 20], xFor, yFor);
  assert.equal(path, "M0.00 90.00 M20.00 80.00");
  assert.equal((path.match(/M/g) ?? []).length, 2);
  assert.equal((path.match(/L/g) ?? []).length, 0);
});

test("buildLine：全 null → 空路径与空点集", () => {
  const { path, points } = buildLine([null, null], xFor, yFor);
  assert.equal(path, "");
  assert.deepEqual(points, []);
});
