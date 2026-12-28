import { test } from "node:test";
import assert from "node:assert/strict";

import { placeLabels } from "@/lib/scatter-labels";

const BOUNDS = { left: 0, right: 300, top: 0, bottom: 200 };

test("placeLabels：靠近的点换方向，靠右边界的点放左侧", () => {
  const placed = placeLabels(
    [
      { id: "NVDA", x: 100, y: 100 },
      { id: "GOOGL", x: 112, y: 100 },
      { id: "TSLA", x: 292, y: 50 },
    ],
    BOUNDS,
  );
  assert.equal(placed.get("NVDA")?.anchor, "end");
  assert.equal(placed.get("GOOGL")?.anchor, "start");
  assert.equal(placed.get("TSLA")?.anchor, "end");
});

test("placeLabels：避开禁区；没有位置时不显示", () => {
  const point = { id: "AAPL", x: 100, y: 100 };
  const right = { left: 106, right: 200, top: 90, bottom: 110 };
  assert.equal(placeLabels([point], BOUNDS, [right]).get("AAPL")?.anchor, "end");
  assert.equal(placeLabels([point], BOUNDS, [BOUNDS]).has("AAPL"), false);
});
