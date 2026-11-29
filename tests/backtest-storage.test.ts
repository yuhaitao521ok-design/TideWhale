import { test } from "node:test";
import assert from "node:assert/strict";

import {
  libraryCacheKey,
  readLibraryCache,
  snapshotsCacheKey,
  writeLibraryCache,
  writeSnapshotsCache,
} from "@/lib/backtest-storage";
import { emptyLibrary } from "@/lib/backtest-library";

function memoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    dump: () => Object.fromEntries(store),
  };
}

test("缓存键：按用户隔离且带版本号", () => {
  assert.equal(libraryCacheKey("u1"), "data-insider:user:u1:backtest-library:v2");
  assert.equal(snapshotsCacheKey("u1"), "data-insider:user:u1:backtest-snapshots:v1");
  assert.notEqual(libraryCacheKey("u1"), libraryCacheKey("u2"));
});

test("库缓存：写入后能读回（经过 sanitizeLibrary）", () => {
  const storage = memoryStorage();
  const library = emptyLibrary();
  writeLibraryCache("u1", library, storage);

  assert.ok(storage.dump()[libraryCacheKey("u1")]);
  const restored = readLibraryCache("u1", storage);
  assert.ok(restored);
  assert.deepEqual(restored?.symbols ?? [], library.symbols);
});

test("库缓存：空 key / 坏 JSON / 非对象都返回 null", () => {
  assert.equal(readLibraryCache("u1", memoryStorage()), null);
  assert.equal(
    readLibraryCache("u1", memoryStorage({ [libraryCacheKey("u1")]: "{not json" })),
    null,
  );
});

test("快照缓存：写入的是序列化结果", () => {
  const storage = memoryStorage();
  writeSnapshotsCache("u1", [], storage);
  const raw = storage.dump()[snapshotsCacheKey("u1")];
  assert.ok(raw);
  assert.doesNotThrow(() => JSON.parse(raw));
});

test("storage 为 null 或抛异常时静默跳过", () => {
  assert.equal(readLibraryCache("u1", null), null);
  assert.doesNotThrow(() => writeLibraryCache("u1", emptyLibrary(), null));
  assert.doesNotThrow(() => writeSnapshotsCache("u1", [], null));

  const throwing = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.equal(readLibraryCache("u1", throwing), null);
  assert.doesNotThrow(() => writeLibraryCache("u1", emptyLibrary(), throwing));
  assert.doesNotThrow(() => writeSnapshotsCache("u1", [], throwing));
});
