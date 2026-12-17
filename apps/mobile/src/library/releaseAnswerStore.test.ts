import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReleaseAnswer } from "@wave/core";
import {
  releaseAnswerStore,
  type ReleaseAnswerBackend,
  type StoredAnswer,
} from "./releaseAnswerStore.ts";

const found: ReleaseAnswer = { date: "1985-06", source: "first-release", retryAt: null };
const failed: ReleaseAnswer = { date: null, source: "failed", retryAt: 123456789 };

const phone = (
  legacy: Record<string, ReleaseAnswer> = {},
  perKey: Record<string, ReleaseAnswer> = {},
) => {
  const data = new Map<string, string>();
  if (Object.keys(legacy).length) data.set("releaseDates.answers", JSON.stringify(legacy));
  for (const [key, answer] of Object.entries(perKey))
    data.set(`releaseDates.answer.${key}`, JSON.stringify({ "": answer }));
  const removed: string[] = [];
  return {
    data,
    removed,
    getAllKeysAsync: async () => [...data.keys()],
    getItemAsync: async (key: string) => data.get(key) ?? null,
    removeAllSync: (keys: string[]) => {
      for (const key of keys) {
        removed.push(key);
        data.delete(key);
      }
    },
  };
};

const database = (initial: readonly StoredAnswer[] = []) => {
  const rows = new Map(initial.map(({ key, answer }) => [key, answer]));
  const imported: StoredAnswer[][] = [];
  const reads: string[][] = [];
  const writes: string[] = [];
  let migrated = false;
  const backend: ReleaseAnswerBackend = {
    read: async (keys) => {
      reads.push([...keys]);
      return keys.flatMap((key) => {
        const answer = rows.get(key);
        return answer === undefined ? [] : [{ key, answer }];
      });
    },
    migrationComplete: () => migrated,
    markMigrationComplete: () => {
      migrated = true;
    },
    save: (key, answer) => {
      writes.push(key);
      rows.set(key, answer);
    },
    remove: (key) => {
      writes.push(`-${key}`);
      rows.delete(key);
    },
    import: (entries) => {
      imported.push([...entries]);
      for (const { key, answer } of entries) if (!rows.has(key)) rows.set(key, answer);
    },
  };
  return { backend, rows, imported, reads, writes };
};

test("startup copies aggregate and per-key answers into SQLite before deleting old keys", async () => {
  const storage = phone({ aggregate: found, overlap: failed }, { overlap: found, keyed: failed });
  const db = database();
  const store = releaseAnswerStore(storage);
  await store.attach(db.backend);
  assert.deepEqual(
    db.rows,
    new Map([
      ["aggregate", found],
      ["overlap", found],
      ["keyed", failed],
    ]),
  );
  assert.deepEqual(storage.removed.sort(), [
    "releaseDates.answer.keyed",
    "releaseDates.answer.overlap",
    "releaseDates.answers",
  ]);
  assert.deepEqual(store.read("overlap"), found);
});

test("startup removes thousands of old keys in one transaction, never a write per key", async () => {
  // A synchronous delete per key held the JS thread 12 s on the first start of 1.85.0 (#2381).
  const perKey: Record<string, ReleaseAnswer> = {};
  for (let index = 0; index < 3000; index++) perKey[`song-${index}`] = found;
  const storage = phone({}, perKey);
  const batches: number[] = [];
  const batched = {
    getAllKeysAsync: storage.getAllKeysAsync,
    getItemAsync: storage.getItemAsync,
    removeAllSync: (keys: string[]) => {
      batches.push(keys.length);
      storage.removeAllSync(keys);
    },
    removeItemSync: () => assert.fail("a synchronous write per key"),
  };
  const db = database();
  await releaseAnswerStore(batched).attach(db.backend);
  assert.deepEqual(batches, [3000]);
  assert.equal(storage.data.size, 0);
  assert.equal(db.rows.size, 3000);
});

test("an interrupted cleanup reruns safely after the SQLite transaction committed", async () => {
  const storage = phone({ one: found, two: failed });
  const firstDb = database();
  const interrupted: ReleaseAnswerBackend = {
    ...firstDb.backend,
    read: async () => {
      throw new Error("process stopped after commit");
    },
  };
  await assert.rejects(releaseAnswerStore(storage).attach(interrupted), /process stopped/);
  assert.equal(storage.data.has("releaseDates.answers"), true);
  const restarted = releaseAnswerStore(storage);
  await restarted.attach(firstDb.backend);
  assert.deepEqual(restarted.get(), { one: found, two: failed });
  assert.equal(storage.data.size, 0);
  assert.equal(firstDb.imported.length, 2);
});

