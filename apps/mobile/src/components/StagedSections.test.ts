import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useLayoutEffect, useState, type ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { createFingerDown } from "../lib/fingerDown.ts";
import { createStageHold, STAGE_REST_MS } from "../lib/stageHold.ts";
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

const SECTIONS = 12;

/**
 * Home's shape: 12 sections of 100 dp in a 250 dp screen, held by a finger or a scroll. A sibling
 * takes urgent updates, as a pressed control does.
 */
const heldPage = () => {
  const clock = frames();
  let timers: { ms: number; run: () => void }[] = [];
  let now = 0;
  const schedule = (ms: number, run: () => void) => {
    const timer = { ms, run };
    timers.push(timer);
    return () => {
      timers = timers.filter((other) => other !== timer);
    };
  };
  const finger = createFingerDown({ takeoverMs: 3000, schedule });
  const hold = createStageHold({ finger, now: () => now, schedule });
  const rendered: string[] = [];
  let press!: (value: number) => void;
  const Section = ({ id }: { id: number }) => {
    rendered.push(`section ${id}`);
    return createElement("text", null, id);
  };
  const Control = () => {
    const [pressed, setPressed] = useState(0);
    useLayoutEffect(() => {
      press = setPressed;
    }, []);
    rendered.push(`control ${pressed}`);
    return null;
  };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(
        "page",
        null,
        createElement(
          StagedSections,
          { name: "HomeSections", estimate: 100, topDown: true, hold } as ComponentProps<
            typeof StagedSections
          >,
          ...Array.from({ length: SECTIONS }, (_, id) => createElement(Section, { key: id, id })),
        ),
        createElement(Control),
      ),
    );
  });
  const order = () => renderer.root.findAllByType("text").map((node) => node.props.children);
  return {
    clock,
    finger,
    rendered,
    press: (value: number) => press(value),
    order,
    mounted: () => order().length,
    reserved: () =>
      renderer.root
        .findAllByType("view" as never)
        .reduce((sum, v) => sum + v.props.style.height, 0),
    drain: () => {
      for (let i = 0; i < 50 && clock.pending() > 0; i++) clock.next();
    },
    scroll: (y: number) =>
      act(() =>
        hold.onScroll({
          nativeEvent: {
            contentOffset: { y },
            contentSize: { height: SECTIONS * 100 },
            layoutMeasurement: { height: 250 },
          },
        }),
      ),
    elapse: (ms: number) => {
      now += ms;
      const due = timers;
      timers = [];
      act(() => due.forEach(({ run }) => run()));
    },
    close: () => {
      act(() => renderer.unmount());
      clock.restore();
    },
  };
};

const WHOLE = Array.from({ length: SECTIONS }, (_, id) => id);

test("a press in the same frame renders before the next lower section does", () => {
  const page = heldPage();
  const request = globalThis.requestAnimationFrame;
  try {
    page.rendered.length = 0;
    // The press lands in the frame that stages the section, right after it asked.
    request(() => page.press(1));
    page.clock.next();
    assert.deepEqual(page.rendered, ["control 1", "section 3"]);
  } finally {
    page.close();
  }
});

test("under a finger only the sections near the screen mount, and the rest arrive as it lifts", () => {
  const page = heldPage();
  try {
    assert.equal(page.mounted(), 3);
    act(() => page.finger.started());
    page.drain();
    // The screen ends at 250 dp and "near" reaches 187.5 dp past it: the one at 400 is the last.
    assert.equal(page.mounted(), 5);
    assert.equal(page.reserved(), 700, "the room of those waiting is kept");
    assert.equal(page.clock.pending(), 0, "it waits without asking for frames");
    act(() => page.finger.ended());
    page.drain();
    assert.deepEqual(page.order(), WHOLE);
    assert.equal(page.reserved(), 0);
  } finally {
    page.close();
  }
});

test("a scroll brings in what it nears, in order, and the rest once it stops", () => {
  const page = heldPage();
  try {
    page.scroll(0);
    page.drain();
    assert.equal(page.mounted(), 5);
    page.scroll(300);
    page.drain();
    assert.equal(page.mounted(), 8);
    page.elapse(STAGE_REST_MS);
    page.drain();
    assert.deepEqual(page.order(), WHOLE);
  } finally {
    page.close();
  }
});

test("every section arrives after a cancelled touch, and after Wave left under a finger", () => {
  for (const end of ["cancelled", "background"] as const) {
    const page = heldPage();
    try {
      act(() => page.finger.started());
      if (end === "cancelled") act(() => page.finger.takenOver());
      page.drain();
      assert.ok(page.mounted() < SECTIONS);
      // Gone to the background, Wave ends the touch itself (`backgroundWork`).
      if (end === "background") act(() => page.finger.ended());
      else page.elapse(3000);
      page.drain();
      assert.deepEqual(page.order(), WHOLE, end);
    } finally {
      page.close();
    }
  }
});

test("a finger that lands between the frame's request and the frame still holds it", () => {
  const page = heldPage();
  try {
    page.clock.next();
    page.clock.next();
    assert.equal(page.mounted(), 5);
    assert.equal(page.clock.pending(), 1);
    act(() => page.finger.started());
    page.clock.next();
    assert.equal(page.mounted(), 5);
    act(() => page.finger.ended());
    page.clock.next();
    assert.equal(page.mounted(), 6);
  } finally {
    page.close();
  }
});
