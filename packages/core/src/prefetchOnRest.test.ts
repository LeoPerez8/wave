import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createPrefetchKeeper,
  PREFETCH_ON_REST,
  prefetchedDrop,
  preloadIsFor,
  restingStill,
} from "./index.ts";

const ALBUM = "/library/album/5";
const PLAYLIST = "/library/playlist/9";

test("a finger that stays within the touch slop rests; one that slides past it is a scroll", () => {
  const down = { x: 100, y: 200 };
  assert.equal(restingStill(down, { x: 103, y: 196 }), true);
  assert.equal(restingStill(down, { x: 100, y: 200 + PREFETCH_ON_REST.slopDp + 1 }), false);
  assert.equal(restingStill(down, { x: 100 - PREFETCH_ON_REST.slopDp - 1, y: 200 }), false);
});

test("a resting finger builds its screen, and the tap's push adopts it", () => {
  const keeper = createPrefetchKeeper();
  assert.deepEqual(keeper.rest(ALBUM, 1_000), { prefetch: ALBUM, drop: null });
  assert.deepEqual(keeper.navigating(ALBUM), { adopted: true, drop: null });
  assert.equal(keeper.kept(), null);
});

test("at most one screen is kept: resting on another tile drops the first", () => {
  const keeper = createPrefetchKeeper();
  keeper.rest(ALBUM, 1_000);
  assert.deepEqual(keeper.rest(PLAYLIST, 1_500), { prefetch: PLAYLIST, drop: ALBUM });
  assert.equal(keeper.kept(), PLAYLIST);
});

test("resting again on the kept tile builds nothing more and keeps it longer", () => {
  const keeper = createPrefetchKeeper();
  keeper.rest(ALBUM, 1_000);
  assert.deepEqual(keeper.rest(ALBUM, 3_000), { prefetch: null, drop: null });
  assert.equal(keeper.expireDueAt(), 3_000 + PREFETCH_ON_REST.keepMs);
});

test("a scroll that takes the touch drops the screen its rest built", () => {
  const keeper = createPrefetchKeeper();
  keeper.rest(ALBUM, 1_000);
  assert.equal(keeper.scrolled(ALBUM), ALBUM);
  assert.equal(keeper.kept(), null);
  // Another tile's scroll leaves the kept screen alone.
  keeper.rest(PLAYLIST, 2_000);
  assert.equal(keeper.scrolled(ALBUM), null);
  assert.equal(keeper.kept(), PLAYLIST);
});

test("a kept screen nobody opened is dropped after a few seconds", () => {
  const keeper = createPrefetchKeeper();
  keeper.rest(ALBUM, 1_000);
  assert.equal(keeper.expire(1_000 + PREFETCH_ON_REST.keepMs - 1), null);
  assert.equal(keeper.expire(1_000 + PREFETCH_ON_REST.keepMs), ALBUM);
  assert.equal(keeper.kept(), null);
  assert.equal(keeper.expireDueAt(), null);
});

test("a push elsewhere drops the kept screen first, so it can't adopt the wrong one", () => {
  const keeper = createPrefetchKeeper();
  keeper.rest(ALBUM, 1_000);
  assert.deepEqual(keeper.navigating("/library/album/6"), { adopted: false, drop: ALBUM });
  assert.equal(keeper.kept(), null);
  assert.deepEqual(keeper.navigating(PLAYLIST), { adopted: false, drop: null });
});

const stack = (
  key: string,
  index: number,
  routes: readonly { key: string; name: string; state?: unknown }[],
) => ({ key, type: "stack", index, routes });

test("a kept screen is dropped from the stack that preloaded it", () => {
  const root = stack("root", 0, [
    { key: "tabs", name: "(tabs)" },
    { key: "lib-1", name: "library", state: stack("lib", 0, [{ key: "a", name: "album/[id]" }]) },
  ]);
  assert.deepEqual(prefetchedDrop(root, "lib-1"), { target: "root", routeName: "library" });
});

test("a preloaded screen inside a nested stack is dropped from that stack", () => {
  const library = stack("lib", 0, [
    { key: "album-1", name: "album/[id]" },
    { key: "artist-2", name: "artist/[id]" },
  ]);
  const root = stack("root", 1, [
    { key: "tabs", name: "(tabs)" },
    { key: "lib-1", name: "library", state: library },
  ]);
  assert.deepEqual(prefetchedDrop(root, "artist-2"), { target: "lib", routeName: "artist/[id]" });
});

test("an adopted screen, one gone, or a drop that would take an open screen along drops nothing", () => {
  const adopted = stack("root", 1, [
    { key: "tabs", name: "(tabs)" },
    { key: "lib-1", name: "library" },
  ]);
  assert.equal(prefetchedDrop(adopted, "lib-1"), null);
  assert.equal(prefetchedDrop(adopted, "lib-9"), null);
  // The removal takes every route of that name but the focused one: here, an open album.
  const library = stack("lib", 1, [
    { key: "album-1", name: "album/[id]" },
    { key: "artist-1", name: "artist/[id]" },
    { key: "album-2", name: "album/[id]" },
  ]);
  assert.equal(prefetchedDrop(library, "album-2"), null);
  const tabs = { key: "tabs", type: "tab", index: 0, routes: [{ key: "t-1", name: "index" }] };
  assert.equal(prefetchedDrop(tabs, "t-1"), null);
});

// expo-router's `routePreloaded` names the route a PRELOAD added, not the href it was for.
const preloadedRoot = (route: object) => ({
  key: "root",
  type: "stack",
  index: 0,
  routes: [{ key: "tabs", name: "(tabs)" }, route],
});

test("a preload report is for the href its route names and params spell", () => {
  const root = preloadedRoot({
    key: "library-1",
    name: "library",
    state: {
      key: "lib",
      index: 0,
      routes: [{ key: "a", name: "album/[id]", params: { id: "5" } }],
    },
  });
  assert.equal(preloadIsFor(root, "library-1", ALBUM), true);
  assert.equal(
    preloadIsFor(root, "library-1", `${ALBUM}?from=home`),
    true,
    "a query isn't a route",
  );
  assert.equal(
    preloadIsFor(root, "library-1", "/library/album/6"),
    false,
    "another album's report",
  );
  assert.equal(preloadIsFor(root, "library-1", PLAYLIST), false);
  assert.equal(preloadIsFor(root, "gone", ALBUM), false);
});

test("a preload deeper in the tree spells its path from the root, groups and index left out", () => {
  const root = {
    key: "root",
    index: 0,
    routes: [
      {
        key: "tabs",
        name: "(tabs)",
        state: {
          key: "t",
          type: "tab",
          index: 0,
          routes: [
            {
              key: "albums",
              name: "albums",
              state: {
                key: "s",
                type: "stack",
                index: 0,
                routes: [
                  { key: "home", name: "index" },
                  { key: "album-1", name: "album/[id]", params: { id: "7" } },
                ],
              },
            },
          ],
        },
      },
    ],
  };
  assert.equal(preloadIsFor(root, "album-1", "/albums/album/7"), true);
  assert.equal(preloadIsFor(root, "album-1", "/library/album/7"), false);
});

test("a leaf that carries its path is matched by it", () => {
  const root = preloadedRoot({
    key: "settings-1",
    name: "settings",
    state: { key: "st", index: 0, routes: [{ key: "x", name: "index", path: "/settings" }] },
  });
  assert.equal(preloadIsFor(root, "settings-1", "/settings"), true);
  assert.equal(preloadIsFor(root, "settings-1", ALBUM), false);
});
