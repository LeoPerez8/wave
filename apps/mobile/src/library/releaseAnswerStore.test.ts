import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReleaseAnswer } from "@wave/core";
import { releaseAnswerStore } from "./releaseAnswerStore.ts";

const found: ReleaseAnswer = { date: "1985-06", source: "first-release", retryAt: null };
const failed: ReleaseAnswer = { date: null, source: "failed", retryAt: 123456789 };
const phone = (legacy: Record<string, ReleaseAnswer> = {}) => {
  const data = new Map([["releaseDates.answers", JSON.stringify(legacy)]]);
  const writes: string[] = [];
  return {
    data,
    writes,
    getItemSync: (key: string) => data.get(key) ?? null,
    getAllKeysSync: () => [...data.keys()],
    getAllKeysAsync: async () => [...data.keys()],
    getItemAsync: async (key: string) => data.get(key) ?? null,
    setItemSync: (key: string, value: string) => {
      writes.push(value);
      data.set(key, value);
    },
    removeItemSync: (key: string) => {
      data.delete(key);
    },
  };
};

test("a keyed lookup or change never enumerates unrelated answers", () => {
  const storage = phone();
  storage.data.delete("releaseDates.answers");
  storage.data.set("releaseDates.answer.song", JSON.stringify({ "": found }));
  storage.getAllKeysSync = () => {
    throw Error("unexpected full read");
  };
  const store = releaseAnswerStore(storage);
  assert.deepEqual(store.read("song"), found);
  store.put("other", failed);
  assert.deepEqual(store.read("other"), failed);
  store.remove("song");
  assert.equal(store.read("song"), undefined);
  assert.deepEqual(releaseAnswerStore(storage).read("other"), failed);
});

test("cold playlist reads are asynchronous, bounded and cannot overwrite newer answers", async () => {
  const storage = phone();
  storage.data.delete("releaseDates.answers");
  const requests: string[] = [];
  const store = releaseAnswerStore({
    ...storage,
    getItemAsync: async (key: string) => {
      if (key === "releaseDates.answers") return null;
      requests.push(key);
      return JSON.stringify({ "": found });
    },
    getAllKeysAsync: async () => ["releaseDates.answer.song", "releaseDates.answer.other"],
  });
  assert.equal(store.peek("song"), undefined);
  assert.deepEqual(requests, []);
  const load = store.warm(
    ["song", "other", ...Array.from({ length: 10000 }, (_, i) => String(i))],
    () => true,
    async () => {},
  );
  store.put("song", failed);
  await load;
  assert.deepEqual(store.peek("song"), failed);
  assert.deepEqual(store.peek("other"), found);
  assert.ok(requests.length <= 2);
});

test("one answer writes only that answer with 20,000 stored answers", () => {
  const storage = phone(
    Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`song${i}`, found])),
  );
  const store = releaseAnswerStore(storage);
  assert.equal(Object.keys(store.get()).length, 20_000);
  storage.writes.length = 0;
  store.put("new song", failed);
  assert.equal(storage.writes.length, 1);
  assert.ok(storage.writes[0]!.length < 150);
  assert.deepEqual(releaseAnswerStore(storage).get()["new song"], failed);
});

test("migration keeps dates and retry deadlines; removal survives restart", () => {
  const storage = phone({ found, failed });
  const store = releaseAnswerStore(storage);
  assert.deepEqual(store.get(), { found, failed });
  assert.equal(storage.data.has("releaseDates.answers"), false);
  store.remove("found");
  store.put("download", found);
  assert.deepEqual(releaseAnswerStore(storage).get(), { failed, download: found });
});

test("failed writes leave memory and subscribers unchanged", () => {
  const storage = phone();
  const store = releaseAnswerStore(storage);
  store.get();
  let changes = 0;
  store.subscribe(() => changes++);
  storage.setItemSync = () => {
    throw new Error("disk full");
  };
  assert.throws(() => store.put("song", found), /disk full/);
  assert.deepEqual(store.get(), {});
  assert.equal(changes, 0);
});

test("migration resumes after a storage failure without dropping old answers", () => {
  const storage = phone({ found, failed });
  const write = storage.setItemSync;
  let writes = 0;
  storage.setItemSync = (key, value) => {
    if (++writes === 2) throw new Error("interrupted");
    write(key, value);
  };
  assert.throws(() => releaseAnswerStore(storage).get(), /interrupted/);
  assert.equal(storage.data.has("releaseDates.answers"), true);
  storage.setItemSync = write;
  assert.deepEqual(releaseAnswerStore(storage).get(), { found, failed });
  assert.equal(storage.data.has("releaseDates.answers"), false);
});

test("readers receive a new snapshot and can unsubscribe", () => {
  const store = releaseAnswerStore(phone());
  const before = store.get();
  let changes = 0;
  const unsubscribe = store.subscribe(() => changes++);
  store.put("song", found);
  assert.deepEqual(before, {});
  assert.deepEqual(store.get(), { song: found });
  assert.equal(changes, 1);
  unsubscribe();
  store.remove("song");
  assert.equal(changes, 1);
});

test("an unchanged answer preserves its snapshot and does no storage or publication work", () => {
  const storage = phone({ song: found });
  const store = releaseAnswerStore(storage);
  const snapshot = store.get();
  let changes = 0;
  store.subscribe(() => changes++);
  storage.writes.length = 0;
  store.put("song", { ...found });
  assert.equal(store.get(), snapshot);
  assert.equal(changes, 0);
  assert.equal(storage.writes.length, 0);
  store.put("song", { ...found, version: 4 });
  assert.equal(changes, 1);
});

test("sparse lookups yield between misses and reuse the answer directory for later edits", async () => {
  const storage = phone();
  storage.data.delete("releaseDates.answers");
  let directories = 0;
  let turns = 0;
  const store = releaseAnswerStore({
    ...storage,
    getAllKeysAsync: async () => {
      directories++;
      return [];
    },
    getItemSync: () => {
      throw Error("unexpected sync miss");
    },
  });
  const keys = Array.from({ length: 10000 }, (_, i) => String(i));
  await store.warm(
    keys,
    () => turns < 2,
    async () => {
      turns++;
    },
  );
  assert.equal(turns, 2);
  await store.warm(
    ["new"],
    () => true,
    async () => {},
  );
  assert.equal(store.read("another"), undefined);
  assert.equal(directories, 1);
  store.put("another", found);
  assert.deepEqual(store.read("another"), found);
});
