import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { followShownTab } from "./searchShown.ts";

// On Search the filter pills sit over the field on the tab bar's row (#1936), and what floats
// over the bar makes room for them. A Library screen pushed over the tabs from Search has no bar
// and no strip under it, though Search still counts as showing behind it.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const BAR_KEY = "__waveSearchOnBarTabs";
const scope = globalThis as unknown as Record<string, unknown>;
scope[BAR_KEY] = ["index", "library", "search"];

const [{ ChromeProvider }, { useSearchOnBar }] = await loadWithStubs<
  [typeof import("./chrome.tsx"), typeof import("./searchMiniPlayer.ts")]
>([import.meta.resolve("./chrome.tsx"), import.meta.resolve("./searchMiniPlayer.ts")], {
  ...nativeStubs(),
  "expo-router": stubModule(`export const usePathname = () => "/search";`),
  "react-native-safe-area-context": stubModule(
    `export const useSafeAreaInsets = () => ({ top: 0, bottom: 24, left: 0, right: 0 });`,
  ),
  "@/nowPlaying/sheet": stubModule(`export const useNowPlayingShown = () => false;`),
  "@/playback/Player": stubModule(
    `export const playbackState = { subscribe: () => () => {}, get: () => ({ item: null }) };`,
  ),
  "@/selection/selection": stubModule(`export const useIsSelecting = () => false;`),
  "@/settings/tabBar": stubModule(`export const useTabBar = () => globalThis.${BAR_KEY};`),
});

const Probe = () => createElement("probe", { onBar: useSearchOnBar() });

/** Whether Search's strip is on the bar, read under the tab bar or not. */
const read = (tabBar: boolean): boolean => {
  let shown: ReturnType<typeof create> | undefined;
  act(() => {
    shown = create(createElement(ChromeProvider, { tabBar, children: createElement(Probe) }));
  });
  const { onBar } = shown!.root.findByType("probe" as never).props as { onBar: boolean };
  act(() => shown?.unmount());
  return onBar;
};

test("Search showing puts its strip on the tab bar", () => {
  followShownTab("search");
  assert.equal(read(true), true);
  followShownTab("index");
});

test("a screen pushed over the tabs from Search has no strip under it", () => {
  followShownTab("search");
  followShownTab(null);
  assert.equal(read(false), false);
  followShownTab("index");
});

test("Search off the bar draws no strip", () => {
  scope[BAR_KEY] = ["index", "library"];
  followShownTab("search");
  assert.equal(read(true), false);
  followShownTab("index");
  scope[BAR_KEY] = ["index", "library", "search"];
});

test("another tab has no strip", () => {
  followShownTab("library");
  assert.equal(read(true), false);
});
