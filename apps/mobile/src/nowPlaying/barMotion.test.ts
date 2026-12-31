import assert from "node:assert/strict";
import { afterEach, test, type TestContext } from "node:test";
import type { NetworkSignal, ProgressBarShape } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Shared<T> {
  get: () => T;
  set: (next: T) => void;
}
const shared = <T>(value: T): Shared<T> => ({
  get: () => value,
  set: (next) => {
    value = next;
  },
});
const entries = ["a", "b", "c"].map((key) => ({ key, trackId: key }));
const phone = {
  frames: [] as ((timestamp: number) => void)[],
  mappers: new Set<() => void>(),
  now: 1000,
  position: shared(0),
  live: shared(true),
  queue: makeExternalStore({ entries, index: 0, repeat: "off" }),
  playback: makeExternalStore({ item: { id: "a" } }),
  seeks: makeExternalStore({ sequence: 0, positionMs: 0, source: null as string | null }),
};
Object.assign(globalThis, {
  __waveBar: phone,
  requestAnimationFrame: (callback: (timestamp: number) => void) => phone.frames.push(callback),
});

const react = JSON.stringify(import.meta.resolve("react"));
const [{ NONE, useBarMotion }] = await loadWithStubs<[typeof import("./barMotion.ts")]>(
  [import.meta.resolve("./barMotion.ts")],
  {
    // Mappers run once a frame, so what a worklet reads from one is what was last drawn.
    "react-native-reanimated": stubModule(`
      import { useEffect, useState } from ${react};
      const phone = globalThis.__waveBar;
      const box = value => ({ get: () => value, set: next => { value = next; } });
      export const useSharedValue = initial => useState(() => box(initial))[0];
      const useMapper = run => useEffect(() => {
        phone.mappers.add(run);
        return () => { phone.mappers.delete(run); };
      }, []);
      export const useDerivedValue = read => {
        const [value] = useState(() => box(read()));
        useMapper(() => value.set(read()));
        return value;
      };
      export const useAnimatedReaction = (prepare, react) => {
        const [before] = useState(() => box(null));
        useMapper(() => {
          const next = prepare();
          if (Object.is(next, before.get())) return;
          react(next, before.get());
          before.set(next);
        });
      };
    `),
    "react-native-worklets": stubModule(`
      export const scheduleOnRN = (fn, ...args) => fn(...args);
      export const scheduleOnUI = (fn, ...args) => fn(...args);
    `),
    "@/motion/motionDuration": stubModule(`
      export const layoutDuration = ms => ms;
      export const useReducedMotion = () => false;
    `),
    "@/playback/Player": stubModule("export const playbackState = globalThis.__waveBar.playback;"),
    "@/playback/Queue": stubModule("export const queueState = globalThis.__waveBar.queue;"),
    "@/playback/seekSignal": stubModule("export const seekSignal = globalThis.__waveBar.seeks;"),
    [import.meta.resolve("./playhead.ts")]: stubModule(`
      export const playhead = { positionMs: globalThis.__waveBar.position, live: globalThis.__waveBar.live };
    `),
    "./playhead": stubModule(`
      export const playhead = { positionMs: globalThis.__waveBar.position, live: globalThis.__waveBar.live };
    `),
  },
);

let mounted: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(() => mounted?.unmount());
  mounted = undefined;
});

const LENGTH = 200_000;

/** A bar 200 dp long on a song of 200 s, so a second is a dp. */
const mountBar = async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  phone.frames.length = 0;
  phone.position.set(100_000);
  phone.live.set(true);
  phone.queue.set({ entries, index: 0, repeat: "off" });
  phone.playback.set({ item: { id: "a" } });
  const scrub = shared(NONE);
  const released = shared(NONE);
  let props: { playing: boolean; signal: NetworkSignal } = { playing: true, signal: "playing" };
  let bar!: ReturnType<typeof useBarMotion>;
  function Bar() {
    const moving = useBarMotion({
      width: 200,
      durationMs: LENGTH,
      ...props,
      scrub: scrub as never,
      released: released as never,
    });
    useLayoutEffect(() => {
      bar = moving;
    });
    return null;
  }
  await act(() => {
    mounted = create(createElement(Bar));
  });
  /** Draws [ms] of frames; how many of them the bar's own loop ran. */
  const run = (ms: number, each?: (shape: ProgressBarShape) => void): number => {
    let stepped = 0;
    for (const end = phone.now + ms; phone.now < end;) {
      phone.now += 1000 / 60;
      const due = phone.frames.splice(0);
      stepped += due.length;
      for (const callback of due) callback(phone.now);
      for (const mapper of phone.mappers) mapper();
      each?.(bar.shape.get());
    }
    return stepped;
  };
  run(100);
  return {
    run,
    scrub,
    bar,
    shape: () => bar.shape.get(),
    set: (next: Partial<typeof props>) =>
      act(() => {
        props = { ...props, ...next };
        mounted!.update(createElement(Bar));
      }),
  };
};

