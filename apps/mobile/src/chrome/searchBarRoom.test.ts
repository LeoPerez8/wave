import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// On Search the field sits on the tab bar's row with the filter pills over it (#1936). Search's
// lists scroll clear of the filters too, and cards placed against the floating chrome make the
// same room; the other tabs' lists stay as they were.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const PATH_KEY = "__waveSearchBarRoomPath";
const scope = globalThis as unknown as Record<string, string>;
scope[PATH_KEY] = "/";

const [{ chrome, ChromeProvider, SearchBarRoom, useChromeInset, useFloatingChromeHeight }] =
  await loadWithStubs<[typeof import("./chrome.tsx")]>([import.meta.resolve("./chrome.tsx")], {
    ...nativeStubs(),
    "expo-router": stubModule(`export const usePathname = () => globalThis.${PATH_KEY};`),
    "react-native-safe-area-context": stubModule(
      `export const useSafeAreaInsets = () => ({ top: 0, bottom: 24, left: 0, right: 0 });`,
    ),
    "@/nowPlaying/sheet": stubModule(`export const useNowPlayingShown = () => false;`),
    "@/playback/Player": stubModule(
      `export const playbackState = { subscribe: () => () => {}, get: () => ({ item: null }) };`,
    ),
    "@/selection/selection": stubModule(`export const useIsSelecting = () => false;`),
  });

const Probe = () =>
  createElement("probe", { inset: useChromeInset(), floating: useFloatingChromeHeight() });

/** What the hooks give at [path], inside [wrap] under the tab bar. */
const read = (
  path: string,
  wrap: (children: ReactNode) => ReactNode = (children) => children,
): { inset: number; floating: number } => {
  scope[PATH_KEY] = path;
  let shown: ReturnType<typeof create> | undefined;
  act(() => {
    shown = create(
      createElement(ChromeProvider, { tabBar: true, children: wrap(createElement(Probe)) }),
    );
  });
  const seen = shown!.root.findByType("probe" as never).props as {
    inset: number;
    floating: number;
  };
  act(() => shown?.unmount());
  return seen;
};

test("Search's lists pad for the filter pills over the field; the other tabs' don't", () => {
  const home = read("/");
  const search = read("/search", (children) => createElement(SearchBarRoom, null, children));
  assert.equal(search.inset, home.inset + chrome.searchFilters);
});

test("cards placed against the floating chrome on Search clear the filter pills too", () => {
  assert.equal(read("/search").floating, read("/").floating + chrome.searchFilters);
});
