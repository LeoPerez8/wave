import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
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

test("scrolling the DJ selection keeps portrait gathering current without rerendering React", () => {
  const tile = { kind: "artist" as const, key: "artist:1", name: "Artist", libraryId: 1 };
  const artists = new Map([
    [1, { id: 1, name: "Artist", online: false, thumbPath: null, artworkPath: null }],
  ]);
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(DjSelectionRow, {
        tiles: [tile],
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
    act(() => scroll.props.onScroll({ contentOffset: { x: 48 } }));
    const rendersAfterScroll = (
      globalThis as typeof globalThis & { __djSelectionLocalisationRenders: number }
    ).__djSelectionLocalisationRenders;
    assert.equal(rendersAfterScroll, rendersBeforeScroll);
    const mark = tree.root.findAllByType("view" as never).find((node) => {
      const transform = node.props.style?.transform;
      return (
        Array.isArray(transform) &&
        transform.some((item: { translateX?: number }) => item.translateX !== undefined)
      );
    });
    assert.ok(mark);
    assert.equal(mark.props.style.transform[0].translateX, 110);
    const remove = tree.root.findByType("press" as never);
    assert.equal(remove.props.accessibilityRole, "button");
    assert.equal(remove.props.accessibilityLabel, "Remove Artist");
  } finally {
    act(() => tree.unmount());
  }
});
