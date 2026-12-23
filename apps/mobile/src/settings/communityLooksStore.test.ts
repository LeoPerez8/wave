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

test("a next page says it's loading, then that it failed, and trying again goes on from there", async () => {
  let answer: { ok: (text: string) => void; fail: () => void } | null = null;
  const store = communityLooksStore({
    fetchPage: (cursor) =>
      cursor === null
        ? Promise.resolve(page(["a"], "24"))
        : new Promise((ok, fail) => (answer = { ok, fail: () => fail(new Error("offline")) })),
    kept: keptValue(),
  });
  await store.load();
  assert.equal(store.get().nextPage, "idle");

  const failing = store.loadMore();
  assert.equal(store.get().nextPage, "loading");
  answer!.fail();
  await failing;
  assert.equal(store.get().nextPage, "failed");
  assert.equal(store.get().more, true);
  assert.equal(store.get().status, "loaded");
  assert.deepEqual(
    store.get().looks.map((each) => each.id),
    ["a"],
  );

  const again = store.loadMore();
  assert.equal(store.get().nextPage, "loading");
  answer!.ok(page(["b"], null));
  await again;
  assert.equal(store.get().nextPage, "idle");
  assert.deepEqual(
    store.get().looks.map((each) => each.id),
    ["a", "b"],
  );
});

test("loading the first page again clears a next page's failure", async () => {
  let online = true;
  const store = communityLooksStore({
    fetchPage: async () => {
      if (!online) throw new Error("offline");
      return page(["a"], "24");
    },
    kept: keptValue(),
  });
  await store.load();
  online = false;
  await store.loadMore();
  assert.equal(store.get().nextPage, "failed");
  online = true;
  await store.load();
  assert.equal(store.get().nextPage, "idle");
});

/** A page fetch that waits until the test lets it answer. */
const held = () => {
  const waiting: { readonly cursor: string | null; readonly answer: (text: string) => void }[] = [];
  const fetchPage = (cursor: string | null) =>
    new Promise<string>((answer) => waiting.push({ cursor, answer }));
  return { fetchPage, waiting };
};

test("after the account changes, the first page is loaded again and the old one is forgotten", async () => {
  let account = "ana";
  const kept = keptValue();
  const store = communityLooksStore({
    fetchPage: async () => (account === "ana" ? page(["bo-1"], "24") : page(["ana-1"], null)),
    kept,
  });
  await store.load();
  account = "bo";
  const restarted = store.restart();
  // The old account's Looks are gone at once, before the new page answers.
  assert.deepEqual(store.get().looks, []);
  await restarted;
  assert.deepEqual(
    store.get().looks.map((each) => each.id),
    ["ana-1"],
  );
  assert.equal(store.get().more, false);
  assert.equal(kept.get(), page(["ana-1"], null));
});

test("a page on its way for the old account is dropped when the account changes", async () => {
  const { fetchPage, waiting } = held();
  const kept = keptValue();
  const store = communityLooksStore({ fetchPage, kept });
  const first = store.load();
  const restarted = store.restart();
  assert.equal(waiting.length, 2);
  waiting[1]?.answer(page(["new"], null));
  await restarted;
  waiting[0]?.answer(page(["old"], "24"));
  await first;
  assert.deepEqual(
    store.get().looks.map((each) => each.id),
    ["new"],
  );
  assert.equal(store.get().more, false);
  assert.equal(kept.get(), page(["new"], null));
});

test("a next page on its way for the old account is dropped too", async () => {
  const { fetchPage, waiting } = held();
  const store = communityLooksStore({ fetchPage, kept: keptValue() });
  const first = store.load();
  waiting[0]?.answer(page(["a"], "24"));
  await first;
  const more = store.loadMore();
  const restarted = store.restart();
  waiting[2]?.answer(page(["b"], null));
  await restarted;
  waiting[1]?.answer(page(["old-next"], null));
  await more;
  assert.deepEqual(
    store.get().looks.map((each) => each.id),
    ["b"],
  );
});

test("offline after the account changes, the old account's kept page isn't shown", async () => {
  let online = true;
  const kept = keptValue();
  const store = communityLooksStore({
    fetchPage: async () => {
      if (!online) throw new Error("offline");
      return page(["a"], null);
    },
    kept,
  });
  await store.load();
  online = false;
  await store.restart();
  assert.equal(store.get().status, "failed");
  assert.deepEqual(store.get().looks, []);
  assert.equal(kept.get(), null);
});

test("a gallery no screen has shown only forgets its kept page when the account changes", async () => {
  let calls = 0;
  const kept = keptValue(page(["old"], null));
  const store = communityLooksStore({
    fetchPage: async () => {
      calls++;
      return page(["a"], null);
    },
    kept,
  });
  await store.restart();
  assert.equal(calls, 0);
  assert.equal(store.get().status, "idle");
  assert.equal(kept.get(), null);
});
