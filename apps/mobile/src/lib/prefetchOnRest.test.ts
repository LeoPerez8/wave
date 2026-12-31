import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The router dispatches the real navigation immediately, even while a
// resting-finger preload is still building; a stale route report is removed from history.

type Navigation = {
  calls: string[];
  dispatched: unknown[];
  root: unknown;
  preloaded: ((event: { routeKey: string; state: unknown }) => void)[];
};
const navigation: Navigation = { calls: [], dispatched: [], root: undefined, preloaded: [] };
Object.assign(globalThis, { __prefetchTest: navigation });

mock.timers.enable({ apis: ["setTimeout"] });

const [{ prefetchOnRest, navigateAdopting, restPrefetchReporting }, { router }] =
  await loadWithStubs<[typeof import("./prefetchOnRest.ts"), typeof import("./timingRouter.ts")]>(
    [import.meta.resolve("./prefetchOnRest.ts"), import.meta.resolve("./timingRouter.ts")],
    {
      "./timing": stubModule(`
    export const activeTiming = () => null, beginTiming = () => {}, hasTimingTouch = () => false,
      timingLinkNavigated = () => {};
  `),
      "expo-router": stubModule(`
    const navigation = globalThis.__prefetchTest;
    export const router = { back: () => navigation.calls.push("back"), prefetch: (href) => navigation.calls.push("prefetch " + href) };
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
      "@/motion/pageFlight": stubModule(`export const opensUnseen = () => false;`),
      "@/log/appLog": stubModule(`export const appLog = () => {};`),
      "@/perf/perf": stubModule(`export const PERF_ENABLED = true;`),
    },
  );

const ALBUM = "/library/album/5";
const reset = () => {
  navigation.calls = [];
  navigation.dispatched = [];
};
/** The root stack once [href]'s build committed as route [routeKey], preloaded over Home. */
const preloadedOverHome = (routeKey: string, href = ALBUM) => {
  const [, stack, screen, id] = href.split("/");
  navigation.root = {
    key: "root",
    type: "stack",
    index: 0,
    routes: [
      { key: "tabs", name: "(tabs)" },
      {
        key: routeKey,
        name: stack,
        state: {
          key: `${routeKey}-stack`,
          index: 0,
          routes: [{ key: `${routeKey}-screen`, name: `${screen}/[id]`, params: { id } }],
        },
      },
    ],
  };
  for (const listener of navigation.preloaded) listener({ routeKey, state: navigation.root });
};
const push = (href: string) => () => navigation.calls.push(`push ${href}`);

test("a ready resting-finger preload is adopted without delaying navigation", () => {
  reset();
  prefetchOnRest(ALBUM);
  preloadedOverHome("library-1");
  navigateAdopting(ALBUM, push(ALBUM));
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, `push ${ALBUM}`]);
});

test("a push dispatches immediately while the speculative build is still rendering", () => {
  reset();
  prefetchOnRest(ALBUM);
  navigateAdopting(ALBUM, push(ALBUM));
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, `push ${ALBUM}`]);
  preloadedOverHome("library-2");
  assert.deepEqual(navigation.calls, [
    `prefetch ${ALBUM}`,
    `push ${ALBUM}`,
    "dispatch REMOVE_ROUTES",
  ]);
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

const OTHER_ALBUM = "/library/album/6";
/** Lets a build's report wait run out ([REPORT_TIMEOUT_MS]). */
const waitOut = () => mock.timers.tick(400);

test("a report for another screen's build cannot hold up navigation (#1603 review)", () => {
  reset();
  prefetchOnRest(ALBUM);
  preloadedOverHome("library-6", "/library/playlist/3");
  navigateAdopting(ALBUM, push(ALBUM));
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, `push ${ALBUM}`]);
  preloadedOverHome("library-7");
  assert.deepEqual(navigation.calls, [
    `prefetch ${ALBUM}`,
    `push ${ALBUM}`,
    "dispatch REMOVE_ROUTES",
  ]);
});

test("a rest while another build hasn't reported builds nothing, and that build drops as it reports", () => {
  reset();
  prefetchOnRest(ALBUM);
  prefetchOnRest(OTHER_ALBUM);
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`]);
  navigateAdopting(OTHER_ALBUM, push(OTHER_ALBUM));
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, `push ${OTHER_ALBUM}`]);
  preloadedOverHome("library-8");
  assert.deepEqual(navigation.dispatched, [
    { type: "REMOVE_ROUTES", payload: { routeNames: ["library"] }, target: "root" },
  ]);
  assert.equal(restPrefetchReporting(), false);
});

test("a build that never reports stops holding the others back", () => {
  reset();
  prefetchOnRest(ALBUM);
  assert.equal(restPrefetchReporting(), true);
  waitOut();
  assert.equal(restPrefetchReporting(), false);
  prefetchOnRest(OTHER_ALBUM);
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, `prefetch ${OTHER_ALBUM}`]);
  preloadedOverHome("library-9", OTHER_ALBUM);
  navigateAdopting(OTHER_ALBUM, push(OTHER_ALBUM));
  assert.deepEqual(navigation.calls.at(-1), `push ${OTHER_ALBUM}`);
});

test("a late report after immediate navigation is dropped from the preloading stack", () => {
  reset();
  prefetchOnRest(ALBUM);
  navigateAdopting(ALBUM, push(ALBUM));
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, `push ${ALBUM}`]);
  assert.equal(restPrefetchReporting(), false);
  preloadedOverHome("library-10");
  assert.deepEqual(navigation.dispatched, [
    { type: "REMOVE_ROUTES", payload: { routeNames: ["library"] }, target: "root" },
  ]);
});

test("Back abandons a pending rest without waiting and removes only its late preload", () => {
  reset();
  prefetchOnRest(ALBUM);
  router.back();
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, "back"]);
  preloadedOverHome("library-back");
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, "back", "dispatch REMOVE_ROUTES"]);
});

test("Back drops a ready speculative route once even when the touch later cancels", () => {
  reset();
  const undo = prefetchOnRest(ALBUM);
  preloadedOverHome("library-ready-back");
  router.back();
  undo();
  assert.deepEqual(navigation.calls, [`prefetch ${ALBUM}`, "dispatch REMOVE_ROUTES", "back"]);
});
