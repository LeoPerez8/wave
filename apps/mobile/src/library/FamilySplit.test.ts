import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, Fragment, useLayoutEffect } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// A family's bar splits into its genres' bars as it opens, gathers again as it closes, and an
// interruption turns it round. The rows are there from the tap; only what they show waits.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const urls = [
  import.meta.resolve("./FamilySplit.tsx"),
  import.meta.resolve("../motion/FlightLayer.tsx"),
] as const;
const [{ FamilyPlace, SplitGenreRow, useFamilySplit }, { FlightLayer }] = await loadWithStubs<
  [typeof import("./FamilySplit.tsx"), typeof import("../motion/FlightLayer.tsx")]
>(urls, {
  ...stubImports(
    urls,
    /^react$|^@wave\/core$|genreBars$|motion\/(flight|FlightFade|FlightLayer|measureRect)$|^\.\/(flight|flightPath|FlightLayer)$/,
    {},
  ),
  ...flightStubs,
  "@/catalog/GenreBarRow": stubModule('export const GenreBarRow = "genre";'),
  "./grid": stubModule("export const CELL = 8, FOOTNOTE_LINE = 18, SUBHEADLINE_LINE = 20;"),
});

const family = {
  key: "metal",
  genres: [60, 30].map((trackCount, id) => ({ id, name: "", sort: "", trackCount })),
};
let top = 200;
const shown: { split?: ReturnType<typeof useFamilySplit> } = {};
let tree: ReactTestRenderer;

function List({ open, entries }: { open: boolean; entries: string }) {
  const split = useFamilySplit(entries);
  useLayoutEffect(() => {
    shown.split = split;
  }, [split]);
  return createElement(
    Fragment,
    null,
    createElement(FlightLayer),
    createElement(FamilyPlace, { split, family: family.key } as never),
    open &&
      family.genres.map(({ id }) =>
        createElement(SplitGenreRow, {
          key: id,
          flight: split.flightOf(family),
          index: id,
        } as never),
      ),
  );
}
const show = (open: boolean, entries = "all") =>
  act(async () => {
    const list = createElement(List, { open, entries });
    if (tree) tree.update(list);
    else
      tree = create(list, {
        createNodeMock: () => viewAt(() => ({ left: 24, top, right: 324, bottom: top + 70 })),
      });
  });
const tap = async (open: boolean) => {
  await act(async () => {
    if (open) shown.split!.open(family, 1, 1);
    else shown.split!.close(family);
  });
  await show(open);
};
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
const views = () =>
  tree.root
    .findAll((node: ReactTestInstance) => (node.type as unknown) === "view")
    .map(({ props }) => drawnStyle(props.style));
const copies = () =>
  views().flatMap(({ transform }) =>
    transform === undefined ? [] : [(transform as [unknown, { translateY: number }])[1].translateY],
  );
const genres = () => tree.root.findAll((node) => (node.type as unknown) === "genre");
const barsAway = () => genres().map(({ props }) => props.barAway as boolean);
const rowOpacity = (index: number) =>
  drawnStyle(genres()[index]!.parent!.props.style)["opacity"] as number;

beforeEach(async () => {
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  top = 200;
  await act(async () => shown.split?.drop());
  await show(false);
});

test("each segment falls to its genre's bar, whose row shows once it has left", async () => {
  await tap(true);
  assert.deepEqual(barsAway(), [true, true]);
  assert.equal(rowOpacity(0), 0);
  await pass(400);
  assert.equal(copies().length, 2);
  assert.ok(rowOpacity(0) > rowOpacity(1), "the genres come in one after the other");
  await pass(400);
  assert.deepEqual([copies(), barsAway(), rowOpacity(1)], [[], [false, false], 1]);
});

test("closing sends the segments back to where the list's row is by then", async () => {
  await tap(true);
  await pass(800);
  top = 100;
  await tap(false);
  assert.equal(copies().length, 2);
  await pass(800);
  assert.deepEqual(copies(), []);
});

test("a tap halfway turns them round where they are, and another sends them on", async () => {
  await tap(true);
  await pass(400);
  const reached = copies()[0]!;
  await tap(false);
  await pass(100);
  assert.ok(copies()[0]! < reached);
  await tap(true);
  await pass(800);
  assert.deepEqual([copies(), barsAway()], [[], [false, false]]);
});

test("a segment whose genre is out of sight stays in its bar", async () => {
  top = 650;
  await tap(true);
  await pass(300);
  assert.equal(copies().length, 1);
});

test("scrolling or another set of rows leaves nothing in the air", async () => {
  await tap(true);
  await pass(300);
  await act(async () => shown.split!.drop());
  assert.deepEqual([copies(), barsAway(), rowOpacity(0)], [[], [false, false], 1]);
  await tap(false);
  await tap(true);
  await pass(300);
  await show(true, "found");
  assert.deepEqual(copies(), []);
});

test("with Remove animations the family is simply open", async () => {
  phone.scale = 0;
  await tap(true);
  assert.deepEqual([copies(), barsAway(), rowOpacity(1)], [[], [false, false], 1]);
});
