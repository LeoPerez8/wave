import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The Look preview bar floats over the bottom of every screen (#1839). While it shows, lists pad
// for it as they do for the mini player, and what floats at the root (menus) clears it too, so
// nothing sits under it.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ chrome, useChromeInset, useFloatingChromeHeight }, { previewBarUp }] = await loadWithStubs<
  [typeof import("./chrome.tsx"), typeof import("./previewBarRoom.ts")]
>([import.meta.resolve("./chrome.tsx"), import.meta.resolve("./previewBarRoom.ts")], {
  ...nativeStubs(),
  "expo-router": stubModule(`export const usePathname = () => "/";`),
  "react-native-safe-area-context": stubModule(
    `export const useSafeAreaInsets = () => ({ top: 0, bottom: 24, left: 0, right: 0 });`,
  ),
  "@/nowPlaying/sheet": stubModule(`export const useNowPlayingShown = () => false;`),
  "@/playback/Player": stubModule(
    `export const playbackState = { subscribe: () => () => {}, get: () => ({ item: globalThis.waveItem ?? null }) };`,
  ),
  "@/selection/selection": stubModule(
    `export const useIsSelecting = () => globalThis.waveSelecting;`,
  ),
});

/** What the hooks give on Home with nothing playing. */
const Probe = () =>
  createElement("probe", {
    inset: useChromeInset(),
    floating: useFloatingChromeHeight(),
    underBar: useFloatingChromeHeight({ previewBar: false }),
  });

const read = (): { inset: number; floating: number; underBar: number } => {
  let shown: ReturnType<typeof create> | undefined;
  act(() => {
    shown = create(createElement(Probe));
  });
  const seen = shown!.root.findByType("probe" as never).props as {
    inset: number;
    floating: number;
    underBar: number;
  };
  act(() => shown?.unmount());
  return seen;
};

test("while the preview bar shows, lists and root menus make room for it", () => {
  const without = read();
  previewBarUp.set(true);
  try {
    const withBar = read();
    const room = chrome.previewBar + chrome.gap;
    assert.equal(withBar.inset, without.inset + room);
    assert.equal(withBar.floating, without.floating + room);
    assert.equal(withBar.underBar, without.floating, "the bar itself sits on the chrome under it");
  } finally {
    previewBarUp.set(false);
  }
});

test("lists and root menus clear a mini player that grows with its text (#2637)", () => {
  const phone = globalThis as { waveItem?: object; waveFontScale?: number };
  const without = read();
  try {
    phone.waveItem = {};
    for (const [scale, height] of [
      [1, 56],
      [1.3, 70],
      [2, 100],
    ] as const) {
      phone.waveFontScale = scale;
      const playing = read();
      assert.equal(playing.inset, without.inset + height + chrome.gap);
      assert.equal(playing.floating, without.floating + height + chrome.gap);
    }
  } finally {
    delete phone.waveItem;
    delete phone.waveFontScale;
  }
});

test("the last song stays in place when selection replaces the taller player", () => {
  const phone = globalThis as {
    waveItem?: object;
    waveFontScale?: number;
    waveSelecting?: boolean;
  };
  try {
    phone.waveItem = {};
    phone.waveFontScale = 2;
    const before = read();
    phone.waveSelecting = true;
    const selected = read();
    assert.equal(selected.inset, before.inset);
    assert.equal(selected.floating, chrome.gap + chrome.selectionBar);
    phone.waveSelecting = false;
    assert.equal(read().inset, before.inset);
  } finally {
    delete phone.waveItem;
    delete phone.waveFontScale;
    delete phone.waveSelecting;
  }
});
