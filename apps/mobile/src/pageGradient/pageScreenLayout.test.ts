import assert from "node:assert/strict";
import { test } from "node:test";
import { RootNavigationStateContext } from "expo-router/build/react-navigation/core/RootNavigationStateContext";
import { useRouteCache } from "expo-router/build/react-navigation/core/useRouteCache";
import { createElement, use, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const phone = { background: "#000000", effects: "full", layouts: [] as string[] };
Object.assign(globalThis, { __stackPhone: phone });
const [{ pageScreenLayout }, { useStackScreenOptions, TAB_SCREENS }] = await loadWithStubs<
  [typeof import("./PageGradient.tsx"), typeof import("../chrome/tabScreens.tsx")]
>(
  [import.meta.resolve("./PageGradient.tsx"), import.meta.resolve("../chrome/tabScreens.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(
      "export const Platform = { OS: 'android' }, View = null, StyleSheet = {create: s => s}, useColorScheme = null, useWindowDimensions = null;",
    ),
    "@/catalog/SwipeableRow": stubModule(
      `import { createContext } from ${JSON.stringify(import.meta.resolve("react"))}; export const ClearRowsContext = createContext(false);`,
    ),
    "@/library/LibraryStore": stubModule("export const LibraryStore = null;"),
    "@/library/runtime": stubModule("export const appRuntime = null;"),
    "@/motion/MotionPresence": stubModule("export const MotionPresence = null;"),
    "@/lib/renderCost": stubModule(
      "export const RenderCost = null, screenCostLayout = ({ route, children }) => { globalThis.__stackPhone.layouts.push(route.name); return children; };",
    ),
    "@/motion/PageArrival": stubModule("export const PageArrival = ({ children }) => children;"),
    "@/nowPlaying/Background": stubModule(
      "export const Background = null, useBackgroundColors = null;",
    ),
    "@/nowPlaying/hooks": stubModule("export const useThemedGround = null;"),
    "@/playback/hooks": stubModule("export const useCurrentTrackId = null;"),
    "@/playback/queueTracks": stubModule("export const queueTracks = null;"),
    "@/settings/pageGradient": stubModule('export const usePageGradient = () => "on";'),
    "@/settings/theme": stubModule("export const useThemeChoice = null;"),
    "@/theme/useThemeColor": stubModule(
      "export const useThemeColor = () => globalThis.__stackPhone.background;",
    ),
    "@/glass/phoneEffects": stubModule(
      "export const measuredVerdict = () => null, usePhoneEffects = () => globalThis.__stackPhone.effects;",
    ),
    "react-native-screens": stubModule("export const Screen = null;"),
    "expo-router": stubModule("export const useLocalSearchParams = null;"),
    "./flight": stubModule(
      "export const dropWaiting = null, endFlight = null, flights = null, startFlight = null;",
    ),
    "./uiTabSwitch": stubModule("export const attachedOnUi = null;"),
    "@/lib/timingRouter": stubModule("export const router = null;"),
    "@/lib/timing": stubModule("export const timingCommitting = null;"),
    "@/perf/perf": stubModule(
      "export const PERF_ENABLED = false, perfMark = null, registerPerfMeta = () => {};",
    ),
  },
  { compiled: true },
);

test("sibling pushes and pops leave tabs and prebuilt Settings alone until their own state changes", () => {
  const commits: string[] = [];
  function Scene({ name }: { name: string }) {
    // Nested navigators read this context even under a memoized screen.
    const root = use(RootNavigationStateContext) as unknown as { tab: string };
    useLayoutEffect(() => {
      commits.push(name + "/" + root.tab);
    });
    return null;
  }
  const tabs = {};
  const preload = {};
  const active = {};
  const playlist = {};
  type StackProps = { state: { tab: string }; opened: boolean; params?: object | undefined };
  function Stack({ state, opened, params }: StackProps) {
    const screenOptions = useStackScreenOptions();
    const routes = useRouteCache([
      { key: "tabs", name: "(tabs)", state },
      { key: "settings", name: "settings/index", isPreloaded: !opened },
      ...(params ? [{ key: "playlist", name: "playlist/[id]", params }] : []),
    ] as never);
    return createElement(
      RootNavigationStateContext,
      { value: { ...state } as never },
      ...routes.map((route, i) => {
        // Expo useDescriptors merges screen options into a fresh object for each route.
        const options = { ...screenOptions({ route }) };
        const flying = route.name === "playlist/[id]" && params && "flight" in params;
        assert.equal(
          options.contentStyle.backgroundColor,
          flying ? "transparent" : phone.background,
        );
        assert.equal(
          options.animation,
          flying ? "fade" : phone.effects === "simple" ? "none" : undefined,
        );
        assert.equal(options.freezeOnBlur, TAB_SCREENS.freezeStacks);
        assert.equal(options.headerShown, false);
        const descriptor = {
          route,
          navigation: i === 0 ? tabs : i === 2 ? playlist : opened ? active : preload,
          options,
          children: createElement(Scene, { name: route.name }),
        };
        return pageScreenLayout(descriptor);
      }),
    );
  }
  let renderer: ReactTestRenderer | undefined;
  const draw = (state: { tab: string }, opened = false, params?: object) => {
    phone.layouts.length = 0;
    commits.length = 0;
    act(() => {
      const element = createElement(Stack, { state, opened, params });
      if (renderer) renderer.update(element);
      else renderer = create(element);
    });
    assert.deepEqual(
      phone.layouts,
      commits.map((commit) => commit.slice(0, commit.lastIndexOf("/"))),
    );
    return commits.slice();
  };
  try {
    const home = { tab: "Home" };
    const library = { tab: "Library" };
    assert.deepEqual(draw(home), ["(tabs)/Home", "settings/index/Home"]);
    const siblings = Array.from({ length: 4 }, () => draw(home));
    assert.deepEqual(siblings, [[], [], [], []]);
    assert.deepEqual(draw(library), ["(tabs)/Library"]);
    assert.deepEqual(draw(library, true), ["settings/index/Library"]);
    phone.background = "#ffffff";
    assert.deepEqual(draw(library, true), ["(tabs)/Library", "settings/index/Library"]);
    phone.effects = "simple";
    assert.deepEqual(draw(library, true), ["(tabs)/Library", "settings/index/Library"]);
    const flight = { id: "2", flight: "page:1" };
    assert.deepEqual(draw(library, true, { id: "1" }), ["playlist/[id]/Library"]);
    assert.deepEqual(draw(library, true, { id: "2" }), ["playlist/[id]/Library"]);
    assert.deepEqual(draw(library, true, flight), ["playlist/[id]/Library"]);
    assert.deepEqual(draw(library, true, flight), []);
    phone.effects = "full";
    assert.deepEqual(draw(library, true, flight), ["(tabs)/Library", "settings/index/Library"]);
  } finally {
    act(() => renderer?.unmount());
  }
});
