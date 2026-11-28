import { test } from "node:test";
import assert from "node:assert/strict";

import { buildUsersFilter, changeUserRole, listAdminUsers, sanitizeUserQuery } from "@/lib/admin-users";

test("sanitizeUserQuery：去掉 PostgREST 分隔符并压缩空白", () => {
  assert.equal(sanitizeUserQuery("  Yu  Hai  "), "Yu Hai");
  assert.equal(sanitizeUserQuery("a,b(c)*d%e\"f\\g"), "a b c d e f g");
  assert.equal(sanitizeUserQuery("x".repeat(100)).length, 60);
  assert.equal(sanitizeUserQuery(undefined), "");
  assert.equal(sanitizeUserQuery(42), "");
});

test("buildUsersFilter：空查询不加条件，有查询时同时匹配邮箱与昵称", () => {
  assert.equal(buildUsersFilter(""), "");
  assert.equal(buildUsersFilter("   "), "");
  assert.equal(
    buildUsersFilter("Yu"),
    "&or=(email.ilike.*Yu*,display_name.ilike.*Yu*)",
  );
  // 中文按 URL 编码，结果仍然只落在一个 or 分支里
  assert.equal(
    buildUsersFilter("张三"),
    `&or=(email.ilike.${encodeURIComponent("*张三*")},display_name.ilike.${encodeURIComponent(
      "*张三*",
    )})`,
  );
});

const OWNER_EMAIL = "yuhaitao521ok@gmail.com";
const OWNER_ID = "15c9e026-e9bb-4182-bb47-48560b35b2dc";
const OTHER_ID = "c3b855bd-ba87-4f33-8151-ca571b1157fd";

/** service-role config + fetch stub for the admin REST reads. */
function withAdminStub(
  handler: (url: string, method: string) => Response | undefined,
): { calls: string[]; restore: () => void } {
  const originalFetch = globalThis.fetch;
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SECRET_KEY;
  const previousAdmins = process.env.SUPER_ADMIN_EMAILS;
  const calls: string[] = [];

  process.env.SUPABASE_URL = "https://db.example.test";
  process.env.SUPABASE_SECRET_KEY = "service-key";
  delete process.env.SUPER_ADMIN_EMAILS;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const response = handler(url, init?.method ?? "GET");
    if (!response) throw new Error(`unexpected fetch ${url}`);
    return response;
  }) as typeof fetch;

  return {
    calls,
    restore: () => {
      globalThis.fetch = originalFetch;
      const restore = (key: string, value: string | undefined) => {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      };
      restore("SUPABASE_URL", previousUrl);
      restore("SUPABASE_SECRET_KEY", previousKey);
      restore("SUPER_ADMIN_EMAILS", previousAdmins);
    },
  };
}

function profilesResponse(): Response {
  return Response.json([
    {
      id: OTHER_ID,
      email: "413168358@qq.com",
      display_name: "hito",
      created_at: "2026-11-22T09:38:22Z",
    },
    {
      id: OWNER_ID,
      email: OWNER_EMAIL,
      display_name: "了了",
      created_at: "2026-11-22T09:34:45Z",
    },
  ]);
}

// 回归：表权限缺失时 REST 返回 403，角色曾全部回落成「普通用户」。
test("listAdminUsers：platform_members 读 403 时，超管本人仍显示 super_admin", async () => {
  const stub = withAdminStub((url) => {
    if (url.includes("/rest/v1/profiles?")) return profilesResponse();
    if (url.includes("/rest/v1/platform_members?")) {
      return new Response(JSON.stringify({ code: "42501" }), { status: 403 });
    }
    if (url.includes("/rest/v1/account_bans?")) return Response.json([]);
    return undefined;
  });

  try {
    const page = await listAdminUsers({});
    assert.equal(page.users.find((user) => user.userId === OWNER_ID)?.role, "super_admin");
    assert.equal(page.users.find((user) => user.userId === OTHER_ID)?.role, "user");
  } finally {
    stub.restore();
  }
});

test("listAdminUsers：普通用户的角色来自 platform_members", async () => {
  const stub = withAdminStub((url) => {
    if (url.includes("/rest/v1/profiles?")) return profilesResponse();
    if (url.includes("/rest/v1/platform_members?")) {
      return Response.json([{ user_id: OTHER_ID, role: "vip2" }]);
    }
    if (url.includes("/rest/v1/account_bans?")) return Response.json([]);
    return undefined;
  });

  try {
    const page = await listAdminUsers({});
    assert.equal(page.users.find((user) => user.userId === OTHER_ID)?.role, "vip2");
    assert.equal(page.users.find((user) => user.userId === OWNER_ID)?.role, "super_admin");
  } finally {
    stub.restore();
  }
});

test("changeUserRole：没有 platform_members 行也不能改超管本人", async () => {
  const stub = withAdminStub((url) => {
    if (url.includes("/rest/v1/platform_members?select=role")) return Response.json([]);
    if (url.includes("/rest/v1/profiles?select=email")) {
      return Response.json([{ email: OWNER_EMAIL }]);
    }
    return undefined;
  });

  try {
    const result = await changeUserRole({
      actorId: OTHER_ID,
      targetId: OWNER_ID,
      role: "vip1",
    });
    assert.deepEqual(result, { ok: false, error: "super_admin_protected" });
  } finally {
    stub.restore();
  }
});

