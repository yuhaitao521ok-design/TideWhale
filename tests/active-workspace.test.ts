import { test } from "node:test";
import assert from "node:assert/strict";

import { pickActiveWorkspace, withWorkspace } from "@/lib/active-workspace";

test("withWorkspace：无选择时原样返回，有选择时正确拼接", () => {
  assert.equal(withWorkspace("/api/me/watchlists", ""), "/api/me/watchlists");
  assert.equal(
    withWorkspace("/api/me/watchlists", "c3b855bd-1f4c-4b4f-9f6e-0b3f5f2f7a11"),
    "/api/me/watchlists?workspaceId=c3b855bd-1f4c-4b4f-9f6e-0b3f5f2f7a11",
  );
  assert.equal(
    withWorkspace("/api/me/watchlists?id=abc", "ws-1"),
    "/api/me/watchlists?id=abc&workspaceId=ws-1",
  );
});

test("pickActiveWorkspace：离开的工作区自动回落到个人工作区", () => {
  const ids = ["ws-1", "ws-2"];
  assert.equal(pickActiveWorkspace(ids, "ws-2"), "ws-2");
  assert.equal(pickActiveWorkspace(ids, "ws-3"), "");
  assert.equal(pickActiveWorkspace(ids, ""), "");
  assert.equal(pickActiveWorkspace([], "ws-1"), "");
});
