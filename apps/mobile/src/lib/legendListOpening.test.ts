import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement, Profiler } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { AnimatedLegendList, laidOut, native } from "../perf/phoneLegendList.ts";

// A list that opens under its hidden Find field is told where to stand as it mounts. Legend List
// kept its rows at opacity 0 until Android said it had moved, a few frames after they were there,
// and often moved the list a second time to ask again (#3390). Wave gives such a list content at
// least a screen taller than that place, so Android stands there from its first frame and the rows
// can show at once. Android says nothing unless a test has it `answer`: what shows, shows without
// its word. The clock is the test's own, so how late the songs come is exact on any machine.

const ROW = 56;
const SCREEN = 800;
const FIND = 64;

interface Opening {
  readonly songs: number;
  readonly minHeight: number | undefined;
  /** How long after the list its songs are read, in ms: with it when absent. */
  readonly late?: number;
  /** Android says where it stands a moment after each move it is told to make. */
  readonly answers?: boolean;
}

/** Opens a list: the first commit with rows and its opacity, and each place it was sent to. */
const open = ({ songs, minHeight, late, answers = false }: Opening) => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  laidOut.row = ROW;
  laidOut.list = SCREEN;
  const sent: number[] = [];
  let tree!: ReactTestRenderer;
  native.scrollTo = ({ y }) => {
    sent.push(y);
    if (answers) setTimeout(() => say(y), 4);
  };
  const say = (y: number) =>
    tree.root
      .find(({ type }) => String(type) === "scroll")
      .props["onScroll"]({
        nativeEvent: {
          contentOffset: { x: 0, y },
          contentSize: { width: 400, height: minHeight },
          layoutMeasurement: { width: 400, height: SCREEN },
        },
      });
  const pass = (ms: number) => {
    for (let at = 0; at < ms; at++) act(() => mock.timers.tick(1));
  };
  act(() => void (tree = create(createElement("root"))));
  const commits: { rows: number; opacity: unknown }[] = [];
  const see = () => {
    const rows = tree.root.findAll(({ type }) => String(type) === "song").length;
    const opacity = tree.root
      .findAll(({ type }) => String(type) === "view")
      .map(({ props }) => Object.assign({}, ...[props["style"]].flat(9).filter(Boolean)))
      .find((style) => style.opacity !== undefined)?.opacity;
    commits.push({ rows, opacity });
  };
  const page = (count: number) =>
    createElement(
      "root",
      null,
      createElement(
        Profiler,
        { id: "list", onRender: see },
        createElement(AnimatedLegendList<string>, {
          data: Array.from({ length: count }, (_, at) => `song ${at}`),
          keyExtractor: (song: string) => song,
          renderItem: ({ item }: { item: string }) => createElement("song", { name: item }),
          ListHeaderComponent: createElement("head"),
          getFixedItemSize: () => ROW,
          estimatedItemSize: ROW,
          initialScrollOffset: FIND,
          contentContainerStyle: { minHeight },
        }),
      ),
    );
  act(() => tree.update(page(late === undefined ? songs : 0)));
  if (late !== undefined) {
    pass(late);
    act(() => tree.update(page(songs)));
  }
  pass(1000);
  const first = commits.find(({ rows }) => rows > 0);
  act(() => tree.unmount());
  mock.timers.reset();
  return { first, sent };
};

for (const [name, opening] of [
  ["a long list", { songs: 280 }],
  ["a list shorter than the screen", { songs: 3 }],
  ["a list whose songs are read just after it opens", { songs: 280, late: 0 }],
  // Legend List asks a silent Android again after 16 ms, and gives up at 32.
  ["a list whose songs are read two frames after it opens", { songs: 280, late: 20 }],
  ["a list whose songs are read long after it opens", { songs: 280, late: 600 }],
  ["a short list whose songs are read long after it opens", { songs: 3, late: 600 }],
  ["a list Android answers before its songs are read", { songs: 280, late: 600, answers: true }],
] as const) {
  test(`${name} shows its rows in the commit that brings them`, () => {
    const { first, sent } = open({ ...opening, minHeight: SCREEN + FIND });
    assert.ok(first!.rows > 0);
    assert.equal(first!.opacity, 1);
    assert.deepEqual(
      sent.filter((y) => y !== FIND),
      [],
      "it is never moved off its place",
    );
  });
}

test("a list Android may not have room to move yet keeps its rows unseen until it has", () => {
  for (const minHeight of [undefined, SCREEN]) {
    const { first } = open({ songs: 280, minHeight });
    assert.ok(first!.rows > 0);
    assert.equal(first!.opacity, 0);
  }
});
