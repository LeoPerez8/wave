import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const sight = {
  visible: () => shown,
  subscribe(listener: (shown: boolean) => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
let shown = true;
const listeners = new Set<(value: boolean) => void>();
Object.assign(globalThis, { __searchSight: sight });
const [{ useResultFrame }] = await loadWithStubs<[typeof import("./resultFrame.ts")]>(
  [import.meta.resolve("./resultFrame.ts")],
  {
    "@/lib/screenSight": stubModule(
      "export const useScreenSight = () => globalThis.__searchSight;",
    ),
  },
);

test("a new query is immediate, later answers share a frame and a hidden tab catches up once", () => {
  const frames = new Map<number, FrameRequestCallback>();
  const original = globalThis.requestAnimationFrame;
  const cancel = globalThis.cancelAnimationFrame;
  let id = 0;
  globalThis.requestAnimationFrame = (run) => {
    frames.set(++id, run);
    return id;
  };
  globalThis.cancelAnimationFrame = (handle) => {
    if (handle != null) frames.delete(handle);
  };
  const paint = () =>
    act(() => {
      const next = [...frames.values()];
      frames.clear();
      for (const run of next) run(0);
    });
  const changes: string[] = [];
  function Search({ answer }: { answer: { query: string; rows: string } }) {
    const current = useResultFrame(answer, answer.rows === "ranking");
    if (current.rows !== changes.at(-1)) changes.push(current.rows);
    return null;
  }
  let tree: ReactTestRenderer | undefined;
  const answer = (query: string, rows: string) =>
    act(() => {
      const element = createElement(Search, { answer: { query, rows } });
      if (tree) tree.update(element);
      else tree = create(element);
    });
  try {
    answer("a", "library");
    answer("a", "lyrics");
    answer("a", "lyrics + online");
    assert.equal(frames.size, 1);
    assert.deepEqual(changes, ["library"]);
    paint();
    assert.deepEqual(changes, ["library", "lyrics + online"]);
    answer("a", "ranking");
    paint();
    answer("ab", "ranking");
    paint();
    assert.deepEqual(changes, ["library", "lyrics + online"]);
    answer("a", "old");
    answer("ab", "new");
    paint();
    assert.deepEqual(changes, ["library", "lyrics + online", "new"]);
    shown = false;
    act(() => {
      for (const listener of listeners) listener(false);
    });
    answer("ab", "hidden");
    answer("ab", "latest");
    assert.equal(frames.size, 0);
    shown = true;
    act(() => {
      for (const listener of listeners) listener(true);
    });
    paint();
    assert.deepEqual(changes, ["library", "lyrics + online", "new", "latest"]);
    answer("ab", "late");
    act(() => tree?.unmount());
    assert.equal(frames.size, 0);
    assert.equal(listeners.size, 0);
  } finally {
    globalThis.requestAnimationFrame = original;
    globalThis.cancelAnimationFrame = cancel;
  }
});
