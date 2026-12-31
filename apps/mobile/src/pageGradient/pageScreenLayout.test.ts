import assert from "node:assert/strict";
import { test } from "node:test";
import { RootNavigationStateContext } from "expo-router/build/react-navigation/core/RootNavigationStateContext";
import { useRouteCache } from "expo-router/build/react-navigation/core/useRouteCache";
import { createElement, use, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ pageScreenLayout }] = await loadWithStubs<[typeof import("./PageGradient.tsx")]>(
  [import.meta.resolve("./PageGradient.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(
      "export const StyleSheet = {create: s => s}, useColorScheme = null, useWindowDimensions = null;",
    ),
    "@/catalog/SwipeableRow": stubModule(
      `import { createContext } from ${JSON.stringify(import.meta.resolve("react"))}; export const ClearRowsContext = createContext(false);`,
    ),
    "@/library/LibraryStore": stubModule("export const LibraryStore = null;"),
    "@/library/runtime": stubModule("export const appRuntime = null;"),
    "@/motion/MotionPresence": stubModule("export const MotionPresence = null;"),
    "@/lib/renderCost": stubModule("export const screenCostLayout = ({ children }) => children;"),
    "@/motion/PageArrival": stubModule("export const PageArrival = ({ children }) => children;"),
    "@/nowPlaying/Background": stubModule(
      "export const Background = null, useBackgroundColors = null;",
    ),
    "@/nowPlaying/hooks": stubModule("export const useThemedGround = null;"),
    "@/playback/hooks": stubModule("export const useCurrentTrackId = null;"),
    "@/playback/queueTracks": stubModule("export const queueTracks = null;"),
    "@/settings/pageGradient": stubModule('export const usePageGradient = () => "on";'),
    "@/settings/theme": stubModule("export const useThemeChoice = null;"),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = null;"),
  },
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
  function Stack({ state, opened }: { state: { tab: string }; opened: boolean }) {
    const routes = useRouteCache([
      { key: "tabs", name: "(tabs)", state },
      { key: "settings", name: "settings/index", isPreloaded: !opened },
    ] as never);
    return createElement(
      RootNavigationStateContext,
      { value: { ...state } as never },
      ...routes.map((route, i) => {
        const descriptor = {
          route,
          navigation: i === 0 ? tabs : opened ? active : preload,
          options: { headerShown: false, animation: undefined },
          children: createElement(Scene, { name: route.name }),
        };
        return pageScreenLayout(descriptor);
      }),
    );
  }
  let renderer: ReactTestRenderer | undefined;
  const draw = (state: { tab: string }, opened = false) => {
    commits.length = 0;
    act(() => {
      const element = createElement(Stack, { state, opened });
      if (renderer) renderer.update(element);
      else renderer = create(element);
    });
    return commits.slice();
  };
  try {
    const home = { tab: "Home" };
    const library = { tab: "Library" };
    assert.deepEqual(draw(home), ["(tabs)/Home", "settings/index/Home"]);
    assert.deepEqual(draw(home), []);
    assert.deepEqual(draw(library), ["(tabs)/Library"]);
    assert.deepEqual(draw(library, true), ["settings/index/Library"]);
  } finally {
    act(() => renderer?.unmount());
  }
});
