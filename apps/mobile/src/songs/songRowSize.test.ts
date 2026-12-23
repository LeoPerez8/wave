import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A song row's box and its length's cell grow with the font size (#2637).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ SongRow }, { createSongListModel }] = await loadWithStubs<
  [typeof import("./SongRow.tsx"), typeof import("./songListModel.ts")]
>([import.meta.resolve("./SongRow.tsx"), import.meta.resolve("./songListModel.ts")], {
  ...nativeStubs(),
  ...iconStubs({
    IconCircle: "i",
    IconCircleArrowDownFilled: "i",
    IconCircleCheckFilled: "i",
    IconCloudDownload: "i",
    IconFileOff: "i",
    IconStarFilled: "i",
  }),
  "@/localisation/localisation": stubModule(
    `export const useLocalisation = () => ({ language: "en", strings: {} });`,
  ),
  "@/motion/Press": stubModule(`export const Press = ({ children }) => children;`),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = (names) => names;`),
  "@/catalog/MemberCircle": stubModule(
    `export const MemberCircle = () => null, MEMBER_CIRCLE_ROW = 24;`,
  ),
  "@/catalog/Artwork": stubModule(`export const Artwork = () => null;`),
  "@/catalog/WavyUnderline": stubModule(
    `export const WavyUnderline = () => null, usePlayingTitleStyle = () => ({});`,
  ),
  "@/catalog/SwipeableRow": stubModule(
    `export const SwipeableRow = ({ children }) => children, swipeAccessibility = () => ({});`,
  ),
});

const song = {
  kind: "history",
  id: "song",
  title: "Song",
  artist: "Artist",
  durationMs: 249_000,
  artwork: undefined,
} as never;

const flat = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(9).filter(Boolean));

test("a song row and its length's cell grow with the text", () => {
  const phone = globalThis as { waveFontScale?: number };
  const shown = createSongListModel().row(song, {}, "song");
  try {
    for (const [scale, height, width] of [
      [1, 56, 40],
      [1.3, 70, 52],
      [2, 100, 80],
    ] as const) {
      phone.waveFontScale = scale;
      let tree: ReactTestRenderer | undefined;
      act(() => {
        tree = create(createElement(SongRow, { ...shown, onPress: () => {} }));
      });
      const heights = tree!.root.findAll((node) => flat(node.props.style).height === height);
      assert.ok(heights.length > 0, `the row is ${height} dp tall at ${scale}`);
      const length = tree!.root.find(
        (node) => (node.type as unknown) === "text" && node.props.children === "4:09",
      );
      assert.equal(flat(length.props.style).width, width);
      act(() => tree?.unmount());
    }
  } finally {
    delete phone.waveFontScale;
  }
});
