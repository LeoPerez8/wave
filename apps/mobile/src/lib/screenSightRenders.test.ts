import assert from "node:assert/strict";
import { test } from "node:test";
import { NavigationRouteContext } from "expo-router/build/react-navigation/core/NavigationProvider";
import { createElement, memo, useState, type ReactNode } from "react";
import { act, create } from "react-test-renderer";

import { createLeavingScreen } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Every screen follows its sight (`useScreenSight`): its shared queries and sighted stores do. The
// root stack's routes carry their nested state, so a push or a tab switch anywhere hands the
// outermost screen a new route object. React renders every reader of a context below a provider
// whose value changed, even through nested providers of that context, so a screen that read its
// route from the navigator rendered on every navigation: Library behind a pushed Albums, the
// Playlists tab kept hidden (#1658). The screen's key comes from `ScreenKey`, whose values are
// keys that don't change.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = {
  leaving: createLeavingScreen({
    frontScreen: () => "library-key",
    later: () => () => {},
    soon: (run) => run(),
  }),
};
Object.assign(globalThis, { __screenSightRendersTest: harness });

const [{ useScreenSight }, { ScreenKey }] = await loadWithStubs<
  [typeof import("./screenSight.ts"), typeof import("./screenKey.ts")]
>([import.meta.resolve("./screenSight.ts"), import.meta.resolve("./screenKey.ts")], {
  ...nativeStubs(),
  "expo-router": stubModule(
    `const navigation = { isFocused: () => true, addListener: () => () => {} };
     export const useNavigation = () => navigation;`,
  ),
  "@/nowPlaying/sheet": stubModule(
    `export const isNowPlayingShown = () => false;
     export const onNowPlayingShownChange = () => () => {};`,
  ),
  "./leavingScreen": stubModule(
    `export const leavingScreen = globalThis.__screenSightRendersTest.leaving;`,
  ),
});

type Route = { readonly key: string; readonly name: string; readonly state?: unknown };

let screenRenders = 0;
/** The sight each render of the screen got. */
const seen: ReturnType<typeof useScreenSight>[] = [];

/** A screen that follows its sight, as Library's root does through its queries. */
function Screen() {
  screenRenders++;
  seen.push(useScreenSight());
  return createElement("screen");
}

/** The tab's own route provider and key, which a navigation elsewhere leaves alone. */
const Tab = memo(function Tab() {
  return createElement(
    NavigationRouteContext,
    { value: TAB_ROUTE },
    createElement(ScreenKey, { value: TAB_ROUTE.key }, createElement(Screen)),
  );
});
const TAB_ROUTE: Route = { key: "library-key", name: "library" };

const outerSetters: ((route: Route) => void)[] = [];
/** The root stack's screen around the tabs: its route object is new on every navigation. */
function Root({ children }: { children?: ReactNode }) {
  const [route, set] = useState<Route>({ key: "tabs-key", name: "(tabs)", state: 0 });
  if (!outerSetters.includes(set)) outerSetters.push(set);
  return createElement(
    NavigationRouteContext,
    { value: route },
    createElement(ScreenKey, { value: route.key }, children),
  );
}

test("a screen following its sight renders nothing when the route around it changes (#1658)", async () => {
  await act(async () => {
    create(createElement(Root, null, createElement(Tab)));
  });
  const before = screenRenders;
  for (let state = 1; state <= 3; state++)
    await act(async () => outerSetters[0]!({ key: "tabs-key", name: "(tabs)", state }));
  assert.equal(screenRenders - before, 0);
});

test("a screen is out of sight while a navigation leaves it, by its own key", () => {
  const sight = seen.at(-1);
  assert.ok(sight !== undefined);
  assert.equal(sight.visible(), true);
  harness.leaving.started(1, "push");
  assert.equal(sight.visible(), false);
  harness.leaving.ended(1);
  assert.equal(sight.visible(), true);
});
