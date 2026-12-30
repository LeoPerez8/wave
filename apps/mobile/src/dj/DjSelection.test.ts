import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import type { DjTileKey } from "@wave/core";
import type { ArtistRow } from "@wave/client";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, waveWindowWidth: 400 });
const [{ DjSelectionRow }] = await loadWithStubs<[typeof import("./DjSelection.tsx")]>(
  [import.meta.resolve("./DjSelection.tsx")],
  {
    ...nativeStubs(),
    "@tabler/icons-react-native/IconCircleCheckFilled": stubModule("export default 'check';"),
    "@tabler/icons-react-native/IconX": stubModule("export default 'x';"),
    "react-native": stubModule(`
      export const Text='text',View='view',Pressable='pressable',ScrollView='scroll';
      export const StyleSheet={hairlineWidth:1,absoluteFill:{},create:styles=>styles};
      export const useWindowDimensions=()=>({width:400,height:800,fontScale:1});
    `),
    "react-native-reanimated": stubModule(`
      export * from ${JSON.stringify(countingReanimated)};
      import Animated from ${JSON.stringify(countingReanimated)};
      export default { ...Animated, ScrollView: "scroll" };
      export const useAnimatedScrollHandler = handler => event => handler(event);
    `),
    "@/localisation/localisation": stubModule(`
      export const useLocalisation = () => {
        globalThis.__djSelectionLocalisationRenders++;
        return { strings: { dj: { removeFromSelection: name => "Remove " + name, selection: () => "Your selection", clear: "Clear", selectionEmpty: "Tap artists to start" } } };
      };
    `),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => '#000';"),
    "@/motion/motionDuration": stubModule(`
      export const motionDuration = () => 100;
      export const timingConfig = () => ({ duration: 100 });
      export const useReducedMotion = () => false;
    `),
    "@/stats/PlayedEntityViews": stubModule(
      "export const usePlayedArtist = artist => ({ image: artist });",
    ),
    "@/pageGradient/coverPalette": stubModule("export const useCoverPalette = () => null;"),
    "@/motion/discoveryMotion": stubModule(
      "export const djPaletteColor = () => '#000'; export const djSelectionVisual = () => ({ pictureScale: 1, checkOpacity: 1, checkScale: 1 });",
    ),
    "@/catalog/grid": stubModule("export const CELL=8,grid={margin:16};"),
    "@/catalog/sectionHead": stubModule("export const headActionSlop=()=>0;"),
    "@/catalog/ArtistImage": stubModule("export const ArtistImage = 'artist-image';"),
    "@/catalog/CatalogLine": stubModule("export const CatalogLine = 'catalog-line';"),
    "@/components/TextButton": stubModule("export const TextButton = 'text-button';"),
    "@/components/Text": stubModule("export const Text = 'text';"),
    "@/motion/Press": stubModule("export const Press = 'press';"),
    "@/motion/MotionSlot": stubModule(
      "export const enterContent=()=>undefined,leaveContent=()=>undefined;",
    ),
  },
);
Object.assign(globalThis, { __djSelectionLocalisationRenders: 0 });

test("gathered DJ portraits reach the screen center across scroll positions without rerendering React", () => {
  const tiles = Array.from({ length: 8 }, (_, index) => ({
    kind: "artist" as const,
    key: `artist:${index + 1}` as DjTileKey,
    name: `Artist ${index + 1}`,
    libraryId: index + 1,
  }));
  const artists = new Map(
    tiles.map((tile, index) => [
      index + 1,
      {
        id: index + 1,
        name: tile.name,
        sort: tile.name,
        albumCount: 0,
        trackCount: 0,
        thumbPath: null,
        artworkPath: null,
      } satisfies ArtistRow,
    ]),
  );
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(DjSelectionRow, {
        tiles,
        artists,
        disabled: false,
        gathering: true,
        onRemove() {},
        onClear() {},
      }),
    );
  });
  try {
    const rendersBeforeScroll = (
      globalThis as typeof globalThis & { __djSelectionLocalisationRenders: number }
    ).__djSelectionLocalisationRenders;
    const scroll = tree.root.findByType("scroll" as never);
    const marks = tree.root.findAllByType("view" as never).filter((node) => {
      const transform = node.props.style?.transform;
      return (
        Array.isArray(transform) &&
        transform.some((item: { translateX?: number }) => item.translateX !== undefined)
      );
    });
    assert.equal(marks.length, tiles.length);

    // Content centers are margin + index * (mark + gap) + half a mark.
    // This set includes gather offsets on both sides of the viewport center.
    const centers = tiles.map((_, index) => 16 + index * (52 + 16) + 26);
    assert.ok(centers.some((center) => center < 200));
    assert.ok(centers.some((center) => center > 200));
    for (const scrollX of [0, 48, 160]) {
      act(() => scroll.props.onScroll({ contentOffset: { x: scrollX } }));
      for (const [index, mark] of marks.entries()) {
        const translation = mark.props.style.transform[0]?.translateX;
        const center = centers[index];
        assert.ok(center !== undefined && translation !== undefined);
        assert.equal(center - scrollX + translation, 200);
      }
    }
    const rendersAfterScroll = (
      globalThis as typeof globalThis & { __djSelectionLocalisationRenders: number }
    ).__djSelectionLocalisationRenders;
    assert.equal(rendersAfterScroll, rendersBeforeScroll);
    const remove = tree.root.findAllByType("press" as never)[0];
    assert.ok(remove);
    assert.equal(remove.props.accessibilityRole, "button");
    assert.equal(remove.props.accessibilityLabel, "Remove Artist 1");
  } finally {
    act(() => tree.unmount());
  }
});
