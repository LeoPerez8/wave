import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Library › Genres' rows take every list row's type (#2883): Subheadline's 20 dp line for the name
// and Footnote's 18 dp for what is under it, around a bar that keeps its size.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ GenreBarRow }, { familyGenreRowHeight, genreRowHeight }] = await loadWithStubs<
  [typeof import("./GenreBarRow.tsx"), typeof import("./genreBars.ts")]
>([import.meta.resolve("./GenreBarRow.tsx"), import.meta.resolve("./genreBars.ts")], {
  ...nativeStubs(),
  "@tabler/icons-react-native/IconChevronDown": stubModule("export default 'chevron';"),
  "@/components/Text": stubModule("export const Text = 'words';"),
  "./genreFlight": stubModule(
    "const source = { fly() {} }; export const useGenreSource = () => source;",
  ),
  "@/motion/Press": stubModule("export const Press = 'press';"),
  "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'accent';"),
  "./CheckCell": stubModule("export const CheckSpace = 'check', useCheck = () => undefined;"),
});

test("a genre row is as tall as its name, its line and its bar, at any text size", () => {
  const heights = (scale: number) => [
    genreRowHeight(scale, true),
    genreRowHeight(scale, false),
    familyGenreRowHeight(scale),
  ];
  assert.deepEqual(heights(0.85), [70, 52, 55]);
  assert.deepEqual(heights(1), [70, 52, 55]);
  assert.deepEqual(
    heights(1.3).map((height) => Math.round(height * 10) / 10),
    [81.4, 58, 61],
  );
  assert.deepEqual(heights(2), [108, 72, 75]);
});

test("a genre's name leads in the list rows' title type, its count and line smaller", async () => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(GenreBarRow, {
        name: "Metal",
        line: "3 genres",
        trackCount: 145,
        share: 1,
        height: 70,
        checked: undefined,
        onPress: () => {},
        onLongPress: () => {},
      }),
    );
  });
  try {
    assert.deepEqual(
      tree.root
        .findAll((node) => (node.type as unknown) === "words")
        .map(({ props }) => [props.children, props.variant, props.weight]),
      [
        ["Metal", "subheadline", 500],
        ["145", "footnote", undefined],
        ["3 genres", "footnote", undefined],
      ],
    );
  } finally {
    await act(() => tree.unmount());
  }
});
