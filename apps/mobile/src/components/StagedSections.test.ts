import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SPANS_KEY = "__waveStagedSpans";
const spans = (): string[] =>
  ((globalThis as unknown as Record<string, string[]>)[SPANS_KEY] ??= []);

const [{ StagedSections }] = await loadWithStubs<[typeof import("./StagedSections.tsx")]>(
  [import.meta.resolve("./StagedSections.tsx")],
  {
    "react-native": stubModule(`
      export const View = "view";
      export const useWindowDimensions = () => ({ width: 400, height: 250 });
    `),
    "./backgroundWork": stubModule(`
      export const renderRan = (name) => (globalThis.${SPANS_KEY} ??= []).push(name);
      export const shownAgain = (name) => (globalThis.${SPANS_KEY} ??= []).push("shown again " + name);
    `),
    "@/perf/perf": stubModule(`
      export const PERF_ENABLED = false;
      export const perfCommitCount = () => {};
      export const perfMark = () => {};
    `),
    "./timing": stubModule(`export const timingRoute = () => null;`),
  },
);

const frames = () => {
  let waiting: FrameRequestCallback[] = [];
  const original = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => waiting.push(callback);
  globalThis.cancelAnimationFrame = (id: number | null | undefined) => {
    if (id == null) return;
    waiting[id - 1] = () => {};
  };
  return {
    next: () => {
      const due = waiting;
      waiting = [];
      act(() => due.forEach((callback) => callback(0)));
    },
    pending: () => waiting.length,
    restore: () => {
      globalThis.requestAnimationFrame = original;
      globalThis.cancelAnimationFrame = originalCancel;
    },
  };
};

const page = (topDown: boolean) =>
  createElement(
    StagedSections,
    { name: "Settings rows", estimate: 100, topDown } as ComponentProps<typeof StagedSections>,
    ...Array.from({ length: 8 }, (_, index) => createElement("text", { key: index }, index)),
  );

for (const topDown of [false, true])
  test(`each frame a ${topDown ? "top-down" : "staged"} page mounts more in is a render named after it (#1558)`, () => {
    spans().length = 0;
    const clock = frames();
    let renderer: ReactTestRenderer | undefined;
    try {
      act(() => {
        renderer = create(page(topDown));
      });
      const mounted = () => renderer!.root.findAllByType("text").length;
      assert.deepEqual(spans(), ["Settings rows"], "the first frame's render is named");
      let frames = 0;
      while (clock.pending() > 0) {
        const before = { mounted: mounted(), spans: spans().length };
        clock.next();
        if (mounted() > before.mounted) {
          frames++;
          // No staged frame's render is left to "rendering untimed components".
          assert.ok(spans().length > before.spans, `frame ${frames}'s render is named`);
        }
      }
      assert.equal(mounted(), 8);
      assert.ok(frames >= 2, "the page took several frames");
      assert.ok(spans().every((name) => name === "Settings rows"));
    } finally {
      act(() => renderer?.unmount());
      clock.restore();
    }
  });
