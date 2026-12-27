import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { HomeArrangement } from "@wave/core";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ HomeArrangementPreview }, { recordHomeHeight }] = await loadWithStubs<
  [typeof import("./HomeArrangementPreview.tsx"), typeof import("./homeHeights.ts")]
>([import.meta.resolve("./HomeArrangementPreview.tsx"), import.meta.resolve("./homeHeights.ts")], {
  ...nativeStubs(),
  "@/components/TextButton": stubModule('export const TextButton = "button";'),
  "@/components/Text": stubModule('export const Text = "text";'),
  "@/chrome/chrome": stubModule(
    "export const chrome = { gap: 8, tabBar: 64 }, useMiniPlayerHeight = () => 64;",
  ),
  "react-native-safe-area-context": stubModule(
    "export const useSafeAreaInsets = () => ({ top: 24, bottom: 16 });",
  ),
  "@/settings/ytMusic": stubModule("export const useYtMusicEnabled = () => true;"),
  "@/library/hooks": stubModule(
    "export const useHomeContent = () => ({favorites: [], recentlyPlayed:[1]});",
  ),
});
const original: HomeArrangement = { sections: ["favorites", "recently-played"], discoverRows: [] };
const preset: HomeArrangement = { sections: ["dj", "magic-queue"], discoverRows: ["magic-queue"] };
test("preview leaves the draft alone, Apply replaces it and Undo restores even hidden rows", async () => {
  const changes: HomeArrangement[] = [];
  let tree!: ReactTestRenderer;
  const screen = (arrangement: HomeArrangement) =>
    createElement(HomeArrangementPreview, {
      arrangement,
      preset,
      title: (id) => id,
      replace: (next) => {
        changes.push(next);
      },
    });
  const press = (label: string) =>
    act(() => {
      tree.root.findByProps({ label }).props.onPress();
    });
  await act(() => {
    tree = create(screen(original));
  });
  await press("Preview shorter Home");
  assert.deepEqual(changes, []);
  await press("Apply");
  assert.deepEqual(changes, [preset]);
  await act(() => {
    tree.update(screen(preset));
  });
  await press("Undo");
  assert.deepEqual(changes, [preset, original]);
  await act(() => tree.unmount());
});
test("empty sections cost nothing and dragging changes which section crosses the player", async () => {
  let tree!: ReactTestRenderer;
  const screen = (sections: HomeArrangement["sections"]) =>
    createElement(HomeArrangementPreview, {
      arrangement: { ...original, sections },
      preset,
      title: (id) => id,
      replace: () => {},
    });
  recordHomeHeight("magic-queue", 450);
  recordHomeHeight("dj", 180);
  await act(() => {
    tree = create(screen(["favorites", "dj", "magic-queue"]));
  });
  const summary = () =>
    tree.root.findByProps({ accessibilityLiveRegion: "polite" }).props.accessibilityLabel;
  assert.equal(summary(), "Above the mini player, dj, magic-queue (Partly visible)");
  await act(() => {
    tree.update(screen(["magic-queue", "dj"]));
  });
  assert.equal(summary(), "Above the mini player, magic-queue, dj (Partly visible)");
  await act(() => {
    recordHomeHeight("magic-queue", 0);
  });
  assert.equal(summary(), "Above the mini player, dj");
  await act(() => tree.unmount());
});
