import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, createElement, useSyncExternalStore, type ComponentType } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

// The tabs layout follows the route to know the tab showing. A screen pushed
// over the tabs (Settings, an album from the Library) and popped again, or a
// push inside a section tab, leaves the tabs as they were: the navigator and
// what it holds aren't drawn again for it (#1439). A switch between kept tabs
// doesn't draw the layout either: only the tab shown renders for it (#1486).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = {
  pathname: "/",
  selecting: false,
  reduced: false,
  listeners: new Set<() => void>(),
  bar: ["index", "library", "albums", "search"] as readonly string[],
  /** Where the layout itself sent the owner. */
  sentTo: [] as string[],
  tabsRenders: 0,
  chromeRenders: 0,
  layoutRenders: 0,
  /** The tabs the layout told the tab switches it showed (`useTabSwitches().shown`). */
  shown: [] as (string | null)[],
  /** How often the layout ended the flights on their way home. */
  endedHome: 0,
  /** The paths the router read a route from (`getStateFromPath`). */
  routerReads: [] as string[],
  /**
   * The router's linking, which reads a path's route as expo-router's does: anew each time.
   * Made here, so the tabs read it whether or not the layout provides its own.
   */
  linking: {
    config: { screens: {} },
    getStateFromPath: (path: string) => {
      harness.routerReads.push(path);
      return { routes: [{ name: path, state: { routes: [{ name: "index" }] } }] };
    },
  },
  LinkingContext: createContext<{ options: unknown }>({ options: undefined }),
};
// The one linking object expo-router keeps, as its router config and its linking context hold it.
harness.LinkingContext = createContext<{ options: unknown }>({ options: harness.linking });
Object.assign(globalThis, { __tabsLayoutTest: harness });

const go = (pathname: string): void => {
  harness.pathname = pathname;
  for (const listener of harness.listeners) listener();
};

const react = JSON.stringify(import.meta.resolve("react"));
const t = "globalThis.__tabsLayoutTest";
const nothing = (...names: string[]) =>
  stubModule(names.map((name) => `export const ${name} = () => null;`).join("\n"));

const [{ default: TabsLayout }, { useRememberedPathReads }] = await loadWithStubs<
  [typeof import("../app/(tabs)/_layout.tsx"), typeof import("./pathReads.ts")]
>([import.meta.resolve("../app/(tabs)/_layout.tsx"), import.meta.resolve("./pathReads.ts")], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const useReducedMotion = () => ${t}.reduced;
    export const interpolate = (at, [from, to], [start, end]) =>
      start + (end - start) * Math.min(1, Math.max(0, (at - from) / (to - from)));
  `),
  "expo-router": stubModule(
    `import { useSyncExternalStore } from ${react};
       const subscribe = (listener) => {
         ${t}.listeners.add(listener);
         return () => ${t}.listeners.delete(listener);
       };
       export const useIsFocused = () => true; export const usePathname = () => useSyncExternalStore(subscribe, () => ${t}.pathname);`,
  ),
  "@/nowPlaying/sheet": stubModule("export const openNowPlaying = () => {};"),
  "expo-router/build/react-navigation/core/NavigationProvider": stubModule(
    "export const NavigationProvider = ({ children }) => children;",
  ),
  "expo-router/build/global-state/navigationRef": stubModule("export const navigationRef = {};"),
  "expo-router/react-navigation": stubModule(`export const LinkingContext = ${t}.LinkingContext;`),
  "expo-router/build/global-state/routerConfigContext": stubModule(
    `import { createContext } from ${react};
       export const RouterConfigContext = createContext({ linking: ${t}.linking });`,
  ),
  // As expo-router's headless tabs do, the navigator follows the route and, on every
  // navigation, reads each tab's route from its path with the route's segments.
  "expo-router/ui": stubModule(
    `import { createElement, Fragment, use, useSyncExternalStore } from ${react};
       const subscribe = (listener) => {
         ${t}.listeners.add(listener);
         return () => ${t}.listeners.delete(listener);
       };
       const TabRoutes = () => {
         const pathname = useSyncExternalStore(subscribe, () => ${t}.pathname);
         const { options } = use(${t}.LinkingContext);
         const segments = pathname.split("/").filter(Boolean);
         for (const path of ["/", "/library", "/albums", "/search"])
           options.getStateFromPath(path, options.config, segments);
         return null;
       };
       export const Tabs = ({ children }) => {
         ${t}.tabsRenders++;
         return createElement(Fragment, null, createElement(TabRoutes), children);
       };
       export const TabSlot = () => null, TabList = () => null, TabTrigger = () => null;`,
  ),
  "@/lib/renderCost": stubModule(
    `export const useRenderCost = () => {};
       export const PerfProfiler = ({ children }) => children;`,
  ),
  "@/lib/timingRouter": stubModule(
    `export const router = { navigate: (href) => ${t}.sentTo.push(href) };`,
  ),
  "@/home/homeTitleHint": stubModule(`export const followTabForHomeTitleHint = () => {};`),
  "@/motion/flight": stubModule(`export const endFlightsHome = () => { ${t}.endedHome++; };`),
  "@/chrome/chrome": stubModule(
    `export const BACKDROP = { tabs: "tabs" };
       export const ChromeProvider = ({ children }) => children;`,
  ),
  "@/chrome/TabBar": stubModule(
    `export const TabBar = () => { ${t}.chromeRenders++; return null; };`,
  ),
  "@/chrome/tabEntry": stubModule(
    `const enter = () => {};
       export const useTabEntry = () => enter;`,
  ),
  // As the app keeps them: every tab visited, the same list while it holds the same tabs.
  "@/chrome/tabScreens": stubModule(
    `import { useState } from ${react};
       export const nativeTabs = null; export const TAB_SCREENS = { detach: false, retain: 3 };
       export const renderTabScreens = () => () => null;
       const none = [];
       export const useAttachedTabs = () => none;
       export const useAttachedOnUi = () => {};
       export const useKeptTabs = (tab) => {
         const [kept, setKept] = useState([]);
         const same = tab === null || kept.includes(tab);
         if (!same) setKept([tab, ...kept]);
         return same ? kept : [tab, ...kept];
       };`,
  ),
  "@/chrome/tabSwitches": stubModule(
    `const switches = { tap: () => {}, shown: (tab) => ${t}.shown.push(tab) };
       export const useTabSwitches = () => switches;`,
  ),
  "@/perf/perf": stubModule(
    `export const useRenderCount = (name) => { if (name === "TabsLayout") ${t}.layoutRenders++; };`,
  ),
  "@/playback/MiniPlayer": stubModule(`export const MiniPlayer = "player";`),
  "@/selection/selection": stubModule(`import {useSyncExternalStore} from ${react};
    export const useIsSelecting = () => useSyncExternalStore(listener => {
      ${t}.listeners.add(listener);
      return () => ${t}.listeners.delete(listener);
    }, () => ${t}.selecting);
    export const forgetLastSelection = () => {};`),
  "@/selection/SelectionChrome": stubModule(`export const SelectionChrome = "toolbar";`),
  "@/settings/tabBar": stubModule(
    `import { useSyncExternalStore } from ${react};
       const subscribe = (listener) => {
         ${t}.listeners.add(listener);
         return () => ${t}.listeners.delete(listener);
       };
       export const useTabBar = () => useSyncExternalStore(subscribe, () => ${t}.bar);`,
  ),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#000000";`),
  "@/updates/UpdatePill": nothing("UpdatePill"),
});

