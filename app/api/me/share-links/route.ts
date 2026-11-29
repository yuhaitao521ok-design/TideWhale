import { NextResponse, type NextRequest } from "next/server";

import { isAuthEnabled } from "@/lib/auth/config";
import { createRouteSupabase, isSameOrigin } from "@/lib/auth/route";
import { asObject } from "@/lib/auth/validation";
import {
  MAX_SHARE_SNAPSHOT_BYTES,
  buildShareSnapshot,
  generateShareToken,
  hashShareToken,
  isShareResourceType,
  normalizeShareDays,
  parseShareSnapshot,
  type ShareSnapshot,
} from "@/lib/share";
import { rateLimitResponse } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface WatchlistPayload {
  workspaceId: string;
  watchlist: {
    id: string;
    name: string;
    version: number;
    items: { symbol: string; groupId: string | null; sortOrder: number }[];
    groups: { id: string; name: string; sortOrder: number }[];
  };
}

function buildWatchlistSnapshot(payload: WatchlistPayload): ShareSnapshot {
  const items = payload.watchlist.items.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const groups = payload.watchlist.groups
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((group) => ({
      name: group.name,
      symbols: items.filter((item) => item.groupId === group.id).map((item) => item.symbol),
    }))
    .filter((group) => group.symbols.length > 0);

  return buildShareSnapshot({
    type: "watchlist",
    title: payload.watchlist.name,
    symbols: items.map((item) => item.symbol),
    groups,
  });
}

function meta(raw: unknown) {
  const source = asObject(raw);
  return {
    id: typeof source.id === "string" ? source.id : "",
    resourceType: isShareResourceType(source.resource_type) ? source.resource_type : "watchlist",
    resourceId: typeof source.resource_id === "string" ? source.resource_id : "",
    expiresAt: typeof source.expires_at === "string" ? source.expires_at : null,
    revokedAt: typeof source.revoked_at === "string" ? source.revoked_at : null,
    viewCount: typeof source.view_count === "number" ? source.view_count : 0,
    createdAt: typeof source.created_at === "string" ? source.created_at : null,
    title: typeof asObject(source.snapshot).title === "string"
      ? String(asObject(source.snapshot).title)
      : "",
  };
}

