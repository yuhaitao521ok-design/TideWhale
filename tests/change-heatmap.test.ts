import { test } from "node:test";
import assert from "node:assert/strict";

import { changeIntensity, netChangesByStock, shortIssuer, squarify } from "@/lib/change-heatmap";
import type { PositionChange, QuarterChange } from "@/lib/institutions";

function change(
  issuer: string,
  action: PositionChange["action"],
  amount: number,
  putCall: string | null = null,
): PositionChange {
  const exit = action === "exit";
  return {
    cusip: issuer,
    issuer,
    titleOfClass: "COM",
    putCall,
    shares: exit ? null : 1,
    prevShares: exit ? 1 : null,
    shareChange: exit ? -1 : 1,
    changePercent: null,
    value: exit ? null : amount,
    prevValue: exit ? amount : null,
    valueChange: exit ? -amount : amount,
    action,
  };
}

function quarter(period: string, buys: PositionChange[], sells: PositionChange[]): QuarterChange {
  return {
    quarter: period,
    filedAt: null,
    previousQuarter: null,
    positions: 0,
    totalValue: 0,
    buys,
    sells,
    buysCount: buys.length,
    sellsCount: sells.length,
    buysValue: 0,
    sellsValue: 0,
  };
}

test("netChangesByStock：同一只股票加仓减仓相抵，不含期权和其它季度", () => {
  const cells = netChangesByStock(
    [
      {
        investorId: "a",
        quarters: [
          quarter("2026-09-30", [change("APPLE", "new", 100)], []),
          quarter("2026-06-30", [change("APPLE", "new", 9999)], []),
        ],
      },
      {
        investorId: "b",
        quarters: [
          quarter(
            "2026-09-30",
            [change("NVIDIA", "new", 50), change("NVIDIA", "new", 5000, "CALL")],
            [change("APPLE", "exit", 300)],
          ),
        ],
      },
    ],
    "2026-09-30",
  );
  assert.deepEqual(
    cells.map(({ issuer, net, bought, sold, buyers, sellers }) => [
      issuer, net, bought, sold, buyers, sellers,
    ]),
    [
      ["APPLE", -200, 100, 300, 1, 1],
      ["NVIDIA", 50, 50, 0, 1, 0],
    ],
  );
  assert.deepEqual(netChangesByStock([], null), []);
});

test("squarify：面积与数值成正比，铺满且不越界", () => {
  const values = [60, 25, 8, 4, 2, 1];
  const area = { x: 10, y: 20, width: 500, height: 300 };
  const rects = squarify(values, area);
  rects.forEach((rect, index) => {
    assert.ok(Math.abs(rect.width * rect.height - values[index] * 1500) < 1e-6);
    assert.ok(rect.x >= 10 - 1e-6 && rect.x + rect.width <= 510 + 1e-6);
    assert.ok(rect.y >= 20 - 1e-6 && rect.y + rect.height <= 320 + 1e-6);
  });
  for (let i = 0; i < rects.length; i += 1) {
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i];
      const b = rects[j];
      const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      assert.ok(w < 1e-6 || h < 1e-6, `${i} 与 ${j} 重叠`);
    }
  }
  assert.deepEqual(squarify([], area), []);
  assert.equal(squarify([1], { ...area, width: 0 })[0].width, 0);
});

test("shortIssuer / changeIntensity", () => {
  assert.equal(shortIssuer("NVIDIA CORPORATION"), "NVIDIA");
  assert.equal(shortIssuer("AMAZON COM INC"), "AMAZON");
  assert.equal(shortIssuer("CO"), "CO");
  assert.equal(changeIntensity(-100, 100), 1);
  assert.ok(changeIntensity(1, 100) < changeIntensity(50, 100));
  assert.equal(changeIntensity(1, 0), 0);
});
