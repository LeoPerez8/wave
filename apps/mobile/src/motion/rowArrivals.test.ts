import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const url = import.meta.resolve("./rowArrivals.tsx");
const reanimated = (flightStubs as Record<string, string>)["react-native-reanimated"]!;
const [{ useRowArrivals }] = await loadWithStubs<[typeof import("./rowArrivals.tsx")]>([url], {
  ...flightStubs,
  "./rowTransition": stubModule(`export const rowTransition = () => "glides";`),
  "react-native-reanimated": stubModule(`
    import { useState } from ${JSON.stringify(import.meta.resolve("react"))};
    import { makeMutable } from ${JSON.stringify(reanimated)};
    export * from ${JSON.stringify(reanimated)};
    export const useSharedValue = value => useState(() => makeMutable(value))[0];
    export default { View: "view" };`),
});

type Options = Parameters<typeof useRowArrivals>[2];
const keyOf = (key: string) => key;
let arrivals: ReturnType<typeof useRowArrivals<string>>;
function List({ rows, options }: { rows: readonly string[]; options?: Options }) {
  const now = useRowArrivals(rows, keyOf, options);
  useLayoutEffect(() => {
    arrivals = now;
  });
  return null;
}
let tree: ReactTestRenderer;
const show = (rows: string, options?: Options) =>
  act(async () => {
    const list = createElement(List, { rows: [...rows], ...(options && { options }) });
    if (tree) tree.update(list);
    else tree = create(list);
  });
const pass = (ms: number) => Array.from(phone.running.values()).forEach((tick) => tick(ms));
/** The rows that aren't wholly there. */
const fading = (rows: string) =>
  [...rows].filter((key) => (arrivals.arrivalOf(key)?.opacity.get() ?? 1) < 1).join("");
const glides = () => (arrivals.moveRow as (frame: never) => unknown)({} as never) === "glides";

beforeEach(async () => {
  phone.scale = 1;
  phone.running.clear();
  if (tree) await act(async () => tree.unmount());
  tree = undefined as never;
});

test("only the rows that joined fade in, and the others glide", async () => {
  await show("ab");
  assert.equal(fading("ab"), "");
  await show("axb");
  assert.equal(fading("axb"), "x");
  assert.equal(glides(), true);
  pass(10_000);
  assert.equal(fading("axb"), "");
});

test("a cell that scrolling moves later doesn't glide", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  await show("ab");
  await show("axb");
  assert.equal(glides(), true);
  t.mock.timers.setTime(2_000);
  assert.equal(glides(), false);
});

test("a row leaving in the middle doesn't cut the others' fade short", async () => {
  await show("ab");
  await show("abxy");
  pass(20);
  await show("bxy");
  assert.equal(fading("bxy"), "xy");
});

test("the same rows read again don't replay", async () => {
  await show("ab");
  await show("abx");
  pass(10_000);
  await show("abx");
  assert.equal(fading("abx"), "");
  assert.equal(phone.running.size, 0);
});

test("another tab fades every row in and glides none, then a row leaving glides again", async () => {
  await show("ab", { scope: "songs" });
  await show("bcd", { scope: "albums" });
  assert.equal(fading("bcd"), "bcd");
  assert.equal(glides(), false);
  await show("bd", { scope: "albums" });
  assert.equal(glides(), true);
});

test("a search as it's typed just lands, and what it finds online fades in", async () => {
  await show("ab", { scope: "o", fresh: "still" });
  await show("bc", { scope: "on", fresh: "still" });
  assert.equal(fading("bc"), "");
  await show("bcx", { scope: "on", fresh: "still" });
  assert.equal(fading("bcx"), "x");
});

test("a first read from the phone lands, and songs from online fade in", async () => {
  await show("", { arrives: false });
  await show("ab", { arrives: true });
  assert.equal(fading("ab"), "");
  await show("abc", { arrives: true });
  assert.equal(fading("abc"), "c");
});

test("with Remove animations every change is there at once", async () => {
  phone.scale = 0;
  await show("ab");
  await show("abx");
  assert.equal(fading("abx"), "");
  assert.equal(glides(), false);
});

test("the rows Find narrows a list to glide to their places, and none fades in", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000 });
  await show("abcd", { scope: "songs", query: "" });
  for (const [rows, query] of [
    ["bd", "x"],
    ["d", "xy"],
    ["bd", "x"],
  ] as const) {
    t.mock.timers.tick(10_000);
    assert.equal(glides(), false);
    await show(rows, { scope: "songs", arrives: false, query });
    assert.equal(glides(), true, query);
    assert.equal(fading(rows), "");
  }
  t.mock.timers.tick(10_000);
  await show("b", { scope: "songs", arrives: false, query: "x" });
  assert.equal(glides(), false, "a read under the same words just lands");
});

test("as Find is cleared what comes back waits, out of sight, for the rows there to make room (#3358)", async () => {
  await show("Asbtc", { scope: "songs", query: "" });
  await show("bc", { scope: "songs", arrives: false, query: "x" });
  await show("c", { scope: "songs", arrives: false, query: "xy" });
  await show("Asbtc", { scope: "songs", query: "" });
  assert.equal(glides(), true);
  assert.equal(fading("Asbtc"), "Asbt", "from the commit that mounts them");
  const shows = () => arrivals.arrivalOf("A")!.opacity.get();
  pass(120);
  assert.equal(shows(), 0, "the found song is all but in its place");
  pass(90);
  assert.equal(shows(), 0.5);
  pass(90);
  assert.equal(fading("Asbtc"), "");
});

test("a row that joins is out of sight in its first commit, before any effect", async () => {
  const seen: number[] = [];
  const options: Options = {};
  function Rows({ rows }: { rows: readonly string[] }) {
    const now = useRowArrivals(rows, keyOf, options);
    seen.push(now.arrivalOf("x")?.opacity.get() ?? 1);
    return null;
  }
  let list!: ReactTestRenderer;
  await act(async () => {
    list = create(createElement(Rows, { rows: ["a"] }));
  });
  await act(async () => list.update(createElement(Rows, { rows: ["a", "x"] })));
  assert.equal(seen.at(-1), 0);
  await act(async () => list.unmount());
});
