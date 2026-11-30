import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A tile's resting finger builds its screen (#1603): the tap's push adopts it, once its build
// committed; a scroll, an expiry or a push elsewhere drops it from the stack that preloaded it.

type Navigation = {
  calls: string[];
  dispatched: unknown[];
  root: unknown;
  preloaded: ((event: { routeKey: string }) => void)[];
};
const navigation: Navigation = { calls: [], dispatched: [], root: undefined, preloaded: [] };
Object.assign(globalThis, { __prefetchTest: navigation });

const [{ prefetchOnRest, navigateAdopting }] = await loadWithStubs<
  [typeof import("./prefetchOnRest.ts")]
>([import.meta.resolve("./prefetchOnRest.ts")], {
  "expo-router": stubModule(`
    const navigation = globalThis.__prefetchTest;
    export const router = { prefetch: (href) => navigation.calls.push("prefetch " + href) };
    export const unstable_navigationEvents = {
      addListener: (_type, listener) => { navigation.preloaded.push(listener); return () => {}; },
    };
  `),
  "expo-router/build/global-state/navigationRef": stubModule(`
    const navigation = globalThis.__prefetchTest;
    export const navigationRef = {
      current: {
        getRootState: () => navigation.root,
        dispatch: (action) => { navigation.dispatched.push(action); navigation.calls.push("dispatch " + action.type); },
      },
    };
  `),
  "@/log/appLog": stubModule(`export const appLog = () => {};`),
});

const ALBUM = "/library/album/5";
const reset = () => {
  navigation.calls = [];
  navigation.dispatched = [];
};
/** The root stack once [href]'s build committed as route [routeKey], preloaded over Home. */
const preloadedOverHome = (routeKey: string) => {
  navigation.root = {
    key: "root",
    type: "stack",
    index: 0,
    routes: [
      { key: "tabs", name: "(tabs)" },
      { key: routeKey, name: "library" },
    ],
  };
  for (const listener of navigation.preloaded) listener({ routeKey });
};
const push = (href: string) => () => navigation.calls.push(`push ${href}`);

test("a tap's push adopts the screen its resting finger built", () => {
  reset();
  prefetchOnRest(ALBUM);
  preloadedOverHome("library-1");
  navigateAdopting(ALBUM, push(ALBUM));
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, `push ${ALBUM}`]);
});

test("a push that lands while the build still renders waits for its commit", () => {
  reset();
  prefetchOnRest(ALBUM);
  navigateAdopting(ALBUM, push(ALBUM));
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`], "it would throw the build away");
  preloadedOverHome("library-2");
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, `push ${ALBUM}`]);
});

test("a scroll that takes the touch drops the screen from the stack that preloaded it", () => {
  reset();
  const undo = prefetchOnRest(ALBUM);
  preloadedOverHome("library-3");
  undo();
  assert.deepEqual(navigation.dispatched, [
    { type: "REMOVE_ROUTES", payload: { routeNames: ["library"] }, target: "root" },
  ]);
});

test("a push elsewhere drops the kept screen before it runs", () => {
  reset();
  prefetchOnRest(ALBUM);
  preloadedOverHome("library-4");
  navigateAdopting("/library/playlist/9", push("/library/playlist/9"));
  assert.deepEqual(navigation.calls, [
    `prefetch ${ALBUM}`,
    "dispatch REMOVE_ROUTES",
    "push /library/playlist/9",
  ]);
});

test("a screen dropped before its build reported is dropped as it reports", () => {
  reset();
  const undo = prefetchOnRest(ALBUM);
  undo();
  assert.deepEqual(navigation.dispatched, []);
  preloadedOverHome("library-5");
  assert.equal(navigation.dispatched.length, 1);
});
