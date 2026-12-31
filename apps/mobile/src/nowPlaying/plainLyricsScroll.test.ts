import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { catalogueOf } from "@wave/core";
import {
  countingReanimated,
  stubModule,
  loadWithStubs,
  stubImports,
} from "../perf/renderHarness.ts";

/** Each mount of the lyrics' scroll view, which starts at its top; one kept keeps its offset. */
const scroll = {
  mounts: 0,
  useEffect,
  strings: catalogueOf("en"),
  searching: false,
  translation: null as unknown,
  genius: null as unknown,
  shown: null as unknown,
  seeks: [] as Array<{ positionMs: number; source: string }>,
  opened: [] as unknown[],
  onLayout: undefined as ((event: object) => void) | undefined,
  createElement,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __plainLyrics: scroll });
const url = import.meta.resolve("./LyricsView.tsx");
const [{ LyricsView }] = await loadWithStubs<[typeof import("./LyricsView.tsx")]>([url], {
  ...stubImports(
    [url],
    /^(@wave\/core|react|\.\/highlightFade|@\/motion\/(MotionSlot|motionDuration|measureRect|swapFade))$/,
    {
      "@/localisation/localisation": { useLocalisation: "() => globalThis.__plainLyrics" },
      "@/catalog/SkeletonLine": { SkeletonLine: '"skeleton"' },
      "react-native": {
        View: `"view"`,
        ActivityIndicator: `"spinner"`,
        useWindowDimensions: `() => ({ width: 360, height: 780 })`,
      },
      "@/catalog/grid": { CELL: "8", grid: "{ margin: 16 }" },
      "@/components/Text": { Text: `"text"` },
      "@/components/TextButton": { TextButton: `"button"` },
      "@/components/IconButton": { IconButton: `"button"` },
      "@/components/EmptyState": { EmptyState: `"empty"` },
      "@/motion/Press": { Press: `"press"` },
      "@/motion/Crossfade": { Crossfade: "({ children }) => children || null" },
      "@/motion/MotionSwap": { MotionSwap: "({ children }) => children" },
      "@/motion/MotionPresence": { MotionPresence: "() => null" },
      "./PlayerOrLyrics": { useLyricsArrival: "() => ({})" },
      "@/theme/useThemeColor": { useThemeColor: `() => "#ffffff"` },
      "@/settings/karaoke": { useKaraokeOn: "() => false" },
      "@/settings/lyricsTranslation": { useLyricsTranslationOn: "() => false" },
      "@/overlay/back": { addScreenBackHandler: "() => () => {}" },
      "@/playback/actions": {
        seekTo: `(positionMs, source) => globalThis.__plainLyrics.seeks.push({ positionMs, source })`,
      },
      "@/playback/Player": {
        positionState: `{ get: () => ({ positionMs: 0, durationMs: 30000, at: Date.now(), isPlaying: false }) }`,
      },
      "./playhead": {
        isPlayheadLive: "() => false",
        playhead: `{ live: { get: () => false }, positionMs: { get: () => 0 } }`,
        playheadVisibility: `{ subscribe: () => () => {}, get: () => true }`,
      },
      "@/share/lyricCard": {
        closeLyricCard: "() => {}",
        openLyricCard: `(content) => globalThis.__plainLyrics.opened.push(content)`,
      },
      "./KaraokeScreenOn": { KaraokeScreenOn: "() => null" },
      "./DismissArea": { DismissArea: `"dismiss"` },
      "./GeniusAbout": { GeniusAbout: `"about"` },
      "./GeniusAnnotations": {
        HighlightedLine: `"line"`,
        HighlightsPassing: `"glow"`,
        MoreInsights: `"insights"`,
        NO_HIGHLIGHTS: "[]",
        lineAnnotations: "() => ({})",
      },
      "./LyricsPinch": {
        KeptSize: "({ children }) => children",
        PinchableLyrics: `({children, onLayout}) => {
        const scroll = globalThis.__plainLyrics;
        scroll.onLayout = onLayout;
        scroll.useEffect(() => { scroll.mounts++; }, []);
        return children;
      }`,
        useLyricsScaleStyles: "() => ({})",
        useLyricsScaleValue: "() => ({ get: () => 1 })",
      },
      "./ScreenPages": { RelatedRiseArea: `"rise"` },
      "./TrackHeader": {
        TrackHeader: `({artworkRef}) => {
        artworkRef?.({ measureInWindow: (callback) => callback(20, 45, 42, 42) });
        return globalThis.__plainLyrics.createElement("header", { ref: artworkRef });
      }`,
      },
      "./useGenius": {
        useGenius: "() => globalThis.__plainLyrics.genius",
        geniusAboutKey: `() => "none"`,
      },
      "./useLibraryLyrics": {
        useLibraryLyrics: `(id) => ({
        shown: globalThis.__plainLyrics.shown ?? (globalThis.__plainLyrics.searching ? {kind:"searching"} : { kind: "unsynced", lines: ["Words of " + id] }), retry() {},
      })`,
      },
      "./useLyricsTranslation": {
        useLyricsTranslation: "() => ({ shown: globalThis.__plainLyrics.translation, retry() {} })",
      },
      "./useNonDLyrics": { useNonDLyrics: "() => ({ shown: null, retry() {} })" },
    },
  ),
  "expo-haptics": stubModule(`
    export const selectionAsync = async () => {};
    export const impactAsync = async () => {};
    export const ImpactFeedbackStyle = { Light: "light" };
  `),
  "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const LayoutAnimationConfig = ({children}) => children;
    export const useAnimatedRef = () => ({});
    export const useAnimatedReaction = () => {};
    export const interpolateColor = () => "";
  `),
});

test("sharing selected verses records measured cover and verse origins for the card transition", () => {
  let tree!: ReactTestRenderer;
  scroll.shown = { kind: "unsynced", lines: ["First verse", "Second verse", "Third verse"] };
  scroll.opened = [];
  let y = 80;
  try {
    act(() => {
      tree = create(view(10), {
        createNodeMock: (element) => ({
          measureInWindow: (
            callback: (x: number, y: number, width: number, height: number) => void,
          ) => {
            if (element.type === "header") callback(20, 45, 42, 42);
            else {
              callback(18, y, 280, 44);
              y += 48;
            }
          },
        }),
      });
    });
    act(() =>
      tree.root.findByProps({ label: scroll.strings.playbackText.shareLyrics }).props.onPress(),
    );
    act(() => tree.root.findByProps({ accessibilityLabel: "Second verse" }).props.onPress());
    act(() => tree.root.findByProps({ label: scroll.strings.playbackText.next }).props.onPress());
    const content = scroll.opened[0] as {
      motion?: { artwork: unknown; lines: readonly unknown[] };
    };
    assert.ok(content.motion);
    assert.equal(content.motion.lines.length, 1);
    assert.deepEqual(content.motion.artwork, { left: 20, top: 45, right: 62, bottom: 87 });
    assert.deepEqual(content.motion.lines[0], { left: 18, top: 80, right: 298, bottom: 124 });
  } finally {
    act(() => tree.unmount());
    scroll.shown = null;
  }
});

const view = (id: number) =>
  createElement(LyricsView, {
    file: { id, path: `${id}.mp3` },
    inSight: true,
    nonDTrackId: null,
    item: { title: "Song", artist: "Artist" },
    palette: null,
    gradient: [],
    onShowPlayer: () => {},
  } as unknown as Parameters<typeof LyricsView>[0]);
test("each song's plain lyrics open in a scroll of their own, at its top", () => {
  let tree: ReactTestRenderer | undefined;
  scroll.mounts = 0;
  const show = (id: number): number => {
    act(() => {
      if (tree === undefined) tree = create(view(id));
      else tree.update(view(id));
    });
    return scroll.mounts;
  };
  assert.equal(show(1), 1);
  assert.equal(show(2), 2);
  assert.equal(show(2), 2);
  act(() => tree?.unmount());
});

test("lyrics, translation retries and Genius keep the same words and scroll in sight", () => {
  let tree!: ReactTestRenderer;
  scroll.searching = true;
  act(() => {
    tree = create(view(3));
  });
  const refresh = () => act(() => tree.update(view(3)));
  try {
    const header = tree.root.findByType("header" as never);
    scroll.searching = false;
    scroll.translation = { kind: "loading" };
    scroll.genius = { state: "loading", showNote: true };
    refresh();
    const words = tree.root.findByType("line" as never);
    assert.equal(tree.root.findByType("header" as never), header);
    const mounts = scroll.mounts;
    assert.ok(
      tree.root.findAll((node) => typeof node.type === "string" && !!node.props.entering).length >
        0,
    );
    scroll.translation = { kind: "failed" };
    refresh();
    assert.ok(tree.root.findAllByProps({ label: scroll.strings.playbackText.tryAgain }).length > 0);
    scroll.translation = { kind: "loading" };
    refresh();
    scroll.genius = {
      state: "settled",
      about: { shown: "An insight", original: "An insight" },
      referents: null,
    };
    scroll.translation = { kind: "translated", lines: ["Palavras"] };
    refresh();
    const translated = tree.root.findByProps({ children: "Palavras" });
    const enter = translated.parent!.props.entering;
    assert.ok(tree.root.findAll((node) => node.props.layout !== undefined).length > 0);
    const frame = { targetGlobalOriginY: 120, targetHeight: 40, windowHeight: 750 };
    assert.equal(enter(frame).initialValues.opacity, 0);
    assert.deepEqual(enter({ ...frame, targetGlobalOriginY: 800 }).animations, {});
    assert.deepEqual(enter({ ...frame, targetGlobalOriginY: -80 }).animations, {});
    assert.equal(tree.root.findByType("about" as never).props.about.shown, "An insight");
    assert.equal(tree.root.findByType("line" as never), words);
    assert.equal(scroll.mounts, mounts);
  } finally {
    act(() => tree.unmount());
  }
});

test("tapping a synced lyric seeks with the lyric source for the scrubber pulse", () => {
  let tree!: ReactTestRenderer;
  scroll.searching = false;
  scroll.shown = {
    kind: "synced",
    lines: [
      { timeMs: 12_000, text: "The line under my finger", words: [] },
      { timeMs: 18_500, text: "The next line", words: [] },
    ],
  };
  scroll.seeks = [];
  try {
    act(() => {
      tree = create(view(9));
    });
    const line = tree.root.findByProps({ accessibilityLabel: "The next line" });
    act(() => line.props.onPress());
    assert.deepEqual(scroll.seeks, [{ positionMs: 18_500, source: "lyric" }]);
  } finally {
    act(() => tree.unmount());
    scroll.shown = null;
  }
});

test("highlights come in one fade over the lines in sight, and no word is drawn again (#3358)", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let tree!: ReactTestRenderer;
  scroll.searching = false;
  scroll.genius = null;
  scroll.shown = {
    kind: "synced",
    lines: ["One", "Two", "Three"].map((text, at) => ({ timeMs: at * 1000, text, words: [] })),
  };
  const lines = () => tree.root.findAllByType("line" as never);
  const glows = () => tree.root.findAllByType("glow" as never);
  try {
    act(() => {
      tree = create(view(11));
    });
    act(() => {
      const placed = tree.root.findAll(
        (node) => typeof node.type === "string" && node.props.onLayout !== undefined,
      );
      // The three lines, the last of them under the fold.
      placed
        .slice(-3)
        .forEach(({ props }, at) =>
          props.onLayout({ nativeEvent: { layout: { y: at * 400, height: 60 } } }),
        );
      scroll.onLayout?.({ nativeEvent: { layout: { height: 700 } } });
    });
    const words = lines();
    const referent = (id: number, fragment: string) => ({
      id,
      fragment,
      annotations: [{ text: "Why", authors: [], state: "verified" }],
    });
    scroll.genius = {
      state: "settled",
      about: null,
      referents: [referent(1, "One"), referent(2, "Two"), referent(3, "Three")],
    };
    act(() => tree.update(view(11)));
    assert.deepEqual(
      glows().map(({ props }) => props.text),
      ["One", "Two"],
    );
    assert.equal(glows()[0]!.props.glow.fade, glows()[1]!.props.glow.fade);
    assert.deepEqual(lines(), words, "the same views");
    assert.deepEqual(
      lines().map(({ props }) => [props.highlights.length, props.bare]),
      [
        [1, true],
        [1, true],
        [1, false],
      ],
    );
    act(() => t.mock.timers.tick(180));
    assert.equal(glows().length, 0);
    assert.deepEqual(lines(), words);
    assert.ok(lines().every(({ props }) => !props.bare));
  } finally {
    act(() => tree.unmount());
    scroll.shown = null;
    scroll.genius = null;
  }
});
