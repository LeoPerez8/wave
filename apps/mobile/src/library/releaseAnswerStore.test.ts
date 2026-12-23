import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReleaseAnswer } from "@wave/core";
import {
  MOVE_CHUNK,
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
  const legacyName = (name: string) =>
    name === "releaseDates.answers" || name.startsWith("releaseDates.answer.");
  let reads = 0;
  let largest = 0;
  let removals = 0;
  return {
    data,
    removed,
    reads: () => reads,
    largest: () => largest,
    removals: () => removals,
    readLegacyAsync: async (after: string | null, limit: number) => {
      reads++;
      const page = [...data]
        .filter(([name]) => legacyName(name) && (after === null || name > after))
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .slice(0, limit);
      largest = Math.max(largest, page.length);
      return page;
    },
    removeLegacyAsync: async () => {
      removals++;
      for (const name of [...data.keys()].filter(legacyName)) {
        removed.push(name);
        data.delete(name);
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
    readNow: (key: string) => rows.get(key),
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
  // Nothing read back: answers load on demand, as on any later start.
  assert.deepEqual(db.reads, []);
  await store.warm(["overlap"], () => true);
  assert.deepEqual(store.read("overlap"), found);
});

test("a first start after an update moves thousands of old keys a page and a statement per chunk, and one delete", async () => {
  // A delete per key held the JS thread 12 s on the first start of 1.85.0 (#2381); a read per
  // key, a statement per answer and a read back of all of them froze 1.88.0's for 5.3 s (#2397).
  const perKey: Record<string, ReleaseAnswer> = {};
  for (let index = 0; index < 20_000; index++) perKey[`song-${index}`] = found;
  const storage = phone({ older: failed }, perKey);
  const db = database();
  let turns = 0;
  await releaseAnswerStore(storage).attach({
    ...db.backend,
    freeTurn: async () => {
      turns++;
    },
  });
  // A page of old rows a turn, never all of them in one task: 20,001 rows, then the empty end.
  assert.equal(storage.reads(), 11);
  assert.equal(storage.largest(), MOVE_CHUNK);
  // A statement per chunk of answers, each on its own free turn.
  assert.deepEqual(
    db.imported.map((chunk) => chunk.length),
    [...Array.from({ length: 10 }, () => MOVE_CHUNK), 1],
  );
  // A free turn after each of the 10 full pages read, and before each of the 11 imports.
  assert.equal(turns, 10 + 11);
  assert.equal(storage.removals(), 1);
  assert.deepEqual(db.reads, []);
  assert.equal(storage.data.size, 0);
  assert.equal(db.rows.size, 20_001);
});

test("an interrupted cleanup reruns safely after the SQLite import committed", async () => {
  const storage = phone({ one: found, two: failed });
  const firstDb = database();
  const remove = storage.removeLegacyAsync;
  storage.removeLegacyAsync = async () => {
    throw new Error("process stopped after commit");
  };
  await assert.rejects(releaseAnswerStore(storage).attach(firstDb.backend), /process stopped/);
  assert.equal(storage.data.has("releaseDates.answers"), true);
  storage.removeLegacyAsync = remove;
  const restarted = releaseAnswerStore(storage);
  await restarted.attach(firstDb.backend);
  await restarted.warm(["one", "two"], () => true);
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
  assert.deepEqual(store.read("song"), { ...found, date: "1990" });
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
  assert.deepEqual(store.read("song"), { ...found, date: "1999" });
});

test("completed migration skips all later reads of the old storage", async () => {
  const storage = phone();
  const db = database();
  await releaseAnswerStore(storage).attach(db.backend);
  await releaseAnswerStore(storage).attach(db.backend);
  assert.equal(storage.reads(), 1);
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

test("every warmed answer stays readable, however many songs a playlist or the Library has", async () => {
  const store = releaseAnswerStore(phone());
  const keys = Array.from({ length: 5_000 }, (_, index) => `song-${index}`);
  const db = database(keys.map((key) => ({ key, answer: found })));
  await store.attach(db.backend);
  assert.equal(await store.warm(keys, () => true), true);
  assert.equal(keys.filter((key) => store.read(key) === undefined).length, 0);
  await store.warm(keys, () => true);
  assert.equal(db.reads.length, 1);
});

test("warming says when the stored answers can't be read yet", async () => {
  const store = releaseAnswerStore(phone());
  assert.equal(await store.warm(["song"], () => true), false);
  await store.attach(database([{ key: "song", answer: found }]).backend);
  assert.equal(await store.warm(["song"], () => true), true);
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
