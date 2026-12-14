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
    removeItemSync: (key: string) => {
      removed.push(key);
      data.delete(key);
    },
  };
};

const database = (initial: readonly StoredAnswer[] = []) => {
  const rows = new Map(initial.map(({ key, answer }) => [key, answer]));
  const imported: StoredAnswer[][] = [];
  const reads: string[][] = [];
  const writes: string[] = [];
  const backend: ReleaseAnswerBackend = {
    read: async (keys) => {
      reads.push([...keys]);
      return keys.flatMap((key) => {
        const answer = rows.get(key);
        return answer === undefined ? [] : [{ key, answer }];
      });
    },
    readOne: (key) => rows.get(key),
    readAll: () => [...rows].map(([key, answer]) => ({ key, answer })),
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

test("unchanged answers do no database write or subscriber notification", async () => {
  const store = releaseAnswerStore(phone());
  const db = database([{ key: "song", answer: found }]);
  await store.attach(db.backend);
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
