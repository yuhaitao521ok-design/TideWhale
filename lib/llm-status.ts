import { cached } from "@/lib/cache";

/**
 * AI 模型可用性：供前端的模型选择器展示，也让「自动」优先避开刚失败的模型。
 *
 * 两个来源，都不消耗模型额度：
 *  1. 本站最近真实调用的结果（per-isolate，与 lib/cache.ts 一样属于尽力而为）；
 *  2. OpenRouter 公开的端点状态。它看不出免费额度是否拥挤（被限流时仍显示正常），
 *     所以只能得出「在线」，不能当作「可用」。
 */

export type ModelStatus = "available" | "online" | "busy" | "unavailable" | "unknown";
export type ModelOutcome = "ok" | "busy" | "failed";

export interface ModelInfo {
  id: string;
  name: string;
  status: ModelStatus;
}

const OUTCOME_TTL_MS = 10 * 60_000;
/** 「自动」在这段时间内把刚失败的模型排到最后 */
const AVOID_MS = 3 * 60_000;
const ENDPOINT_TIMEOUT_MS = 6_000;

const outcomes = new Map<string, { outcome: ModelOutcome; at: number }>();

export function recordModelOutcome(model: string, outcome: ModelOutcome, now = Date.now()): void {
  outcomes.set(model, { outcome, at: now });
}

export function clearModelOutcomes(): void {
  outcomes.clear();
}

function recentOutcome(model: string, maxAgeMs: number, now: number): ModelOutcome | null {
  const entry = outcomes.get(model);
  return entry && now - entry.at < maxAgeMs ? entry.outcome : null;
}

/** 刚失败过的模型排到最后，其余保持配置顺序 */
export function preferHealthyModels(models: string[], now = Date.now()): string[] {
  const failedRecently = (model: string) => {
    const outcome = recentOutcome(model, AVOID_MS, now);
    return outcome === "busy" || outcome === "failed";
  };
  return [
    ...models.filter((model) => !failedRecently(model)),
    ...models.filter((model) => failedRecently(model)),
  ];
}

interface PublicState {
  name: string | null;
  online: boolean;
}

/**
 * 解析 OpenRouter `/models/:id/endpoints` 的响应。
 * status 为负只表示排序被降级，端点可能仍在正常服务，所以有近 30 分钟在线率时以它为准。
 */
export function parsePublicState(body: unknown): PublicState {
  const data = (body as { data?: { name?: unknown; endpoints?: unknown } } | null)?.data;
  const endpoints = Array.isArray(data?.endpoints) ? (data.endpoints as { status?: unknown; uptime_last_30m?: unknown }[]) : [];
  return {
    // "Prime Intellect: INTELLECT-4 (free)" → "INTELLECT-4"
    name:
      typeof data?.name === "string"
        ? data.name.replace(/^[^:]+:\s*/, "").replace(/\s*\(free\)$/i, "").trim() || null
        : null,
    online: endpoints.some((item) =>
      typeof item?.uptime_last_30m === "number"
        ? item.uptime_last_30m >= 50
        : typeof item?.status !== "number" || item.status >= 0,
    ),
  };
}

async function loadPublicState(model: string): Promise<PublicState> {
  const response = await fetch(`https://openrouter.ai/api/v1/models/${model}/endpoints`, {
    cache: "no-store",
    signal: AbortSignal.timeout(ENDPOINT_TIMEOUT_MS),
  });
  if (response.status === 404) return { name: null, online: false };
  if (!response.ok) throw new Error(`OpenRouter 状态接口异常（${response.status}）`);
  return parsePublicState(await response.json());
}

export function resolveModelStatus(
  model: string,
  state: PublicState | null,
  now = Date.now(),
): ModelStatus {
  const outcome = recentOutcome(model, OUTCOME_TTL_MS, now);
  if (outcome === "ok") return "available";
  if (outcome === "busy") return "busy";
  if (outcome === "failed" || state?.online === false) return "unavailable";
  return state ? "online" : "unknown";
}

export async function getModelInfos(models: string[]): Promise<ModelInfo[]> {
  return Promise.all(
    models.map(async (id) => {
      const state = await cached(`llm-status:${id}`, 120, 600, () => loadPublicState(id))
        .then((result) => result.value)
        .catch(() => null);
      const fallbackName = (id.split("/").pop() ?? id).replace(/:free$/, "");
      return { id, name: state?.name ?? fallbackName, status: resolveModelStatus(id, state) };
    }),
  );
}
