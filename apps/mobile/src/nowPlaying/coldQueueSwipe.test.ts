import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { createElement, useState } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

// A swipe to a Queue that isn't mounted writes one line, and its open counts from the lift too (#3449).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
type Worklet = (event?: object) => void;
const phone = {
  pan: {} as Record<"onActivate" | "onUpdate" | "onDeactivate", Worklet>,
  lines: [] as string[],
  lifts: [] as number[][],
  revision: 0,
  shown: true,
  useState,
};
Object.assign(globalThis, { __coldSwipe: phone });

const pagesUrl = import.meta.resolve("./ScreenPages.tsx");
const [{ ScreenPage, useScreenPages }] = await loadWithStubs<[typeof import("./ScreenPages.tsx")]>(
  [pagesUrl],
  stubImports([pagesUrl], /^(@wave\/core|@wave\/client\/externalStore|react|\.\/panelsTurned)$/, {
    "react-native": { useWindowDimensions: "() => ({ width: 400, height: 800 })" },
    "react-native-gesture-handler": {
      GestureDetector: "({ children }) => children",
      usePanGesture: "pan => ((globalThis.__coldSwipe.pan = pan), pan)",
    },
    "react-native-reanimated": {
      useReducedMotion: "() => true",
      useSharedValue: `first => globalThis.__coldSwipe.useState(() =>
        (value => ({ get: () => value, set: next => void (value = next) }))(first))[0]`,
    },
    "react-native-worklets": { scheduleOnRN: "(run, ...args) => run(...args)" },
    "@/native/NativeVisibilitySurface": {
      NativeVisibilitySurface: "({ children }) => children",
    },
    "@/log/appLog": {
      appLog: "(level, tag, line) => void globalThis.__coldSwipe.lines.push(`${tag} ${line}`)",
    },
    "@/lib/timing": {
      beginTiming: "() => 7",
      timingFingerLifted: "(...lift) => void globalThis.__coldSwipe.lifts.push(lift)",
    },
    "./sheet": {
      isNowPlayingShown: "() => globalThis.__coldSwipe.shown",
      onNowPlayingShownChange: "() => () => {}",
    },
    "./pageTurn": {
      createPageTurn: `() => ({
        position: { get: () => 0, set: () => {} },
        target: { get: () => "player", set: () => {} },
        begin: () => ++globalThis.__coldSwipe.revision,
        revision: { getDirty: () => globalThis.__coldSwipe.revision },
        release: () => {},
      })`,
    },
  }),
);

let clock = 0;
beforeEach(() => {
  clock = 1000;
  Object.assign(phone, { lines: [], lifts: [], shown: true });
  mock.method(performance, "now", () => clock);
});

/** Swipes the page of [screen] for 180 ms and lets go [translationX] away. */
const swipe = async (
  { prepared = false, screen = "player" as "player" | "queue" },
  translationX: number,
  before = () => {},
) => {
  const Pages = () => {
    const pages = useScreenPages(prepared);
    return createElement(ScreenPage, { screen, pages } as never);
  };
  let tree!: ReturnType<typeof create>;
  await act(() => void (tree = create(createElement(Pages))));
  await act(() => {
    phone.pan.onActivate();
    clock += 180;
    before();
    phone.pan.onDeactivate({ canceled: false, translationX, velocityX: 0 });
  });
  await act(() => tree.unmount());
};

test("a cold swipe that opens the Queue writes one line, and its step hears of the lift", async () => {
  await swipe({}, -300);
  assert.deepEqual(phone.lines, [
    "WaveTiming Cold Queue swipe: opened, lifted after 180 ms, heard 0 ms later",
  ]);
  assert.deepEqual(phone.lifts, [[7, 1180]]);
});

test("one that stays or is superseded says so", async () => {
  await swipe({}, -10);
  await swipe({}, -300, () => void phone.revision++);
  await swipe({}, -300, () => void (phone.shown = false));
  assert.deepEqual(
    phone.lines.map((line) => /swipe: (\w+)/.exec(line)?.[1]),
    ["stayed", "superseded", "superseded"],
  );
  assert.deepEqual(phone.lifts, []);
});

test("a swipe with the Queue ready writes nothing, nor does one back to the player", async () => {
  await swipe({ prepared: true }, -300);
  await swipe({ screen: "queue" }, 300);
  assert.deepEqual(phone.lines, []);
});
