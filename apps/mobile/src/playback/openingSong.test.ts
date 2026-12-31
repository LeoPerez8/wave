import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";
import { openingPillId } from "./openingPill.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const store = <A>(value: A) => {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next: A) => {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
};

const app = {
  playback: store<{ item: object | null }>({ item: null }),
  stored: new Map<string, string>(),
};
Object.assign(globalThis, { __openingSong: app });

let opens = 0;
/** Opens Wave anew, last left with a queue or without. */
const open = async (leftQueued: boolean, active = true) => {
  app.playback.set({ item: null });
  app.stored.clear();
  if (leftQueued) app.stored.set("playback.leftQueued", "1");
  const [{ useOpeningSong, followQueueForOpening }, { useMiniPlayerArrival }] = await loadWithStubs<
    [typeof import("./openingSong.ts"), typeof import("./miniPlayerArrival.ts")]
  >(
    [
      `${import.meta.resolve("./openingSong.ts")}?open=${opens++}`,
      import.meta.resolve("./miniPlayerArrival.ts"),
    ],
    {
      ...nativeStubs(),
      "react-native-worklets": stubModule(
        `export const scheduleOnRN = (work, ...args) => work(...args);`,
      ),
      "./Player": stubModule(`export const playbackState = globalThis.__openingSong.playback;`),
      "expo-sqlite/kv-store": stubModule(`
        const { stored } = globalThis.__openingSong;
        export const Storage = {
          getItemSync: (key) => stored.get(key) ?? null,
          setItemSync: (key, value) => stored.set(key, value),
          removeItemSync: (key) => stored.delete(key),
        };
      `),
    },
  );
  const queue = store<{ entries: readonly unknown[] }>({ entries: [] });
  const pill = { song: "", present: false, contents: 0, rise: 0 };
  function Pill({ active }: { active: boolean }): ReactElement | null {
    const song = useOpeningSong();
    const { present, contents, style } = useMiniPlayerArrival({
      loaded: song === "loaded",
      awaited: song === "awaited",
      active,
      height: 56,
    });
    // Read as the UI thread would, whenever asked.
    Object.defineProperties(pill, {
      contents: { get: () => contents.get(), configurable: true },
      rise: { get: () => (style as unknown as { opacity: number }).opacity, configurable: true },
    });
    Object.assign(pill, { song, present });
    return null;
  }
  let tree!: ReactTestRenderer;
  resetTimedAnimations();
  await act(() => {
    tree = create(createElement(Pill, { active }));
  });
  return {
    pill,
    queue,
    settle: () => act(() => void followQueueForOpening(queue)),
    load: (item: object | null) => act(() => app.playback.set({ item })),
    sunk: () =>
      act(() =>
        (globalThis as unknown as { __waveTimingDone: (done: boolean) => void }).__waveTimingDone(
          true,
        ),
      ),
    close: () => act(() => tree.unmount()),
  };
};

test("left with a queue, the mini player is in its place from the first frame, empty until its song loads", async () => {
  const wave = await open(true);
  try {
    assert.deepEqual([wave.pill.song, wave.pill.present], ["awaited", true]);
    assert.deepEqual([wave.pill.rise, wave.pill.contents], [1, 0]);
    assert.equal(timedAnimations(), 0, "it doesn't rise: the opening lands on it");
    wave.queue.set({ entries: [{}] });
    await wave.settle();
    assert.equal(wave.pill.song, "awaited", "the queue is back, its song isn't yet");
    await wave.load({});
    assert.deepEqual([wave.pill.song, wave.pill.contents], ["loaded", 1]);
    assert.equal(timedAnimations(), 1, "only the song fades in");
    // The song leaving later is no wait: the pill goes with it.
    await wave.load(null);
    assert.equal(wave.pill.song, "none");
  } finally {
    await wave.close();
  }
});

test("a queue that doesn't come back lets the empty pill sink, and a later song shows", async () => {
  const wave = await open(true);
  try {
    await wave.settle();
    assert.equal(wave.pill.song, "none");
    await wave.sunk();
    assert.equal(wave.pill.present, false);
    await wave.load({});
    assert.deepEqual([wave.pill.present, wave.pill.contents], [true, 1]);
  } finally {
    await wave.close();
  }
});

test("with nothing queued, or animations removed, there is no mini player until a song loads", async () => {
  for (const [queued, active] of [
    [false, true],
    [true, false],
  ] as const) {
    const wave = await open(queued, active);
    try {
      assert.equal(wave.pill.present, false);
      await wave.load({});
      assert.deepEqual([wave.pill.present, wave.pill.contents], [true, 1]);
    } finally {
      await wave.close();
    }
  }
});

test("a restore that never ends doesn't hold the empty pill", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const wave = await open(true);
  try {
    await act(() => t.mock.timers.tick(5_000));
    assert.equal(wave.pill.song, "none");
  } finally {
    await wave.close();
  }
});

test("the next opening knows whether a queue was left", async () => {
  const wave = await open(false);
  try {
    await wave.settle();
    wave.queue.set({ entries: [{}] });
    assert.equal(app.stored.get("playback.leftQueued"), "1");
    wave.queue.set({ entries: [] });
    assert.equal(app.stored.has("playback.leftQueued"), false);
  } finally {
    await wave.close();
  }
});

test("the pill's id carries plain colours, which OpeningPill.kt reads", () => {
  assert.equal(openingPillId("#eff4f6", "#121B1D"), "opening-pill:#eff4f6:#121B1D");
  assert.equal(openingPillId("#eff4f6", "rgba(0, 0, 0, 0.5)"), undefined);
});
