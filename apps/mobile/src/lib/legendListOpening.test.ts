import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Profiler } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { AnimatedLegendList, laidOut, native } from "../perf/phoneLegendList.ts";

// A list that opens under its hidden Find field is told where to stand as it mounts. Legend List
// kept its rows at opacity 0 until Android said it had moved, a few frames after they were there,
// and often moved the list a second time to ask again (#3390). Wave gives such a list content at
// least a screen taller than that place, so Android stands there from its first frame and the rows
// can show at once. Android says nothing in these tests: what shows, shows without its answer.

const ROW = 56;
const SCREEN = 800;
const FIND = 64;

/** Opens a list and returns the rows and opacity of each commit, and each place it was sent to. */
const open = async (songs: number, minHeight: number | undefined, late = false) => {
  laidOut.row = ROW;
  laidOut.list = SCREEN;
  const sent: number[] = [];
  native.scrollTo = ({ y }) => void sent.push(y);
  let tree!: ReactTestRenderer;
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
  act(() => tree.update(page(late ? 0 : songs)));
  if (late) act(() => tree.update(page(songs)));
  await act(() => new Promise<void>((done) => setTimeout(done, 120)));
  const first = commits.find(({ rows }) => rows > 0);
  act(() => tree.unmount());
  return { first, sent };
};

for (const [name, songs, late] of [
  ["a long list", 280, false],
  ["a list shorter than the screen", 3, false],
  ["a list whose songs are read after it opens", 280, true],
] as const) {
  test(`${name} shows its rows in the commit that brings them`, async () => {
    const { first, sent } = await open(songs, SCREEN + FIND, late);
    assert.ok(first!.rows > 0);
    assert.equal(first!.opacity, 1);
    assert.deepEqual(
      sent.filter((y) => y !== FIND),
      [],
      "it is never moved off its place",
    );
  });
}

test("a list Android may not have room to move yet keeps its rows unseen until it has", async () => {
  for (const minHeight of [undefined, SCREEN]) {
    const { first } = await open(280, minHeight);
    assert.ok(first!.rows > 0);
    assert.equal(first!.opacity, 0);
  }
});