test("playlist warming makes one batched read and never replaces a newer write", async () => {
  const storage = phone();
  const db = database([
    { key: "song", answer: found },
    { key: "other", answer: failed },
  ]);
  const store = releaseAnswerStore(storage);
  await store.attach(db.backend);
  await store.warm(["song", "other", "song"], () => true);
  assert.deepEqual(db.reads, [["song", "other"]]);
  store.put("song", { ...found, date: "1990" });
  assert.deepEqual(store.peek("song"), { ...found, date: "1990" });
});

test("a write during the batched read wins over the older database value", async () => {
  const store = releaseAnswerStore(phone());
  const db = database([{ key: "song", answer: found }]);
  let finish!: (value: readonly StoredAnswer[]) => void;
  const delayed: ReleaseAnswerBackend = {
    ...db.backend,
    read: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  };
  await store.attach(delayed);
  const warming = store.warm(["song"], () => true);
  await Promise.resolve();
  store.put("song", { ...found, date: "1999" });
  finish([{ key: "song", answer: found }]);
  await warming;
  assert.deepEqual(store.peek("song"), { ...found, date: "1999" });
});

test("completed migration skips all later key-directory scans", async () => {
  const storage = phone();
  let scans = 0;
  const original = storage.getAllKeysAsync;
  storage.getAllKeysAsync = async () => {
    scans++;
    return original();
  };
  const db = database();
  await releaseAnswerStore(storage).attach(db.backend);
  await releaseAnswerStore(storage).attach(db.backend);
  assert.equal(scans, 1);
});

test("calls before attach return unknown or queue a write without throwing", async () => {
  const store = releaseAnswerStore(phone());
  assert.equal(store.read("song"), undefined);
  store.put("song", found);
  assert.deepEqual(store.get(), { song: found });
  const db = database();
  await store.attach(db.backend);
  assert.deepEqual(db.rows.get("song"), found);
});

test("the in-memory memo evicts old answers after a large playlist warm", async () => {
  const store = releaseAnswerStore(phone());
  const db = database(
    Array.from({ length: 2_001 }, (_, index) => ({ key: `song-${index}`, answer: found })),
  );
  await store.attach(db.backend);
  await store.warm(
    Array.from({ length: 2_001 }, (_, index) => `song-${index}`),
    () => true,
  );
  assert.equal(store.peek("song-0"), undefined);
  assert.deepEqual(store.peek("song-2000"), found);
});

test("unchanged answers do no database write or subscriber notification", async () => {
  const store = releaseAnswerStore(phone());
  const db = database([{ key: "song", answer: found }]);
  await store.attach(db.backend);
  await store.warm(["song"], () => true);
  const snapshot = store.get();
  let changes = 0;
  store.subscribe(() => changes++);
  store.put("song", { ...found });
  assert.equal(store.get(), snapshot);
  assert.deepEqual(db.writes, []);
  assert.equal(changes, 0);
  store.put("song", { ...found, version: 4 });
  assert.deepEqual(db.writes, ["song"]);
  assert.equal(changes, 1);
});

test("clear and update change the snapshot and notify subscribers", async () => {
  const store = releaseAnswerStore(phone());
  const db = database();
  await store.attach(db.backend);
  let changed = "";
  store.subscribe((key) => (changed = key));
  store.put("song", found);
  assert.deepEqual(store.get(), { song: found });
  assert.equal(changed, "song");
  store.remove("song");
  assert.deepEqual(store.get(), {});
  assert.equal(changed, "song");
  assert.deepEqual(db.writes, ["song", "-song"]);
});

test("failed durable writes leave the cache and subscribers unchanged", async () => {
  const store = releaseAnswerStore(phone());
  const db = database();
  await store.attach({
    ...db.backend,
    save: () => {
      throw new Error("disk full");
    },
  });
  let changes = 0;
  store.subscribe(() => changes++);
  assert.throws(() => store.put("song", found), /disk full/);
  assert.deepEqual(store.get(), {});
  assert.equal(changes, 0);
});
