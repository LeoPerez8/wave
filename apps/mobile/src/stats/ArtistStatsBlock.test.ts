import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  countingReanimated,
  loadWithStubs,
  stubImports,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";

const artist = { stats: undefined as unknown, view: (_token: { sizeVisible: number }) => {} };
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  artist,
  requestAnimationFrame: () => 1,
  cancelAnimationFrame: () => {},
});
const urls = [import.meta.resolve("./ArtistStatsBlock.tsx")];
const [{ ArtistStatsBlock }] = await loadWithStubs<[typeof import("./ArtistStatsBlock.tsx")]>(
  urls as never,
  {
    ...stubImports(urls, /^(react|@wave\/core|@\/motion\/MotionSlot|react-native-reanimated)$/, {
      "react-native": { View: '"view"', useWindowDimensions: "()=>({fontScale:2})" },
      "@legendapp/list/react-native": {
        useViewabilityAmount: "callback=>{ globalThis.artist.view=callback; }",
      },
      "@/localisation/localisation": {
        useLocalisation:
          '()=>({strings:{home:{sections:{stats:"Stats"}},stats:{mostPlayed:"Most played"}}})',
      },
      "@/catalog/grid": { CELL: "8" },
      "@/catalog/TitleHead": { TitleHead: '"heading"', titleHeadHeight: "()=>104" },
      "@/catalog/TotalsLine": { TotalsLine: '"totals"' },
      "@/components/Text": { Text: '"text"' },
      "@/perf/perf": { useRenderCount: "()=>{}" },
      "./hooks": { useArtistStats: "()=>globalThis.artist.stats" },
      "./StatsViews": { RankedSongs: '"songs"' },
    }),
    "react-native-reanimated": countingReanimated,
  },
);
test("an artist's summary holds room at large text and the ranking arrives together only in sight", () => {
  for (const visible of [true, false]) {
    artist.stats = undefined;
    let tree!: ReactTestRenderer;
    const screen = () => createElement(ArtistStatsBlock, { artistId: 1, songs: [] });
    act(() => {
      tree = create(screen());
    });
    try {
      assert.equal(tree.root.findAll((node) => node.props.style?.height === 84).length, 1);
      act(() => artist.view({ sizeVisible: visible ? 20 : 0 }));
      const measure = (height: number) =>
        tree.root
          .find((node) => node.type === ("view" as never) && !!node.props.onLayout)
          .props.onLayout({ nativeEvent: { layout: { height } } });
      resetTimedAnimations();
      measure(188);
      assert.equal(timedAnimations(), 0);
      artist.stats = { played: true, mostPlayed: [{}, {}] };
      act(() => tree.update(screen()));
      assert.equal(tree.root.findByType("songs" as never).props.immediate, true);
      measure(442);
      assert.equal(timedAnimations(), visible ? 1 : 0);
    } finally {
      act(() => tree.unmount());
    }
  }
});
