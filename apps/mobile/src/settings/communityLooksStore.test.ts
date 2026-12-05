import assert from "node:assert/strict";
import { test } from "node:test";

import { communityLooksStore } from "./communityLooksStore.ts";

const look = (id: string) => ({
  id,
  name: `Look ${id}`,
  snapshot: '{"appearance":"dark"}',
  author: { name: "Ana Lima", photoUrl: null },
});

const page = (ids: readonly string[], next: string | null) =>
  JSON.stringify({ looks: ids.map(look), next });

/** A phone's kept value, as the key-value store would hold it. */
const keptValue = (initial: string | null = null) => {
  let value = initial;
  return { get: () => value, set: (next: string | null) => (value = next) };
};

test("loads the newest Looks, then the next page by its cursor", async () => {
  const asked: (string | null)[] = [];
  const store = communityLooksStore({
    fetchPage: async (cursor) => {
      asked.push(cursor);
      return cursor === null ? page(["a", "b"], "24") : page(["c"], null);
    },
    kept: keptValue(),
  });
  assert.equal(store.get().status, "idle");
  await store.load();
  assert.deepEqual(
    store.get().looks.map((each) => each.id),
    ["a", "b"],
  );
  assert.equal(store.get().status, "loaded");
  assert.equal(store.get().more, true);
  await store.loadMore();
  assert.deepEqual(
    store.get().looks.map((each) => each.id),
    ["a", "b", "c"],
  );
  assert.equal(store.get().more, false);
  // Nothing more to ask for.
  await store.loadMore();
  assert.deepEqual(asked, [null, "24"]);
});

test("offline, it shows what it last loaded; with nothing loaded before, it says it can't load", async () => {
  const kept = keptValue();
  let online = true;
  const fetchPage = async () => {
    if (!online) throw new Error("offline");
    return page(["a"], null);
  };
  await communityLooksStore({ fetchPage, kept }).load();

  online = false;
  const later = communityLooksStore({ fetchPage, kept });
  await later.load();
  assert.deepEqual(
    later.get().looks.map((each) => each.id),
    ["a"],
  );
  assert.equal(later.get().status, "offline");

  const fresh = communityLooksStore({ fetchPage, kept: keptValue() });
  await fresh.load();
  assert.deepEqual(fresh.get().looks, []);
  assert.equal(fresh.get().status, "failed");
});

test("an answer that isn't a page counts as not loading", async () => {
  const store = communityLooksStore({
    fetchPage: async () => "<html>",
    kept: keptValue(),
  });
  await store.load();
  assert.equal(store.get().status, "failed");
});

test("a page loads once at a time", async () => {
  let calls = 0;
  const store = communityLooksStore({
    fetchPage: async () => {
      calls++;
      return page(["a"], null);
    },
    kept: keptValue(),
  });
  await Promise.all([store.load(), store.load()]);
  assert.equal(calls, 1);
});

test("a Look the next page repeats, as the sort moved, is shown once", async () => {
  const store = communityLooksStore({
    // A Look published meanwhile pushed "b" down onto the next page.
    fetchPage: async (cursor) => (cursor === null ? page(["a", "b"], "2") : page(["b", "c"], null)),
    kept: keptValue(),
  });
  await store.load();
  await store.loadMore();
  assert.deepEqual(
    store.get().looks.map((each) => each.id),
    ["a", "b", "c"],
  );
});
