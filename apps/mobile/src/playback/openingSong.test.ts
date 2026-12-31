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
  tracks: store<object>({}),
  stored: new Map<string, string>(),
};
Object.assign(globalThis, { __openingSong: app });

let opens = 0;
const LEFT = { id: "a", title: "Song a", artist: null, cover: "file:///a.jpg" };
const ITEM = { id: "a", title: "Song a", artist: null, artworkUri: "file:///a.jpg" };

/** Opens Wave anew, last left on a song or with no queue. */
const open = async (left: object | string | null, active = true) => {
  app.playback.set({ item: null });
  app.stored.clear();
  if (left !== null)
    app.stored.set("playback.leftSong", typeof left === "string" ? left : JSON.stringify(left));
  const [{ useOpeningSong, useAwaitedSong, followQueueForOpening }, { useMiniPlayerArrival }] =
    await loadWithStubs<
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
        "./playingThumbnail": stubModule(`
        const { tracks } = globalThis.__openingSong;
        export const subscribeQueueAndTracks = tracks.subscribe;
        export const playingStream = () => tracks.get().thumb ?? null;
        export const playingThumbnail = (thumb) => thumb ?? undefined;
      `),
        "@/settings/ytMusic": stubModule(`
        export const ytMusicEnabled = () => true, subscribeYtMusicEnabled = () => () => {};
      `),
        "expo-sqlite/kv-store": stubModule(`
        const { stored } = globalThis.__openingSong;
        export const Storage = {
          getItemSync: (key) => stored.get(key) ?? null,
          setItem: async (key, value) => void stored.set(key, value),
          removeItem: async (key) => void stored.delete(key),
        };
      `),
      },
    );
  const queue = store<{ entries: readonly unknown[] }>({ entries: [] });
  const pill = { song: "", title: "", present: false, rise: 0 };
  function Pill({ active }: { active: boolean }): ReactElement | null {
    const song = useOpeningSong();
    const title = useAwaitedSong()?.title ?? "";
    const { present, style } = useMiniPlayerArrival({
      loaded: song === "loaded",
      awaited: song === "awaited",
      active,
      height: 56,
    });
    // Read as the UI thread would, whenever asked.
    Object.defineProperties(pill, {
      rise: { get: () => (style as unknown as { opacity: number }).opacity, configurable: true },
    });
    Object.assign(pill, { song, title, present });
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

test("left on a song, the mini player shows it from the first frame until its queue is back", async () => {
  const wave = await open(LEFT);
  try {
    assert.deepEqual([wave.pill.song, wave.pill.title], ["awaited", "Song a"]);
    assert.deepEqual([wave.pill.present, wave.pill.rise], [true, 1]);
    wave.queue.set({ entries: [{}] });
    await wave.settle();
    assert.equal(wave.pill.song, "awaited", "the queue is back, its song isn't yet");
    await wave.load(ITEM);
    assert.deepEqual([wave.pill.song, wave.pill.title], ["loaded", ""]);
    assert.equal(timedAnimations(), 0, "it neither rises nor fades: the opening lands on it");
    // The song leaving later is no wait: the pill goes with it.
    await wave.load(null);
    assert.equal(wave.pill.song, "none");
  } finally {
    await wave.close();
  }
});

test("a queue that doesn't come back lets the pill sink, and a later song shows", async () => {
  const wave = await open(LEFT);
  try {
    await wave.settle();
    assert.equal(wave.pill.song, "none");
    await wave.sunk();
    assert.equal(wave.pill.present, false);
    await wave.load(ITEM);
    assert.equal(wave.pill.present, true);
  } finally {
    await wave.close();
  }
});

test("with no song kept, or one that can't be read, there is no mini player until a song loads", async () => {
  for (const left of [null, "1", "{", "{}"]) {
    const wave = await open(left);
    try {
      assert.equal(wave.pill.present, false);
      await wave.load(ITEM);
      assert.equal(wave.pill.present, true);
    } finally {
      await wave.close();
    }
  }
});

test("with animations removed, the song is there from the first frame too", async () => {
  const wave = await open(LEFT, false);
  try {
    assert.deepEqual([wave.pill.present, wave.pill.rise], [true, 1]);
  } finally {
    await wave.close();
  }
});

test("a restore that never ends doesn't hold the pill", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const wave = await open(LEFT);
  try {
    await act(() => t.mock.timers.tick(5_000));
    assert.equal(wave.pill.song, "none");
  } finally {
    await wave.close();
  }
});

test("the next opening knows the song the queue was left on, with the cover it got later", async () => {
  const wave = await open(null);
  const written = () => new Promise((resolve) => setTimeout(resolve, 5));
  const kept = () => JSON.parse(app.stored.get("playback.leftSong") ?? "null") as unknown;
  try {
    await wave.settle();
    wave.queue.set({ entries: [{}] });
    await wave.load({ ...ITEM, artworkUri: null });
    await written();
    assert.deepEqual(kept(), { ...LEFT, cover: null });
    app.tracks.set({ thumb: "file:///a.jpg" });
    await written();
    assert.deepEqual(kept(), LEFT);
    // Between two songs the player has none: the last one stays.
    await wave.load(null);
    await written();
    assert.deepEqual(kept(), LEFT);
    wave.queue.set({ entries: [] });
    await written();
    assert.equal(kept(), null);
  } finally {
    app.tracks.set({});
    await wave.close();
  }
});

test("the pill's id carries plain colours, which OpeningPill.kt reads", () => {
  assert.equal(openingPillId("#eff4f6", "#121B1D"), "opening-pill:#eff4f6:#121B1D");
  assert.equal(openingPillId("#eff4f6", "rgba(0, 0, 0, 0.5)"), undefined);
});