const subscribe = (listener: () => void) => {
  harness.listeners.add(listener);
  return () => harness.listeners.delete(listener);
};

/**
 * The layout as expo-router renders it: its route renders on every navigation and hands the
 * layout a new element each time (`useScreens`' BaseRoute), with the route's segment. The root
 * layout above it remembers the router's path reads (#1606).
 */
const Layout = TabsLayout as ComponentType<{ segment: string }>;
function Route() {
  useRememberedPathReads();
  useSyncExternalStore(subscribe, () => harness.pathname);
  return createElement(Layout, { segment: "(tabs)" });
}

const drawn = async () => {
  go("/");
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Route));
  });
  return { root: renderer!.root, close: () => act(() => renderer!.unmount()) };
};

test("a screen pushed over the tabs and popped again doesn't draw the tabs again", async () => {
  const layout = await drawn();
  try {
    const before = harness.tabsRenders;
    await act(() => go("/settings"));
    await act(() => go("/"));
    await act(() => go("/library/album/3"));
    await act(() => go("/"));
    assert.equal(harness.tabsRenders, before);
  } finally {
    await layout.close();
  }
});

test("a push inside a section tab doesn't draw the tabs again; a tab switch does", async () => {
  const layout = await drawn();
  try {
    await act(() => go("/albums"));
    const before = harness.tabsRenders;
    await act(() => go("/albums/album/3"));
    await act(() => go("/albums"));
    assert.equal(harness.tabsRenders, before);
    await act(() => go("/library"));
    assert.ok(harness.tabsRenders > before, "a new tab showing draws the tabs");
  } finally {
    await layout.close();
  }
});

test("opening a playlist from Playlists doesn't draw the tabs again (#2399)", async () => {
  const layout = await drawn();
  try {
    await act(() => go("/playlists"));
    const before = harness.tabsRenders;
    await act(() => go("/playlists/playlist/8"));
    assert.equal(harness.tabsRenders, before);
    await act(() => go("/playlists"));
    assert.equal(harness.tabsRenders, before);
  } finally {
    await layout.close();
  }
});

test("a switch back to a kept tab doesn't draw the tabs' chrome again (#1438)", async () => {
  // expo-router's navigator follows the route itself; the mini player and tab bar around it
  // stay as they were.
  const layout = await drawn();
  try {
    await act(() => go("/library"));
    const before = harness.chromeRenders;
    await act(() => go("/"));
    await act(() => go("/library"));
    assert.equal(harness.chromeRenders, before);
  } finally {
    await layout.close();
  }
});

