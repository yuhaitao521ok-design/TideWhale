/**
 * 跨实例共享的短期缓存（Cloudflare Cache API，同一机房内的 Worker 实例共用）。
 *
 * lib/cache.ts 只在单个实例内有效；Worker 会同时开很多实例，每个都单独请求上游就容易被限流。
 * 本地 Node / Vercel / workers.dev 没有可用的 Cache API，此时读不到、写入跳过，不影响正确性。
 * 键用不存在的域名，外部请求访问不到这些内容。
 */

const KEY_ORIGIN = "https://edge-cache.invalid/";

interface EdgeCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
}

function edgeCache(): EdgeCache | null {
  const storage = (globalThis as { caches?: { default?: EdgeCache } }).caches;
  return storage?.default ?? null;
}

const urlOf = (key: string) => `${KEY_ORIGIN}${encodeURIComponent(key)}`;

export async function readEdge<T>(key: string): Promise<T | null> {
  try {
    const response = await edgeCache()?.match(urlOf(key));
    return response ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function writeEdge(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  try {
    await edgeCache()?.put(
      urlOf(key),
      Response.json(value, { headers: { "Cache-Control": `public, max-age=${ttlSeconds}` } }),
    );
  } catch {
    // 写缓存失败不影响本次请求
  }
}

/**
 * 新鲜期内直接用共享结果；过期后重新加载，加载失败时退回旧结果（最多保留 keepSeconds）。
 * shouldStore 返回 false 的结果（例如不完整的数据）不写入。
 */
export async function edgeCached<T>(
  key: string,
  freshSeconds: number,
  keepSeconds: number,
  loader: () => Promise<T>,
  shouldStore: (value: T) => boolean = () => true,
): Promise<T> {
  const saved = await readEdge<{ value: T; savedAt: number }>(key);
  if (saved && Date.now() - saved.savedAt < freshSeconds * 1000) return saved.value;
  let value: T;
  try {
    value = await loader();
  } catch (error) {
    if (saved) return saved.value;
    throw error;
  }
  if (shouldStore(value)) {
    await writeEdge(key, { value, savedAt: Date.now() }, keepSeconds);
    return value;
  }
  return saved?.value ?? value;
}
