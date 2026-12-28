/**
 * 合并并发的同类请求：同一个 key 正在加载时，后来者等同一个结果。
 *
 * Cloudflare Workers 会在请求结束或被取消时直接停掉它还没做完的工作，
 * 对应的 Promise 永远不会有结果，后来者会一直等到被平台判定卡死（500），
 * 或直接收到「创建它的请求已结束」的报错。
 * 所以发起方定时更新心跳；心跳停了就说明它已经不在，由后来者自己重新加载。
 */

export interface InflightEntry {
  promise: Promise<unknown>;
  lastBeat: number;
  /** 加载真正结束（成功或失败）后为 true */
  settled: boolean;
}

const BEAT_MS = 1_000;
const DEAD_MS = 4_000;
const DEAD = Symbol("dead");

function isDead(entry: InflightEntry) {
  return Date.now() - entry.lastBeat > DEAD_MS;
}

/** 等对方的结果；对方心跳停止，或没做完就报错（平台中断）时返回 DEAD */
async function join(entry: InflightEntry): Promise<unknown> {
  let timer: ReturnType<typeof setInterval> | undefined;
  const watch = new Promise<typeof DEAD>((resolve) => {
    timer = setInterval(() => {
      if (isDead(entry)) resolve(DEAD);
    }, BEAT_MS / 2);
  });
  try {
    return await Promise.race([entry.promise, watch]);
  } catch (error) {
    if (!entry.settled) return DEAD;
    throw error;
  } finally {
    clearInterval(timer);
  }
}

export async function shareInflight<T>(
  store: Map<string, InflightEntry>,
  key: string,
  run: () => Promise<T>,
): Promise<T> {
  for (let existing = store.get(key); existing; existing = store.get(key)) {
    if (!isDead(existing)) {
      const result = await join(existing);
      if (result !== DEAD) return result as T;
    }
    // 只清掉自己看到的那一个，期间可能已有别人重新发起
    if (store.get(key) === existing) store.delete(key);
  }

  const entry: InflightEntry = { promise: Promise.resolve(), lastBeat: Date.now(), settled: false };
  const beat = setInterval(() => {
    entry.lastBeat = Date.now();
  }, BEAT_MS);
  const promise = run().finally(() => {
    entry.settled = true;
    clearInterval(beat);
    if (store.get(key) === entry) store.delete(key);
  });
  entry.promise = promise;
  store.set(key, entry);
  return promise;
}
