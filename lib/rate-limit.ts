/**
 * 轻量固定窗口限流（per-isolate，best-effort）。
 *
 * 定位和 `lib/cache.ts` 一样：**不是分布式配额**。Workers 多实例时每个 isolate 各算各的，
 * 目的是挡住脚本刷接口、前端死循环重试这类"单点高频"问题，而不是精确计费或防 DDoS
 * （后者交给 Cloudflare 的 Rate Limiting 规则）。
 *
 * 纯函数 + 可注入时钟，方便单测；路由侧用 `rateLimitResponse()` 包一层。
 *
 * 这里刻意**不 import `next/server`**：返回普通的 `Response`（Next route handler 接受），
 * 这样单测可以直接在 node 里跑，不用把 Next 运行时拖进测试 bundle。
 */

export interface RateLimitRule {
  /** 窗口内允许的请求数 */
  limit: number;
  /** 窗口长度（毫秒） */
  windowMs: number;
}

export interface RateLimitResult {
  ok: boolean;
  /** 窗口内还剩几次 */
  remaining: number;
  /** 建议的重试等待（秒，至少 1） */
  retryAfterSeconds: number;
}

/** 上限保护：极端情况下也不让 Map 无限增长 */
const MAX_BUCKETS = 5000;

const buckets = new Map<string, { count: number; resetAt: number }>();

function prune(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

/**
 * 记一次请求并判断是否超限。
 *
 * @param key  限流维度，例如 `alerts:put:<userId>` 或 `unsubscribe:<ip>`
 * @param rule 窗口与上限
 * @param now  当前时间（毫秒），测试时注入
 */
export function checkRateLimit(
  key: string,
  rule: RateLimitRule,
  now: number = Date.now(),
): RateLimitResult {
  const limit = Math.max(1, Math.trunc(rule.limit));
  const windowMs = Math.max(1, Math.trunc(rule.windowMs));

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    if (buckets.size >= MAX_BUCKETS) prune(now);
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  if (existing.count >= limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return { ok: true, remaining: limit - existing.count, retryAfterSeconds: 0 };
}

/** 取客户端 IP（Cloudflare 优先），拿不到时回退到固定串，避免所有匿名请求共用空 key。 */
export function clientKey(request: Request): string {
  const headers = request.headers;
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * 超限时返回 429 响应（带 `Retry-After`），未超限返回 null 让路由继续。
 *
 * `scope` 只用于组装 key 与日志，例如 `"alerts:put"`。
 */
export function rateLimitResponse(
  request: Request,
  options: { scope: string; rule: RateLimitRule; identity?: string | null },
): Response | null {
  const identity = options.identity?.trim() || clientKey(request);
  const result = checkRateLimit(`${options.scope}:${identity}`, options.rule);
  if (result.ok) return null;

  return Response.json(
    { error: "请求过于频繁，请稍后再试", code: "rate_limited" },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "Cache-Control": "no-store",
      },
    },
  );
}

/** 清空计数（只给测试用）。 */
export function resetRateLimits(): void {
  buckets.clear();
}

/** 当前桶数量（诊断 / 测试用）。 */
export function rateLimitBucketCount(): number {
  return buckets.size;
}
