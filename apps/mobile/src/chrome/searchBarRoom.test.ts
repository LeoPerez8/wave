import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { followSearchKeyboard } from "./searchKeyboard.ts";

// On Search the field sits on the tab bar's row with the filter pills over it (#1936). Search's
// lists scroll clear of the filters too, and cards placed against the floating chrome make the
// same room; the other tabs' lists stay as they were.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const PATH_KEY = "__waveSearchBarRoomPath";
const PLAYING_KEY = "__waveSearchBarRoomPlaying";
const SELECTING_KEY = "__waveSearchBarRoomSelecting";
const scope = globalThis as unknown as Record<string, unknown>;
scope[PATH_KEY] = "/";
scope[PLAYING_KEY] = null;
scope[SELECTING_KEY] = false;

const [{ chrome, ChromeProvider, SearchBarRoom, useChromeInset, useFloatingChromeHeight }] =
  await loadWithStubs<[typeof import("./chrome.tsx")]>([import.meta.resolve("./chrome.tsx")], {
    ...nativeStubs(),
    "expo-router": stubModule(`export const usePathname = () => globalThis.${PATH_KEY};`),
    "react-native-safe-area-context": stubModule(
      `export const useSafeAreaInsets = () => ({ top: 0, bottom: 24, left: 0, right: 0 });`,
    ),
    "@/nowPlaying/sheet": stubModule(`export const useNowPlayingShown = () => false;`),
    "@/playback/Player": stubModule(
      `export const playbackState = { subscribe: () => () => {}, get: () => ({ item: globalThis.${PLAYING_KEY} }) };`,
    ),
    "@/selection/selection": stubModule(
      `export const useIsSelecting = () => globalThis.${SELECTING_KEY};`,
    ),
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

const onSearch = (children: ReactNode) => createElement(SearchBarRoom, null, children);

test("with the keyboard up, Search's lists pad over it, and not for the mini player stepped aside", () => {
  const closedIdle = read("/search", onSearch).inset;
  scope[PLAYING_KEY] = { id: 1 };
  try {
    followSearchKeyboard("open", 324);
    // The keyboard's height counts the navigation bar, which the inset already does (24).
    assert.equal(read("/search", onSearch).inset, closedIdle + 300);
    followSearchKeyboard("closed", 0);
    assert.equal(read("/search", onSearch).inset, closedIdle + chrome.miniPlayer + chrome.gap);
  } finally {
    scope[PLAYING_KEY] = null;
    followSearchKeyboard("closed", 0);
  }
});

test("the keyboard on Search never pads another tab's lists", () => {
  const home = read("/").inset;
  followSearchKeyboard("open", 324);
  try {
    assert.equal(read("/").inset, home);
  } finally {
    followSearchKeyboard("closed", 0);
  }
});

/** Reads at [path] with a list selecting. */
const selecting = <T>(read: () => T): T => {
  scope[SELECTING_KEY] = true;
  try {
    return read();
  } finally {
    scope[SELECTING_KEY] = false;
  }
};

test("selecting on Search, lists and cards clear the field and pills kept over the selection bar", () => {
  const home = selecting(() => read("/"));
  const search = selecting(() => read("/search", onSearch));
  const over = chrome.gap + chrome.tabBar + chrome.searchFilters;
  assert.equal(search.inset, home.inset + over);
  assert.equal(search.floating, home.floating + over);
});

test("selecting on Search with the keyboard up, lists pad over the field riding it", () => {
  const closed = selecting(() => read("/search", onSearch)).inset;
  // The selection bar and its gap (72) are under the keyboard; the field rides 324 - 24 - 72 up.
  followSearchKeyboard("open", 324);
  try {
    assert.equal(selecting(() => read("/search", onSearch)).inset, closed + 228);
  } finally {
    followSearchKeyboard("closed", 0);
  }
});