test("a switch between kept tabs doesn't draw the layout, and the switch still hears it (#1486)", async () => {
  const layout = await drawn();
  try {
    await act(() => go("/library"));
    await act(() => go("/albums"));
    const before = harness.layoutRenders;
    harness.shown.length = 0;
    await act(() => go("/"));
    await act(() => go("/library"));
    await act(() => go("/albums/album/3"));
    await act(() => go("/settings"));
    await act(() => go("/albums"));
    assert.equal(harness.layoutRenders, before);
    assert.deepEqual(harness.shown, ["index", "library", "albums", null, "albums"]);
  } finally {
    await layout.close();
  }
});

test("only another tab showing takes the copies flying home (#3358)", async () => {
  const layout = await drawn();
  try {
    await act(() => go("/playlists"));
    harness.endedHome = 0;
    for (const path of ["/playlists/playlist/8", "/playlists", "/settings", "/playlists"])
      await act(() => go(path));
    assert.equal(harness.endedHome, 0, "the list a page closes onto is where they fly");
    await act(() => go("/"));
    assert.equal(harness.endedHome, 1);
  } finally {
    await layout.close();
  }
});

test("a tab kept for the first time draws the layout to keep it", async () => {
  const layout = await drawn();
  try {
    const before = harness.layoutRenders;
    await act(() => go("/library"));
    assert.ok(harness.layoutRenders > before, "the layout keeps Library");
    const kept = harness.layoutRenders;
    await act(() => go("/"));
    assert.equal(harness.layoutRenders, kept);
  } finally {
    await layout.close();
  }
});

test("switching through kept tabs again reads no tab's route from the router (#1486)", async () => {
  // expo-router's tabs read every tab's route from its path on each navigation, and the
  // router builds its route config anew for each read. The root's remembered reads serve them.
  const layout = await drawn();
  try {
    await act(() => go("/library"));
    await act(() => go("/albums"));
    await act(() => go("/"));
    const before = harness.routerReads.length;
    await act(() => go("/library"));
    await act(() => go("/albums"));
    await act(() => go("/"));
    assert.ok(harness.tabsRenders > 0);
    assert.deepEqual(harness.routerReads.slice(before), []);
  } finally {
    await layout.close();
  }
});

const setBar = (bar: readonly string[]) =>
  act(() => {
    harness.bar = bar;
    for (const listener of harness.listeners) listener();
  });

test("the tab showing goes to Home when it leaves the bar; one opened off the bar stays (#2670)", async () => {
  const layout = await drawn();
  const all = harness.bar;
  try {
    harness.sentTo.length = 0;
    await act(() => go("/search"));
    await setBar(["index", "library", "albums"]);
    assert.deepEqual(harness.sentTo, ["/"]);
    await act(() => go("/"));
    await act(() => go("/search"));
    assert.deepEqual(harness.sentTo, ["/"]);
  } finally {
    await setBar(all);
    await layout.close();
  }
});

test("a tab taken off the bar under another page goes to Home on Back; Search opened then stays", async () => {
  const layout = await drawn();
  const all = harness.bar;
  try {
    harness.sentTo.length = 0;
    await act(() => go("/albums"));
    await act(() => go("/settings/layout"));
    await setBar(["index", "library"]);
    assert.deepEqual(harness.sentTo, []);
    // The Search shortcut of Wave's icon, from that page.
    await act(() => go("/search"));
    assert.deepEqual(harness.sentTo, []);

    await setBar(all);
    await act(() => go("/albums"));
    await act(() => go("/settings/layout"));
    await setBar(["index", "library"]);
    await act(() => go("/albums"));
    assert.deepEqual(harness.sentTo, ["/"]);
  } finally {
    await setBar(all);
    await layout.close();
  }
});

test("tabs and player exchange places with one active selection toolbar even on a quick reversal", async () => {
  for (const reduced of [false, true]) {
    harness.reduced = reduced;
    const layout = await drawn();
    let moving = false;
    try {
      for (const selecting of [false, true, false, true]) {
        await act(() => {
          harness.selecting = selecting;
          go("/");
        });
        const layers = (pointerEvents: string) =>
          layout.root.findAll(
            (node) => typeof node.type === "string" && node.props.pointerEvents === pointerEvents,
          );
        const holds = (layer: ReactTestInstance, type: string) =>
          layer.findAllByType(type as never).length;
        assert.equal(layers("box-none").length, 1, "one set of controls answers");
        const layer = layers("box-none")[0]!;
        assert.equal(holds(layer, "toolbar"), Number(selecting));
        assert.equal(holds(layer, "player"), Number(!selecting));
        // The other set is on its way out, and Remove animations leaves none.
        const moved: boolean = moving || selecting;
        moving = moved && !reduced;
        assert.equal(layers("none").length, moving ? 1 : 0);
        for (const leaving of layers("none"))
          assert.equal(leaving.props.importantForAccessibility, "no-hide-descendants");
      }
    } finally {
      await layout.close();
      harness.selecting = false;
      harness.reduced = false;
    }
  }
});
