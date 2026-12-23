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

test("a song row grows with the text, and its length's cell until it moves under the title", () => {
  const phone = globalThis as { waveFontScale?: number };
  const shown = createSongListModel().row(song, {}, "song");
  try {
    for (const [scale, height, width] of [
      [1, 56, 40],
      [1.15, 63, 46],
      [1.3, 70, undefined],
      [2, 100, undefined],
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

const phone = globalThis as { waveFontScale?: number };
const rendered = (
  state: object,
  { scale = 1, title = "Song", props = {} }: { scale?: number; title?: string; props?: object },
  read: (root: ReactTestRenderer["root"]) => void,
) => {
  phone.waveFontScale = scale;
  const shown = createSongListModel().row({ ...(song as object), title } as never, state, "song");
  let tree: ReactTestRenderer | undefined;
  try {
    act(() => {
      tree = create(createElement(SongRow, { ...shown, ...props, onPress: () => {} }));
    });
    read(tree!.root);
  } finally {
    act(() => tree?.unmount());
    delete phone.waveFontScale;
  }
};
type Node = ReactTestRenderer["root"];
const textNode = (root: Node, text: string): Node =>
  root.find((node) => (node.type as unknown) === "text" && node.props.children === text);
/** The nearest drawn view around [node]. */
const viewOf = (node: Node): Node => {
  let at = node.parent!;
  while ((at.type as unknown) !== "view") at = at.parent!;
  return at;
};
const elements = (root: Node): number => root.findAll(() => true).length;

test("a row without a star mounts nothing for it, and the length stays the row's last (#2741)", () => {
  let plain = 0;
  let cells: unknown[] = [];
  const cellsOf = (root: Node) => viewOf(textNode(root, "4:09")).children;
  rendered({}, {}, (root) => {
    plain = elements(root);
    cells = [...cellsOf(root)];
  });
  rendered({ starred: true }, {}, (root) => {
    // The star alone is new: no cell around it.
    assert.equal(elements(root), plain + 1);
    assert.equal(cellsOf(root).length, cells.length + 1);
  });
});

test("from 1.3 times the text, the length ends the second line, selecting or not (#2741)", () => {
  for (const state of [{}, { starred: true }, { selection: "unchecked" }])
    for (const [scale, together] of [
      [1.15, false],
      // Android's 1.3, a 32-bit float.
      [Math.fround(1.3), true],
      [1.5, true],
      [2, true],
    ] as const)
      rendered(state, { scale }, (root) => {
        const line = viewOf(textNode(root, "Artist"));
        assert.equal(viewOf(textNode(root, "4:09")) === line, together, `${scale}`);
      });
});

test("a note with no room for its first letters is left out, for the name (#2741)", () => {
  const title = "Comfortably Awake (Live In Lisbon)";
  const texts = (root: Node) =>
    root
      .findAll((node) => (node.type as unknown) === "text")
      .map((node) => String(node.props.children));
  rendered({}, { title }, (root) => assert.ok(texts(root).includes(" (Live In Lisbon)")));
  // Both hands full: a grip, an adder and the check, at the largest text.
  const props = { accessory: createElement("i"), addedByInitial: "M" };
  rendered({ selection: "unchecked" }, { title, scale: 2, props }, (root) =>
    assert.ok(texts(root).includes("Comfortably Awake…")),
  );
});

test("at large text the length ends its line beside an adder too, in its own cell (#2741)", () => {
  const props = { addedByInitial: "M" };
  rendered({}, { scale: 2, props }, (root) => {
    const length = textNode(root, "4:09");
    assert.equal(viewOf(length), viewOf(textNode(root, "Artist")));
    assert.equal(viewOf(length).children.at(-1), length.parent);
    assert.equal(flat(length.props.style).width, 80);
  });
});

test("a title's name keeps its floor and the note gives way by its length (#2741)", () => {
  const styles = (title: string, name: string, note: string) => {
    let found: Record<string, unknown>[] = [];
    rendered({}, { scale: 2, title }, (root) => {
      found = [name, note].map((text) => flat(textNode(root, text).props.style));
    });
    return found as [Record<string, number>, Record<string, number>];
  };
  const [name, short] = styles("Comfortably Awake (Live)", "Comfortably Awake", " (Live)");
  assert.equal(name.minWidth, 2.8 * 16 * 2);
  assert.ok(name.flexShrink! > short.flexShrink! * 100);
  const [whole, long] = styles(
    "Comfortably Awake (Live In Lisbon)",
    "Comfortably Awake",
    " (Live In Lisbon)",
  );
  assert.ok(long.flexShrink! > whole.flexShrink! * 100);
  assert.ok(long.minWidth! > 0);
});
