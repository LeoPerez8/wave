import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement, useEffect } from "react";
import { act, create } from "react-test-renderer";

import type { KeptListening } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HARNESS = "__listeningNowStoreTest";
const shared = `globalThis.${HARNESS}`;
const harness = {
  account: "ana@example.com" as string | null,
  /** Home's focus, as `useFocusEffect` was given it. */
  focus: null as (() => (() => void) | void) | null,
  /** Whether Home is in sight (focused, the app in front), and who follows it. */
  visible: true,
  sightListeners: new Set<(visible: boolean) => void>(),
  /** The reads of `GET /v1/listening` not answered yet. */
  reads: [] as ((answer: unknown) => void)[],
};
Object.assign(globalThis, { [HARNESS]: harness });

const [{ useListeningNow }] = await loadWithStubs<[typeof import("./listeningNowStore.ts")]>(
  [import.meta.resolve("./listeningNowStore.ts")],
  {
    ...nativeStubs(),
    "expo-router": stubModule(
      `export const useFocusEffect = (focus) => { ${shared}.focus = focus; };`,
    ),
    "@/lib/screenSight": stubModule(
      `const sight = {
         visible: () => ${shared}.visible,
         subscribe: (listener) => {
           ${shared}.sightListeners.add(listener);
           return () => ${shared}.sightListeners.delete(listener);
         },
       };
       export const useScreenSight = () => sight;`,
    ),
    "@/sync/waveSignedIn": stubModule(
      `export const waveSignedInNow = () => ${shared}.account !== null;
       export const waveAccountNow = () => ${shared}.account;
       export const subscribeWaveSignedIn = () => () => {};`,
    ),
    "@/sync/collaborations": stubModule(
      `export const orbits = {
         listening: () => new Promise((resolve) => { ${shared}.reads.push(resolve); }),
       };`,
    ),
  },
);

const SERVED = { now: 5_000, listening: [] };

const setSight = (visible: boolean): void => {
  harness.visible = visible;
  for (const listener of harness.sightListeners) listener(visible);
};

test("Home reads Listening now on focus and every 60 s in sight, never out of sight", async () => {
  mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_000_000 });
  const seen: { current: KeptListening | null } = { current: null };
  function Probe() {
    const value = useListeningNow();
    useEffect(() => {
      seen.current = value;
    });
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  act(() => {
    renderer = create(createElement(Probe));
  });
  const blur = harness.focus!();
  assert.equal(harness.reads.length, 1, "a read on focus");
  await act(async () => harness.reads.shift()!({ type: "done", value: SERVED }));
  assert.deepEqual(seen.current, { readAt: 1_000_000, served: SERVED });

  mock.timers.tick(30_000);
  assert.equal(harness.reads.length, 0, "not before 60 s");
  mock.timers.tick(30_000);
  assert.equal(harness.reads.length, 1, "60 s on, in sight");
  await act(async () => harness.reads.shift()!({ type: "failed", status: 500 }));
  assert.equal(seen.current, null, "a failed read shows nothing");

  setSight(false);
  mock.timers.tick(10 * 60_000);
  assert.equal(harness.reads.length, 0, "out of sight (the background), no reads");
  setSight(true);
  assert.equal(harness.reads.length, 1, "back in sight, a read at once");
  await act(async () => harness.reads.shift()!({ type: "done", value: SERVED }));

  if (typeof blur === "function") blur();
  mock.timers.tick(10 * 60_000);
  assert.equal(harness.reads.length, 0, "Home unfocused, no reads");
  act(() => renderer!.unmount());
  mock.timers.reset();
});

test("Home coming into focus reads at once, even a moment after a read, unless one goes on", async () => {
  mock.timers.enable({ apis: ["setInterval", "Date"], now: 5_000_000 });
  let renderer: ReturnType<typeof create> | undefined;
  function Probe() {
    useListeningNow();
    return null;
  }
  act(() => {
    renderer = create(createElement(Probe));
  });
  const first = harness.focus!();
  assert.equal(harness.reads.length, 1);
  const second = harness.focus!();
  assert.equal(harness.reads.length, 1, "a read goes on: no other");
  await act(async () => harness.reads.shift()!({ type: "failed", status: 500 }));
  for (const blur of [first, second]) if (typeof blur === "function") blur();

  mock.timers.tick(1_000);
  const third = harness.focus!();
  assert.equal(harness.reads.length, 1, "back into focus a second after a failed read");
  await act(async () => harness.reads.shift()!({ type: "done", value: SERVED }));
  if (typeof third === "function") third();

  mock.timers.tick(1_000);
  const fourth = harness.focus!();
  assert.equal(harness.reads.length, 1, "back into focus a second after a read");
  await act(async () => harness.reads.shift()!({ type: "done", value: SERVED }));
  if (typeof fourth === "function") fourth();
  act(() => renderer!.unmount());
  mock.timers.reset();
});
