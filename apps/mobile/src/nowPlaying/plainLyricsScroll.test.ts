import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

/** Each mount of the lyrics' scroll view, which starts at its top; one kept keeps its offset. */
const scroll = { mounts: 0, useEffect };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __plainLyrics: scroll });
const url = import.meta.resolve("./LyricsView.tsx");
const [{ LyricsView }] = await loadWithStubs<[typeof import("./LyricsView.tsx")]>(
  [url],
  stubImports([url], /^(@wave\/core|react)$/, {
    "react-native": { View: `"view"`, ActivityIndicator: `"spinner"` },
    "@/catalog/grid": { CELL: "8", grid: "{ margin: 16 }" },
    "@/components/Text": { Text: `"text"` },
    "@/components/TextButton": { TextButton: `"button"` },
    "@/components/IconButton": { IconButton: `"button"` },
    "@/components/EmptyState": { EmptyState: `"empty"` },
    "@/motion/Press": { Press: `"press"` },
    "@/theme/useThemeColor": { useThemeColor: `() => "#ffffff"` },
    "@/settings/karaoke": { useKaraokeOn: "() => false" },
    "@/settings/lyricsTranslation": { useLyricsTranslationOn: "() => false" },
    "@/overlay/back": { addScreenBackHandler: "() => () => {}" },
    "@/share/lyricCard": { closeLyricCard: "() => {}" },
    "./DismissArea": { DismissArea: `"dismiss"` },
    "./GeniusAbout": { GeniusAbout: `"about"` },
    "./GeniusAnnotations": {
      HighlightedLine: `"line"`,
      MoreInsights: `"insights"`,
      NO_HIGHLIGHTS: "[]",
      lineAnnotations: "() => ({})",
    },
    "./LyricsPinch": {
      PinchableLyrics: `() => {
        const scroll = globalThis.__plainLyrics;
        scroll.useEffect(() => { scroll.mounts++; }, []);
        return null;
      }`,
      useLyricsScaleStyles: "() => ({})",
      useLyricsScaleValue: "() => ({ get: () => 1 })",
    },
    "./ScreenPages": { RelatedRiseArea: `"rise"` },
    "./TrackHeader": { TrackHeader: `"header"` },
    "./useGenius": { useGenius: "() => null", geniusAboutKey: `() => "none"` },
    "./useLibraryLyrics": {
      useLibraryLyrics: `(id) => ({
        shown: { kind: "unsynced", lines: ["Words of " + id] }, retry() {},
      })`,
    },
    "./useLyricsTranslation": { useLyricsTranslation: "() => ({ shown: null, retry() {} })" },
    "./useNonDLyrics": { useNonDLyrics: "() => ({ shown: null, retry() {} })" },
  }),
);

test("each song's plain lyrics open in a scroll of their own, at its top", () => {
  let tree: ReactTestRenderer | undefined;
  const view = (id: number) =>
    createElement(LyricsView, {
      file: { id, path: `${id}.mp3` },
      nonDTrackId: null,
      item: { title: "Song", artist: "Artist" },
      palette: null,
      gradient: [],
      onShowPlayer: () => {},
    } as unknown as Parameters<typeof LyricsView>[0]);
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
