import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { HomeArrangement } from "@wave/core";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ HomeArrangementPreview }, { recordHomeHeight }, { HomeEditorCard }] = await loadWithStubs<
  [
    typeof import("./HomeArrangementPreview.tsx"),
    typeof import("./homeHeights.ts"),
    typeof import("./HomeEditor.tsx"),
  ]
>(
  [
    import.meta.resolve("./HomeArrangementPreview.tsx"),
    import.meta.resolve("./homeHeights.ts"),
    import.meta.resolve("./HomeEditor.tsx"),
  ],
  {
    ...nativeStubs(),
    "@/components/ArrangementEditor": stubModule('export const ArrangementEditor="editor";'),
    "@/components/TextButton": stubModule('export const TextButton = "button";'),
    "@/components/Text": stubModule('export const Text = "text";'),
    "@/chrome/chrome": stubModule(
      "export const chrome = { gap: 8, tabBar: 64 }, useMiniPlayerHeight = () => 64;",
    ),
    "react-native-safe-area-context": stubModule(
      "export const useSafeAreaInsets = () => ({ top: 24, bottom: 16 });",
    ),
    "@/settings/ytMusic": stubModule(
      "export const useYtMusicEnabled = () => !globalThis.__offlinePreview;",
    ),
    "@/home/homeSnapshot": stubModule("export const usePersonalPlaylistCount = () => 3;"),
    "@/library/hooks": stubModule(
      "export const useHomeContent = () => ({favorites: globalThis.__previewFavorites ?? [], mostPlayed: [], recentlyPlayed:[1]});",
    ),
  },
);
const original: HomeArrangement = {
  sections: ["most-played", "stats"],
  discoverRows: [],
};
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
  assert.equal(changes.length, 0);
  await press("Apply");
  assert.deepEqual(changes, [preset]);
  await act(() => {
    tree.update(screen({ ...preset, sections: [...preset.sections] }));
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
    tree = create(screen(["most-played", "dj", "magic-queue"]));
  });
  const summary = () =>
    tree.root.findByProps({ accessibilityLiveRegion: "polite" }).props.accessibilityLabel;
  assert.equal(summary(), "Above the mini player, dj, magic-queue (Partly visible)");
  const globals = globalThis as { __previewFavorites?: number[] };
  try {
    globals.__previewFavorites = [1];
    await act(() => {
      tree.update(screen(["most-played", "dj", "magic-queue"]));
    });
    assert.match(summary(), /^Above the mini player, most-played/);
  } finally {
    delete globals.__previewFavorites;
  }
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

test("the editor previews a drag, commits the shorter preset only at Done and can undo back to the edited draft", async () => {
  let tree!: ReactTestRenderer;
  const changes: HomeArrangement[] = [];
  await act(() => {
    tree = create(
      createElement(HomeEditorCard, { initial: original, done: (next) => changes.push(next) }),
    );
  });
  const editor = () => tree.root.findByType("editor" as never).props;
  const press = (label: string) => act(() => tree.root.findByProps({ label }).props.onPress());
  assert.ok(!editor().hidden.includes("recently-played"));
  assert.ok(!editor().hidden.includes("recently-added"));
  assert.ok(!editor().hidden.includes("new-releases"));
  assert.ok(!editor().hidden.includes("made-for-you"));
  assert.ok(!editor().hidden.includes("from-your-library"));
  const before = editor().shown;
  await act(() => editor().onPreviewMove({ from: 0, to: 1 }));
  assert.deepEqual(editor().shown, before);
  await act(() => editor().onPreviewMove(null));
  await act(() => editor().edit({ remove: "most-played" }));
  await press("Preview shorter Home");
  assert.deepEqual(editor().shown, ["stats"]);
  await press("Apply");
  assert.deepEqual(editor().shown, [
    "artist-mixes",
    "dj",
    "magic-queue",
    "in-your-orbit",
    "most-played",
  ]);
  assert.equal(changes.length, 0);
  await press("Undo");
  await act(() => editor().onDone());
  assert.deepEqual(changes[0]?.sections, ["stats"]);
  await act(() => tree.unmount());
});

test("offline editor lists personal shortcuts once and hides them with Made for you", async () => {
  const state = globalThis as { __offlinePreview?: boolean };
  state.__offlinePreview = true;
  let tree!: ReactTestRenderer;
  const screen = (sections: HomeArrangement["sections"]) =>
    createElement(HomeArrangementPreview, {
      arrangement: { ...original, sections },
      preset,
      title: (id) => id,
      replace: () => {},
    });
  const summary = () =>
    tree.root.findByProps({ accessibilityLiveRegion: "polite" }).props.accessibilityLabel;
  try {
    recordHomeHeight("stats", 120);
    await act(() => {
      tree = create(screen(["artist-mixes", "stats"]));
    });
    assert.equal(summary(), "Above the mini player, artist-mixes, stats");
    await act(() => tree.update(screen(["stats"])));
    assert.equal(summary(), "Above the mini player, stats");
  } finally {
    await act(() => tree?.unmount());
    delete state.__offlinePreview;
  }
});