test("a playing song at rest runs no frame of the bar's own", async (t) => {
  const { run, shape } = await mountBar(t);
  assert.equal(run(500), 0);
  phone.position.set(101_000);
  assert.equal(run(500), 0);
  assert.equal(shape().join, 101, "the dot follows the playhead by itself");
});

test("a finger wakes the bar, one loop at a time, and it sleeps once settled", async (t) => {
  const { run, scrub, bar } = await mountBar(t);
  scrub.set(120_000);
  bar.wake();
  bar.wake();
  assert.ok(run(100) <= 7);
  scrub.set(NONE);
  bar.wake();
  assert.ok(run(1500) < 80);
  assert.equal(run(200), 0);
});

test("Next leaves from where the dot was drawn, though the player is still on the last song", async (t) => {
  const { run, shape } = await mountBar(t);
  phone.queue.set({ entries, index: 1, repeat: "off" });
  let last = 100;
  run(150, ({ join }) => {
    assert.ok(join >= last);
    last = join;
  });
  phone.position.set(0);
  phone.playback.set({ item: { id: "b" } });
  run(1200);
  assert.equal(shape().join, 0);
  assert.equal(run(200), 0);
});

test("a song that ends, or loops, passes the end instead of jumping back", async (t) => {
  for (const moves of [() => phone.playback.set({ item: { id: "b" } }), () => {}]) {
    const { run } = await mountBar(t);
    phone.position.set(LENGTH - 100);
    run(50);
    phone.position.set(10);
    moves();
    run(50, ({ join, dotRadius }) => assert.ok(join > 199 || dotRadius < 0.5));
    let sent = false;
    run(600, ({ packet }) => {
      sent ||= packet !== null;
    });
    assert.ok(sent);
    await act(() => mounted?.unmount());
    t.mock.timers.reset();
  }
});

test("a deleted file's stream leaves the dot in place while the player loads it", async (t) => {
  const { run } = await mountBar(t);
  const swapped = [{ key: "z", trackId: "yt:a" }, ...entries.slice(1)];
  phone.queue.set({ entries: swapped, index: 0, repeat: "off" });
  run(30);
  phone.position.set(0);
  phone.playback.set({ item: { id: "z" } });
  run(300, ({ join, packet }) => {
    assert.equal(join, 100);
    assert.equal(packet, null);
  });
  phone.position.set(100_000);
  run(1500, ({ join }) => assert.equal(join, 100));
  assert.equal(run(200), 0);
});

test("a restart by Previous brings the dot back", async (t) => {
  const { run, shape } = await mountBar(t);
  phone.seeks.set({ sequence: 1, positionMs: 0, source: "previousRestart" });
  run(40);
  assert.ok(shape().join < 100 && shape().join > 40 && shape().packet !== null);
  phone.position.set(0);
  run(400);
  assert.equal(shape().join, 0);
});

test("Previous or a lyric in a song's last moments brings the dot back, not off the end", async (t) => {
  for (const [source, to] of [
    ["previousRestart", 0],
    ["lyric", 1000],
  ] as const) {
    const { run, shape } = await mountBar(t);
    phone.position.set(LENGTH - 100);
    run(50);
    phone.seeks.set({ sequence: 1, positionMs: to, source });
    phone.position.set(to);
    let last = 200;
    run(600, ({ join, packet }) => {
      assert.ok(join <= last, `${source}: ${join} after ${last}`);
      assert.ok(packet === null || source === "previousRestart");
      last = join;
    });
    assert.equal(shape().join, to / 1000);
    await act(() => mounted?.unmount());
    t.mock.timers.reset();
  }
});

test("a song sought to its last moments still passes the end as it loops", async (t) => {
  const { run } = await mountBar(t);
  phone.seeks.set({ sequence: 1, positionMs: LENGTH - 1000, source: "lyric" });
  phone.position.set(LENGTH - 1000);
  run(900);
  phone.position.set(10);
  run(50, ({ join, dotRadius }) => assert.ok(join > 198 || dotRadius < 0.5));
});

test("between two calls of a waiting song the bar sleeps, and a timer wakes it", async (t) => {
  const { run, shape, set } = await mountBar(t);
  await set({ signal: "offline" });
  run(1700);
  assert.equal(shape().packet, null);
  assert.equal(run(300), 0);
  phone.now += 500;
  t.mock.timers.tick(2400);
  run(100);
  assert.ok(shape().packet !== null);
});

test("out of sight nothing travels and no frame runs, waiting or not", async (t) => {
  const { run, set } = await mountBar(t);
  phone.live.set(false);
  run(50);
  await set({ signal: "slow" });
  phone.queue.set({ entries, index: 1, repeat: "off" });
  run(1200);
  assert.equal(run(500), 0);
});
