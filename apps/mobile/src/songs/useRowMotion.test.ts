import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

import type { RowMotion } from "./useRowMotion.tsx";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./useRowMotion.tsx");
const phone = globalThis as { waveStill?: boolean };
const [{ useRowMotion }] = await loadWithStubs<[typeof import("./useRowMotion.tsx")]>([url], {
  ...nativeStubs(),
  ...stubImports([url], /^(react$|@wave\/core|\.\/rowChange|react-native-reanimated)/, {
    "@/lib/screenSight": { useScreenSight: "() => ({ visible: () => true })" },
    "@/motion/motionDuration": {
      useReducedMotion: "() => globalThis.waveStill === true",
      motionDuration: "(ms) => ms",
      timingConfig: "(duration) => ({ duration })",
    },
    "@/motion/MotionSlot": { enterContent: '() => "enters"' },
    "@/motion/rowTransition": { rowTransition: '() => "slides"' },
  }),
});

const listOf = (still: boolean, motion: RowMotion | undefined) => {
  phone.waveStill = still;
  const mounts: string[] = [];
  function Row({ id }: { id: string }) {
    useEffect(() => void mounts.push(id), [id]);
    return null;
  }
  function List({ rows, motion }: { rows: readonly string[]; motion: RowMotion | undefined }) {
    const moves = useRowMotion(rows, (row) => row, motion);
    return rows.map((id) =>
      createElement(
        "cell",
        { key: id, slide: moves.slide },
        moves.wrap(createElement(Row, { id }), id) as ReactNode,
      ),
    );
  }
  let view: ReactTestRenderer | undefined;
  const show = (rows: readonly string[], next = motion) =>
    act(() => {
      const list = createElement(List, { rows, motion: next });
      if (view) view.update(list);
      else view = create(list);
    });
  return {
    show,
    mounts,
    slides: () => view!.root.findAll((node) => node.props.slide)[0]?.props.slide({}) === "slides",
    entering: () =>
      view!.root.findAll((node) => node.type === "view" && node.props.entering).length,
    leave: () => act(() => view!.unmount()),
  };
};

test("only the song that comes in enters, while the others make room", () => {
  const list = listOf(false, { sort: "title" });
  list.show(["a", "c"]);
  assert.equal(list.slides(), false, "a list that opens is simply there");
  list.show(["a", "b", "c"]);
  assert.deepEqual(list.mounts, ["a", "c", "b"]);
  assert.equal(list.entering(), 1);
  assert.equal(list.slides(), true);
  list.leave();
});

test("a sort during a slide ends it, and the rows fade where they now are", () => {
  const list = listOf(false, { sort: "title" });
  list.show(["a", "c"]);
  list.show(["a", "b", "c"]);
  list.show(["c", "b", "a"], { sort: "artist" });
  assert.equal(list.slides(), false);
  assert.equal(list.entering(), 0);
  list.leave();
});

test("with Remove animations rows change at once", () => {
  const list = listOf(true, { sort: "title" });
  list.show(["a", "c"]);
  list.show(["a", "b", "c"]);
  assert.equal(list.slides(), false);
  assert.equal(list.entering(), 0);
  list.leave();
});

test("a list that follows no change keeps its rows bare", () => {
  const list = listOf(false, undefined);
  list.show(["a", "c"]);
  list.show(["a", "b", "c"]);
  assert.equal(list.slides(), false);
  assert.equal(list.entering(), 0);
  list.leave();
});

test("a list that keeps the reader's place slides only for changes below its first row in sight", () => {
  const list = listOf(false, { anchor: () => "c" });
  list.show(["a", "b", "c", "d", "e"]);
  list.show(["a", "c", "d", "e"]);
  assert.equal(list.slides(), false);
  list.show(["a", "c", "e"]);
  assert.equal(list.slides(), true);
  list.leave();
});