/** GET /api/me/share-links — links created by the current user (no raw tokens). */
export async function GET(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      return commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }

    const { data, error } = await supabase
      .from("share_links")
      .select("id,resource_type,resource_id,expires_at,revoked_at,view_count,created_at,snapshot")
      .eq("created_by", userData.user.id)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return commit(
        NextResponse.json(
          { error: "分享链接读取失败", code: "share_read_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(NextResponse.json({ links: (data ?? []).map(meta) }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** POST /api/me/share-links — create a frozen read-only snapshot link. */
export async function POST(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "跨站请求被拒绝", code: "invalid_origin" }, { status: 403 });
  }

  // 分享链接是对外可访问的资源，创建频率限制得更紧（每 IP 每分钟 10 条）
  const limited = rateLimitResponse(request, {
    scope: "me:share-links:post",
    rule: { limit: 10, windowMs: 60_000 },
  });
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = asObject(await request.json());
  } catch {
    return NextResponse.json({ error: "请求格式错误", code: "invalid_json" }, { status: 400 });
  }

  const resourceType = body.resourceType;
  if (!isShareResourceType(resourceType)) {
    return NextResponse.json(
      { error: "不支持的分享类型", code: "invalid_share" },
      { status: 400 },
    );
  }
  const resourceId = typeof body.resourceId === "string" ? body.resourceId : null;
  if (resourceId && !UUID_RE.test(resourceId)) {
    return NextResponse.json(
      { error: "分享对象不合法", code: "invalid_share" },
      { status: 400 },
    );
  }
  const days = normalizeShareDays(body.expiresInDays);

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      return commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }

    // Workspace id + list metadata in one read.
    const { data: listsRaw, error: listsError } = await supabase.rpc("get_my_watchlists");
    if (listsError || !listsRaw) {
      return commit(
        NextResponse.json(
          { error: "分享创建失败", code: "share_create_failed" },
          { status: 500 },
        ),
      );
    }
    const lists = asObject(listsRaw);
    const workspaceId = typeof lists.workspaceId === "string" ? lists.workspaceId : "";
    if (!workspaceId) {
      return commit(
        NextResponse.json(
          { error: "找不到工作区", code: "share_create_failed" },
          { status: 500 },
        ),
      );
    }

    let snapshot: ShareSnapshot;
    let targetId = "";

    if (resourceType === "watchlist") {
      const summaries = Array.isArray(lists.lists) ? lists.lists : [];
      const chosen = resourceId
        ? summaries.find((item) => asObject(item).id === resourceId)
        : (summaries.find((item) => asObject(item).isDefault === true) ?? summaries[0]);
      const listId = chosen ? String(asObject(chosen).id ?? "") : "";
      if (!UUID_RE.test(listId)) {
        return commit(
          NextResponse.json({ error: "自选列表不存在", code: "share_not_found" }, { status: 404 }),
        );
      }

      const { data: payload, error: payloadError } = await supabase.rpc("watchlist_payload", {
        p_list_id: listId,
      });
      if (payloadError || !payload) {
        return commit(
          NextResponse.json({ error: "自选列表不存在", code: "share_not_found" }, { status: 404 }),
        );
      }

      snapshot = buildWatchlistSnapshot(payload as WatchlistPayload);
      targetId = listId;
    } else if (resourceType === "backtest") {
      // The backtest runs in the browser, so the client freezes the summary and
      // we only validate its shape/size before storing it.
      const raw = asObject(body.snapshot);
      const built = parseShareSnapshot({
        ...raw,
        type: "backtest",
        createdAt: new Date().toISOString(),
      });
      if (!built) {
        return commit(
          NextResponse.json(
            { error: "回测结果不完整，无法分享", code: "invalid_share" },
            { status: 400 },
          ),
        );
      }

      const candidateId =
        typeof body.resourceId === "string" && UUID_RE.test(body.resourceId)
          ? body.resourceId
          : typeof raw.id === "string" && UUID_RE.test(raw.id)
            ? raw.id
            : "";
      if (!candidateId) {
        return commit(
          NextResponse.json(
            { error: "回测快照标识不合法", code: "invalid_share" },
            { status: 400 },
          ),
        );
      }

      snapshot = built;
      targetId = candidateId;
    } else if (resourceType === "report") {
      const raw = asObject(body.snapshot);
      const built = parseShareSnapshot({
        ...raw,
        type: "report",
        createdAt: new Date().toISOString(),
      });
      if (!built) {
        return commit(
          NextResponse.json(
            { error: "简报内容为空，无法分享", code: "invalid_share" },
            { status: 400 },
          ),
        );
      }

      snapshot = built;
      targetId =
        typeof body.resourceId === "string" && UUID_RE.test(body.resourceId)
          ? body.resourceId
          : crypto.randomUUID();
    } else {
      const { data: poolRaw, error: poolError } = await supabase.rpc("get_my_research_pool");
      if (poolError || !poolRaw) {
        return commit(
          NextResponse.json(
            { error: "研究池读取失败", code: "share_create_failed" },
            { status: 500 },
          ),
        );
      }
      const pool = asObject(poolRaw);
      targetId = typeof pool.id === "string" ? pool.id : "";
      if (!UUID_RE.test(targetId)) {
        return commit(
          NextResponse.json({ error: "研究池不存在", code: "share_not_found" }, { status: 404 }),
        );
      }
      snapshot = buildShareSnapshot({
        type: "research_pool",
        title: typeof pool.name === "string" ? pool.name : "Research",
        symbols: Array.isArray(pool.symbols) ? (pool.symbols as string[]) : [],
      });
    }

    if (JSON.stringify(snapshot).length > MAX_SHARE_SNAPSHOT_BYTES) {
      return commit(
        NextResponse.json({ error: "分享内容过大", code: "share_too_large" }, { status: 400 }),
      );
    }

    const token = generateShareToken();
    const tokenHash = await hashShareToken(token);
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

    const { data: inserted, error: insertError } = await supabase
      .from("share_links")
      .insert({
        workspace_id: workspaceId,
        resource_type: resourceType,
        resource_id: targetId,
        token_hash: tokenHash,
        created_by: userData.user.id,
        expires_at: expiresAt,
        snapshot,
      })
      .select("id")
      .single();

    if (insertError || !inserted) {
      return commit(
        NextResponse.json(
          { error: "分享创建失败", code: "share_create_failed" },
          { status: 500 },
        ),
      );
    }

    return commit(
      NextResponse.json(
        {
          link: {
            id: inserted.id,
            url: `${request.nextUrl.origin}/s/${token}`,
            token,
            expiresAt,
            resourceType,
            title: snapshot.title,
          },
        },
        { status: 201 },
      ),
    );
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}

/** DELETE /api/me/share-links?id=<uuid> — revoke (the token stops working). */
export async function DELETE(request: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ error: "认证未启用", code: "auth_disabled" }, { status: 404 });
  }
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "跨站请求被拒绝", code: "invalid_origin" }, { status: 403 });
  }

  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "分享链接不合法", code: "invalid_share" }, { status: 400 });
  }

  try {
    const { supabase, commit } = createRouteSupabase(request);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      return commit(
        NextResponse.json({ error: "请先登录", code: "unauthorized" }, { status: 401 }),
      );
    }

    const { data, error } = await supabase
      .from("share_links")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id)
      .eq("created_by", userData.user.id)
      .select("id");

    if (error) {
      return commit(
        NextResponse.json(
          { error: "分享链接撤销失败", code: "share_revoke_failed" },
          { status: 500 },
        ),
      );
    }
    if (!data || data.length === 0) {
      return commit(
        NextResponse.json({ error: "分享链接不存在", code: "share_not_found" }, { status: 404 }),
      );
    }

    return commit(NextResponse.json({ ok: true }));
  } catch {
    return NextResponse.json(
      { error: "认证服务暂不可用", code: "auth_unavailable" },
      { status: 503 },
    );
  }
}
