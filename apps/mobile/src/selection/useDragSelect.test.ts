import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect, useMemo, useRef } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { selectionOf, type Selection } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Drag-select's lift while JS is behind (#2606): the gesture and its final row
// must be handled on the UI thread before the blocked JS queue catches up.

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
});

const ROW = 56;
const HEIGHT = 600;
const ROWS = Array.from({ length: 50 }, (_, index) => `row-${index}`);

interface FrameHandle {
  active: boolean;
  callback?: (frame: { timestamp: number; timeSincePreviousFrame: number }) => void;
  setActive(active: boolean): void;
}

interface Harness {
  pan: Record<string, ((event?: unknown) => void) | boolean | undefined> | null;
  frame: FrameHandle | null;
  queue: (() => void)[];
  scrollTo: number[];
  selection: Selection<string>;
  ended: boolean;
  scroll: number;
  listState: {
    scroll: number;
    contentLength: number;
    scrollLength: number;
    positionAtIndex(index: number): number;
  };
  drag?: {
    onLayout: (event: { nativeEvent: { layout: { height: number } } }) => void;
  };
}

const harness: Harness = {
  pan: null,
  frame: null,
  queue: [],
  scrollTo: [],
  selection: selectionOf<string>([]),
  ended: false,
  scroll: 0,
  listState: {
    scroll: 0,
    contentLength: ROWS.length * ROW,
    scrollLength: HEIGHT,
    positionAtIndex: (index) => index * ROW,
  },
};
Object.assign(globalThis, { __dragSelectHarness: harness });

const react = JSON.stringify(import.meta.resolve("react"));
const [{ useDragSelect }] = await loadWithStubs<[typeof import("./useDragSelect.ts")]>(
  [import.meta.resolve("./useDragSelect.ts")],
  {
    ...nativeStubs(),
    "react-native-gesture-handler": stubModule(`
      export const usePanGesture = config => (globalThis.__dragSelectHarness.pan = config);
    `),
    "react-native-reanimated": stubModule(`
      import { useState } from ${react};
      export const useSharedValue = initial => useState(() => {
        let value = initial;
        return { get: () => value, set: next => { value = next; } };
      })[0];
      export const useFrameCallback = (callback, autostart) => {
        const [handle] = useState(() => {
          const frame = {
            active: autostart,
            callback,
            setActive(active) { frame.active = active; },
          };
          globalThis.__dragSelectHarness.frame = frame;
          return frame;
        });
        handle.callback = callback;
        return handle;
      };
      export const scrollTo = (_ref, _x, y) => globalThis.__dragSelectHarness.scrollTo.push(y);
    `),
    "react-native-worklets": stubModule(`
      export const scheduleOnRN = (run, ...args) => {
        globalThis.__dragSelectHarness.queue.push(() => run(...args));
      };
    `),
  },
);

const resetHarness = () => {
  harness.pan = null;
  harness.frame = null;
  harness.queue = [];
  harness.scrollTo = [];
  harness.selection = selectionOf<string>([]);
  harness.ended = false;
  harness.scroll = 0;
  harness.listState.scroll = 0;
};

function Example() {
  const selection = useMemo(
    () => ({
      selecting: true,
      set: (next: Selection<string>, ending?: boolean) => {
        harness.selection = next;
        if (ending === true) harness.ended = true;
      },
    }),
    [],
  );
  const list = useRef({ getState: () => harness.listState }) as unknown as Parameters<
    typeof useDragSelect<string>
  >[0]["list"];
  const scroll = useMemo(
    () => ({
      scrollRef: {},
      scroll: {
        get: () => harness.scroll,
        set: (next: number) => {
          harness.scroll = next;
          harness.listState.scroll = next;
        },
      },
    }),
    [],
  ) as unknown as Parameters<typeof useDragSelect<string>>[0]["scroll"];
  const drag = useDragSelect({
    list,
    data: ROWS,
    keyOf: (row) => row,
    selection,
    scroll,
  });
  useEffect(() => {
    harness.drag = drag;
  }, [drag]);
  return null;
}

let tree: ReactTestRenderer | undefined;

const mount = async () => {
  resetHarness();
  await act(() => {
    tree = create(createElement(Example));
  });
  await act(() => harness.drag!.onLayout({ nativeEvent: { layout: { height: HEIGHT } } }));
  assert.ok(harness.pan, "the drag-select installed its pan gesture");
  return harness.pan;
};

const drain = () => {
  while (harness.queue.length > 0) harness.queue.shift()!();
};

const frameAt = (timestamp: number) =>
  harness.frame!.callback!({ timestamp, timeSincePreviousFrame: 100 });

const rowUnderFinger = (y: number) =>
  Math.min(ROWS.length - 1, Math.floor((harness.scroll + y) / ROW));

test("a lift stops the edge scroll on the UI thread and includes the final row", async () => {
  const pan = await mount();
  let jsBlocked = false;
  const deliver = (name: string, event?: unknown) => {
    const callback = pan[name];
    if (typeof callback !== "function") return;
    // With runOnJS, a busy JS thread delays the gesture callback too.
    if (pan.runOnJS === true && jsBlocked) harness.queue.push(() => callback(event));
    else callback(event);
  };

  await act(() => {
    deliver("onBegin", {});
    deliver("onActivate", { y: 30, translationY: 0 });
    drain();
  });
  assert.equal(harness.frame?.active, true);
  assert.equal(harness.ended, false);

  // Move the finger into the bottom edge zone, then block JS.
  await act(() => {
    deliver("onUpdate", { y: 580 });
    jsBlocked = true;
  });

  let timestamp = 1000;
  for (let index = 0; index < 8; index += 1) {
    frameAt(timestamp);
    timestamp += 100;
  }
  assert.ok(harness.scrollTo.length > 0, "the edge scroll ran on the UI thread");
  const moved = harness.scrollTo.length;
  const finalRow = rowUnderFinger(580);

  // The finger lifts while the JS queue is still blocked.
  await act(() => deliver("onFinalize", { canceled: false }));
  for (let index = 0; index < 3; index += 1) {
    frameAt(timestamp);
    timestamp += 100;
  }
  assert.equal(harness.scrollTo.length, moved, "no frame scrolls after the lift before JS runs");

  // Pending JS still runs; the last move at the lift checks the final row.
  await act(() => drain());
  assert.equal(harness.ended, true);
  assert.ok(
    harness.selection.keys.has(`row-${finalRow}`),
    `the row under the finger at the lift (${finalRow}) is checked`,
  );
  await act(() => tree?.unmount());
});

test("a cancelled drag still stops scrolling and ends cleanly", async () => {
  const pan = await mount();
  let jsBlocked = false;
  const deliver = (name: string, event?: unknown) => {
    const callback = pan[name];
    if (typeof callback !== "function") return;
    if (pan.runOnJS === true && jsBlocked) harness.queue.push(() => callback(event));
    else callback(event);
  };

  await act(() => {
    deliver("onBegin", {});
    deliver("onActivate", { y: 30, translationY: 0 });
    drain();
  });
  await act(() => {
    deliver("onUpdate", { y: 580 });
    jsBlocked = true;
  });

  let timestamp = 1000;
  frameAt(timestamp);
  timestamp += 100;
  assert.ok(harness.scrollTo.length > 0);
  const moved = harness.scrollTo.length;

  await act(() => deliver("onFinalize", { canceled: true }));
  frameAt(timestamp);
  assert.equal(harness.scrollTo.length, moved);

  await act(() => drain());
  assert.equal(harness.ended, true);
  assert.equal(harness.frame?.active, false);
  await act(() => tree?.unmount());
});
