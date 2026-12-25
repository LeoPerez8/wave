/**
 * Commands given as a song ends, or as a headset skips it (#2646): Wave's queue and the player end
 * on the same song whatever the order they reach each other in. The real queue, over a fake of
 * Media3's controller and player.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import {
  EMPTY_QUEUE,
  currentEntry,
  playerQueueWindow,
  unsearchedTrackId,
  upNext,
  upNextMove,
  type MagicSession,
  type QueueCommand,
} from "@wave/core";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import type { ItemTransitionEvent, NativeSyncStep } from "../native/wavePlayer.ts";
import { queueStubs } from "../perf/queueStubs.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

/** Numbers from [seed], the same ones every run (mulberry32). */
const seeded = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
};

type Reason = "auto" | "seek" | "playlist";

/** A list and the item it's on, as ExoPlayer and Media3's controller both edit them. */
class Playlist {
  keys: string[] = [];
  at = -1;
  ended = false;
  repeat = "off";
  /** Why the item last changed. */
  reason: Reason = "playlist";

  get current(): string | null {
    return this.keys[this.at] ?? null;
  }
  copy(from: Playlist): void {
    Object.assign(this, from, { keys: [...from.keys] });
  }
  go(at: number, reason: Reason): void {
    this.at = at;
    this.ended = false;
    this.reason = reason;
  }
  set(keys: readonly string[], at: number): void {
    this.keys = [...keys];
    this.go(keys.length === 0 ? -1 : at, "playlist");
  }
  insert(at: number, keys: readonly string[]): void {
    this.keys.splice(at, 0, ...keys);
    if (this.at >= at) this.at += keys.length;
  }
  /** Removing the current item goes on to the one after the range; with none, playback ends. */
  remove(from: number, to: number): void {
    const removed = this.at >= from && this.at < to;
    const after = this.keys.length > to ? from : this.repeat === "all" ? 0 : -1;
    this.keys.splice(from, to - from);
    if (removed) {
      this.go(this.keys.length === 0 ? -1 : Math.max(after, 0), "playlist");
      this.ended = after < 0;
    } else if (this.at >= to) this.at -= to - from;
  }
  /** The item after this one as Repeat has it: this one again, with Repeat One. */
  get next(): string | undefined {
    if (this.repeat === "one") return this.keys[this.at];
    return this.keys[this.at + 1] ?? (this.repeat === "all" ? this.keys[0] : undefined);
  }
  /** On to the next item: this one played through, or a headset skipped it. */
  advance(reason: Reason): void {
    if (this.at < 0 || this.ended) return;
    if (this.repeat === "one" && reason === "auto") return;
    if (this.at + 1 < this.keys.length) this.go(this.at + 1, reason);
    else if (this.repeat === "all") this.go(0, reason);
    else if (reason === "auto") this.ended = true;
  }
}

/**
 * `WavePlayerModule`, its controller and the session's player. The main thread and the way back to
 * JS are queues the test runs one task at a time. As in Media3, the controller shows a command's
 * outcome at once, sends it to the player, and takes the player's own state only when no command is
 * still on its way.
 */
class FakeNative {
  readonly main: (() => void)[] = [];
  readonly js: (() => void)[] = [];
  readonly player = new Playlist();
  readonly controller = new Playlist();
  private readonly listeners = new Map<string, Set<(event: never) => void>>();
  private onTheirWay = 0;
  private syncing = false;
  private lastCommand = 0;
  playWhenReady = false;
  /** The entry whose failure paused the player (`PlaybackService.stoppedEntry`). */
  private stoppedEntry: string | null = null;
  /** What loading the next song ahead came to: its audio, or a failure. Loading its entry again drops it. */
  private ahead: { readonly key: string; readonly plays: boolean } | null = null;

  private emit(name: string, event: unknown): void {
    this.js.push(() => {
      for (const listener of this.listeners.get(name) ?? []) listener(event as never);
    });
  }
  private change(edit: () => void): void {
    const before = this.controller.current;
    edit();
    const itemId = this.controller.current;
    if (itemId === before) return;
    const reason = this.syncing ? "sync" : this.controller.reason;
    this.emit("onItemTransition", {
      itemId,
      reason,
      commandNumber: this.lastCommand,
    } satisfies ItemTransitionEvent);
  }
  private report(): void {
    this.main.push(() => {
      if (this.onTheirWay === 0) this.change(() => this.controller.copy(this.player));
    });
  }
  private command(edit: (list: Playlist) => void): void {
    this.change(() => edit(this.controller));
    this.onTheirWay++;
    this.main.push(() => {
      edit(this.player);
      this.onTheirWay--;
      this.report();
    });
  }
  /** The player moves on by itself, or by a headset, a notification or a broken song. */
  moves(reason: "auto" | "seek"): void {
    if (!this.playWhenReady && reason === "auto") return;
    this.player.advance(reason);
    this.report();
  }
  private opens(key: string): boolean {
    return ytMusic.on || !songOf(key)!.startsWith("yt:");
  }
  /** The player loads its next song ahead. */
  loadsAhead(): void {
    const key = this.player.next;
    if (key !== undefined && this.ahead?.key !== key) this.ahead = { key, plays: this.opens(key) };
  }
  /** The song ends; the next one plays what was loaded ahead of it, or is opened now. */
  ends(): void {
    this.moves("auto");
    const key = this.player.current!;
    const plays = this.ahead?.key === key ? this.ahead.plays : this.opens(key);
    this.ahead = null;
    while (this.main.length > 0) this.main.shift()!();
    if (!plays) this.fails("ytDisabled");
  }
  /** The song the player is on won't stream: the service pauses. */
  fails(code: string): void {
    if (this.playWhenReady) this.stoppedEntry = this.player.current;
    this.playWhenReady = false;
    this.emit("onPlayerError", { itemId: this.controller.current, message: code, code });
  }
  /** [run] on the main thread, its answer back in JS after the events before it. */
  private call<A>(run: () => A): Promise<A> {
    return new Promise((resolve, reject) => {
      this.main.push(() => {
        try {
          const answer = run();
          this.js.push(() => resolve(answer));
        } catch (error) {
          this.js.push(() => reject(error as Error));
        }
      });
    });
  }
  /** `QueueSync.apply`. */
  private step(step: NativeSyncStep): void {
    const { keys = [], index = 0, at = 0, removeCount = 0 } = step;
    const shown = this.controller;
    if (this.ahead !== null && keys.includes(this.ahead.key)) this.ahead = null;
    switch (step.type) {
      case "clear":
        return this.command((list) => list.set([], -1));
      case "replace":
        return this.command((list) => list.set(keys, index));
      case "seek": {
        if (shown.current === step.key && step.positionMs === undefined) return;
        const to = shown.keys.indexOf(step.key!);
        if (to < 0) throw new Error(`Key ${step.key} isn't loaded`);
        return this.command((list) => list.go(to, "seek"));
      }
      case "edit":
        if (at + removeCount > shown.keys.length) throw new Error("The edit doesn't fit");
        if (keys.length > 0) this.command((list) => list.insert(at + removeCount, keys));
        if (removeCount > 0) this.command((list) => list.remove(at, at + removeCount));
    }
  }

  readonly api = {
    addListener: (name: string, listener: (event: never) => void) => {
      const own = this.listeners.get(name) ?? new Set();
      this.listeners.set(name, own.add(listener));
      return { remove: () => own.delete(listener) };
    },
    getState: () => this.call(() => null),
    getItemIds: () =>
      this.call(() => ({ keys: [...this.controller.keys], currentKey: this.controller.current })),
    savedQueue: async () => null,
    savedQueueSource: () => null,
    takeResumed: () => false,
    applySync: (
      steps: readonly NativeSyncStep[],
      _items: unknown,
      _cause: string,
      commandNumber: number,
    ) =>
      this.call(() => {
        this.lastCommand = commandNumber;
        this.syncing = true;
        try {
          for (const step of steps) this.step(step);
          return this.controller.current;
        } finally {
          this.syncing = false;
        }
      }),
    setRepeatMode: (mode: string) =>
      this.call(() =>
        this.command((list) => {
          list.repeat = mode;
          // The player lets go of what it loaded for a song no longer next.
          if (list === this.player && this.ahead?.key !== list.next) this.ahead = null;
        }),
      ),
    play: () => this.call(() => void (this.playWhenReady = true)),
    resumeReplaced: (failedKey: string) =>
      this.call(() => {
        if (this.stoppedEntry === failedKey) this.playWhenReady = true;
        this.stoppedEntry = null;
      }),
    pause: (searchCommand: number | null) =>
      this.call(() => {
        if (searchCommand !== null) this.lastCommand = searchCommand;
        this.playWhenReady = false;
        this.stoppedEntry = null;
        return this.controller.current;
      }),
    seekTo: () => this.call(() => void (this.player.ended = false)),
  };
}

const store = {
  songsByIds: () => Effect.succeed([]),
  libraryGains: Effect.succeed([]),
  songLoudness: () => Effect.succeed(new Map()),
  albumLoudness: () => Effect.succeed(null),
  songsToMeasure: () => Effect.succeed([]),
  songsWithVideos: (videoIds: readonly string[]) =>
    Effect.succeed(new Map([...shared.copies].filter(([videoId]) => videoIds.includes(videoId)))),
};
/** Settings' YT Music switch. */
const ytMusic = {
  on: true,
  listeners: new Set<() => void>(),
  set(on: boolean): void {
    ytMusic.on = on;
    for (const listener of ytMusic.listeners) listener();
  },
};
const shared = {
  ytMusic,
  /** The Library's downloads, by video id. */
  copies: new Map<string, unknown>(),
  LibraryStore: Context.Reference("queueSongEnds/LibraryStore", { defaultValue: () => store }),
  native: new FakeNative(),
  search: Promise.withResolvers<unknown>(),
  session: null as Pick<MagicSession, "id" | "picks"> | null,
};
(globalThis as Record<string, unknown>)["__queueSongEnds"] = shared;

const base = new URL(".", import.meta.url);
const [queue, player, tracks] = await loadWithStubs<
  [typeof import("./Queue.ts"), typeof import("./Player.ts"), typeof import("./queueTracks.ts")]
>(
  [
    new URL("Queue.ts", base).href,
    new URL("Player.ts", base).href,
    new URL("queueTracks.ts", base).href,
  ],
  {
    ...queueStubs,
    "@/native/wavePlayer": stubModule(`
      export const WavePlayer = new Proxy({}, {
        get: (_, key) => globalThis.__queueSongEnds.native.api[key] ?? (async () => null),
      });`),
    "@/library/LibraryStore": stubModule(
      `export const LibraryStore = globalThis.__queueSongEnds.LibraryStore;`,
    ),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
      export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });`),
    "./playingSearch": stubModule(
      `export const searchPlaying = () => globalThis.__queueSongEnds.search.promise;`,
    ),
    "./magicSessionStore": stubModule(`
      const shared = globalThis.__queueSongEnds;
      export const magicSession = { get: () => shared.session };
      export const saveMagicSession = (session) => void (shared.session = session);`),
    "./savedYtTracks": stubModule(`export const savedYtQueueTracks = () => [];`),
    "@/settings/ytMusic": stubModule(`
      const { ytMusic } = globalThis.__queueSongEnds;
      export const ytMusicEnabled = () => ytMusic.on;
      export const subscribeYtMusicEnabled = (listener) => {
        ytMusic.listeners.add(listener);
        return () => ytMusic.listeners.delete(listener);
      };`),
  },
);
const idle = player.playbackState.get();
const layer = queue.layer.pipe(Layer.provideMerge(player.layer));

let native: FakeNative;
let runtime: ManagedRuntime.ManagedRuntime<unknown, unknown>;

/** Lets JS run until it waits for native. */
const turn = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await setImmediate();
};
const runMain = (): void => native.main.shift()?.();
const runJs = async (): Promise<void> => {
  native.js.shift()?.();
  await turn();
};
const settle = async (): Promise<void> => {
  await turn();
  while (native.main.length + native.js.length > 0) {
    while (native.main.length > 0) runMain();
    while (native.js.length > 0) await runJs();
  }
};

const track = (id: string) => ({
  id,
  path: `/${id}.flac`,
  title: id,
  artist: "Someone",
  album: null,
  artworkPath: null,
  thumbPath: null,
});
/** Gives [command] without waiting for it. */
const give = (command: QueueCommand): void => {
  const added = "trackIds" in command ? command.trackIds.map(track) : [];
  const run = queue.Queue.use((service) => service.dispatch(command, added));
  runtime.runPromise(run as Effect.Effect<void>).catch((error: unknown) => {
    player.playbackState.update((state) => ({ ...state, error: String(error) }));
  });
};
const playAlbum = async (trackIds: readonly string[], startIndex = 0): Promise<void> => {
  give({ type: "play", trackIds, startIndex, context: { kind: "album", id: "1" } });
  await settle();
};

const songOf = (key: string | null): string | null =>
  queue.queueState.get().entries.find((entry) => entry.key === key)?.trackId ?? key;
const keyOf = (trackId: string): string =>
  queue.queueState.get().entries.find((entry) => entry.trackId === trackId)!.key;
/** Wave's queue with its song in brackets, and the player's song. */
const shown = (): readonly [string, string | null] => {
  const { entries, index } = queue.queueState.get();
  const names = entries.map(({ trackId }, i) => (i === index ? `[${trackId}]` : trackId));
  return [names.join(" "), songOf(native.player.current)];
};

const start = async (): Promise<void> => {
  native = shared.native = new FakeNative();
  shared.search = Promise.withResolvers();
  shared.copies = new Map();
  ytMusic.on = true;
  shared.session = null;
  queue.queueState.set(EMPTY_QUEUE);
  player.playbackState.set({ ...idle, playWhenReady: true });
  tracks.queueTracks.set(new Map());
  runtime = ManagedRuntime.make(layer as unknown as Layer.Layer<unknown>);
  await runtime.runPromise(Effect.void);
  await settle();
};
beforeEach(start);
afterEach(() => runtime.dispose());

/** How far the news of a song's end has gone when the command comes. */
const ENDS = {
  "before JS hears of it": async () => {
    native.moves("auto");
    while (native.main.length > 0) runMain();
  },
  "before the controller hears of it": async () => native.moves("auto"),
} as const;

for (const [when, end] of Object.entries(ENDS)) {
  test(`removing the next song as the one before it ends, ${when}`, async () => {
    await playAlbum(["1", "2", "3", "4", "5"]);
    await end();
    give({ type: "remove", key: keyOf("2") });
    await settle();
    assert.deepEqual(shown(), ["1 [3] 4 5", "3"]);
  });

  test(`tapping a later song as one ends, ${when}`, async () => {
    await playAlbum(["1", "2", "3", "4", "5"]);
    await end();
    give({ type: "jumpTo", key: keyOf("4") });
    await settle();
    assert.deepEqual(shown(), ["1 2 3 [4] 5", "4"]);
  });

  test(`lining a song up as one ends follows the player, ${when}`, async () => {
    await playAlbum(["1", "2", "3"]);
    await end();
    give({ type: "addToQueue", trackIds: ["9"] });
    await settle();
    assert.deepEqual(shown()[1], "2");
    assert.equal(songOf(currentEntry(queue.queueState.get())!.key), "2");
  });

  test(`shuffling as a song ends plays on, ${when}`, async () => {
    await playAlbum(["1", "2", "3", "4", "5"]);
    await end();
    give({ type: "setShuffle", on: true });
    await settle();
    const [, playing] = shown();
    assert.notEqual(playing, "1");
    assert.equal(currentEntry(queue.queueState.get())!.trackId, playing);
    assert.equal(native.player.ended, false);
  });

  test(`tapping a song still to be searched as one ends isn't undone by the end, ${when}`, async () => {
    const unsearched = unsearchedTrackId({
      title: "Wanted",
      artists: ["Someone"],
      album: null,
      durationMs: 200_000,
      artworkUrl: null,
    });
    await playAlbum(["1", "2", "3", unsearched]);
    await end();
    give({ type: "jumpTo", key: keyOf(unsearched) });
    await settle();
    assert.equal(currentEntry(queue.queueState.get())!.trackId, unsearched);
    // Offline, it can't be searched: back to the song the player had gone on to.
    shared.search.resolve({ kind: "failed", reason: "offline" });
    await settle();
    assert.equal(currentEntry(queue.queueState.get())!.trackId, "2");
    assert.equal(songOf(native.player.current), "2");
  });
}

test("a headset skip right after a command is followed", async () => {
  await playAlbum(["1", "2", "3", "4", "5"]);
  give({ type: "jumpTo", key: keyOf("3") });
  await turn();
  // The sync and its seek have reached the player, and JS hasn't heard back.
  while (native.main.length > 0) runMain();
  native.moves("seek");
  await settle();
  assert.deepEqual(shown(), ["1 2 3 [4] 5", "4"]);
});

/** A streamed song. */
const yt = (letter: string): string => `yt:${letter.repeat(11)}`;

const setYtMusic = async (on: boolean): Promise<void> => {
  ytMusic.set(on);
  await settle();
};

for (const reason of ["auto", "seek"] as const) {
  test(`with YT Music off, the player goes past streamed songs by itself (${reason}), and they play again once it's on`, async () => {
    await playAlbum(["1", yt("A"), yt("B"), "2", yt("C"), "3"]);
    await setYtMusic(false);
    // No JS until the player has moved: the screen is off.
    native.moves(reason);
    while (native.main.length > 0) runMain();
    assert.equal(songOf(native.player.current), "2");
    await settle();
    assert.deepEqual(shown(), [`1 ${yt("A")} ${yt("B")} [2] ${yt("C")} 3`, "2"]);
    await setYtMusic(true);
    native.moves(reason);
    await settle();
    assert.equal(shown()[1], yt("C"));
  });
}

test("with YT Music off, Wave's Next and Previous go past streamed songs, and a tapped one is tried", async () => {
  await playAlbum(["1", yt("A"), "2", yt("B")]);
  await setYtMusic(false);
  give({ type: "next" });
  await settle();
  assert.deepEqual(shown(), [`1 ${yt("A")} [2] ${yt("B")}`, "2"]);
  give({ type: "previous", positionMs: 0 });
  await settle();
  assert.equal(shown()[1], "1");
  give({ type: "jumpTo", key: keyOf(yt("A")) });
  await settle();
  assert.equal(shown()[1], yt("A"));
  native.moves("seek");
  await settle();
  assert.equal(shown()[1], "2");
  // Nothing after it can play: the player stops on the streamed one, which says why.
  native.moves("auto");
  await settle();
  assert.equal(shown()[1], yt("B"));
});

test("with YT Music off, a streamed song downloaded since plays from its file", async () => {
  await playAlbum(["1", yt("A"), yt("B"), "2"]);
  const copy = { ...track("7"), id: 7, durationMs: 1000, explicit: null, albumless: true };
  shared.copies = new Map([["B".repeat(11), copy]]);
  await setYtMusic(false);
  assert.deepEqual(shown(), [`[1] ${yt("A")} 7 2`, "1"]);
  native.moves("auto");
  await settle();
  assert.equal(shown()[1], "7");
});

test("turning YT Music off drops a stream loaded ahead: playback pauses there as the song ends (#2748)", async () => {
  await playAlbum(["1", yt("A"), yt("B")]);
  native.playWhenReady = true;
  native.loadsAhead();
  await setYtMusic(false);
  native.loadsAhead();
  native.ends();
  assert.equal(native.playWhenReady, false);
  await settle();
  assert.deepEqual(shown(), [`1 [${yt("A")}] ${yt("B")}`, yt("A")]);
  assert.equal(player.playbackState.get().errorCode, "ytDisabled");
});

test("turning YT Music off drops a stream loaded ahead: the next song that can play does (#2748)", async () => {
  await playAlbum(["1", yt("A"), "2"]);
  native.playWhenReady = true;
  native.loadsAhead();
  await setYtMusic(false);
  native.loadsAhead();
  native.ends();
  await settle();
  assert.deepEqual(shown(), [`1 ${yt("A")} [2]`, "2"]);
  assert.equal(native.playWhenReady, true);
});

test("a stream that failed to load ahead with YT Music off plays once it's on again (#2748)", async () => {
  await playAlbum(["1", yt("A"), yt("B")]);
  native.playWhenReady = true;
  await setYtMusic(false);
  native.loadsAhead();
  await setYtMusic(true);
  native.loadsAhead();
  native.ends();
  await settle();
  assert.deepEqual(shown(), [`1 [${yt("A")}] ${yt("B")}`, yt("A")]);
  assert.equal(native.playWhenReady, true);
});

for (const [mode, album] of [
  ["one", [yt("A"), "2"]],
  ["all", [yt("A")]],
] as const) {
  const repeated = async (): Promise<void> => {
    await playAlbum(album);
    give({ type: "setRepeat", mode });
    await settle();
    native.playWhenReady = true;
  };

  test(`turning YT Music off drops a repeated stream's next lap: playback pauses as this one ends (${mode}) (#2748)`, async () => {
    await repeated();
    native.loadsAhead();
    await setYtMusic(false);
    assert.equal(native.playWhenReady, true);
    assert.equal(native.player.repeat, mode);
    native.loadsAhead();
    native.ends();
    assert.equal(native.playWhenReady, false);
    await settle();
    assert.equal(shown()[1], yt("A"));
    assert.equal(player.playbackState.get().errorCode, "ytDisabled");
  });

  test(`turning YT Music off with a repeated stream's next lap loaded: its download goes on (${mode}) (#2748)`, async () => {
    await repeated();
    native.loadsAhead();
    const copy = { ...track("7"), id: 7, durationMs: 1000, explicit: null, albumless: true };
    shared.copies = new Map([["A".repeat(11), copy]]);
    await setYtMusic(false);
    assert.equal(shown()[1], yt("A"));
    native.loadsAhead();
    native.ends();
    await settle();
    assert.equal(shown()[1], "7");
    assert.equal(native.playWhenReady, true);
    assert.equal(native.player.repeat, mode);
  });

  test(`a repeated stream's lap that failed to load plays once YT Music is on again (${mode}) (#2748)`, async () => {
    await repeated();
    await setYtMusic(false);
    native.loadsAhead();
    await setYtMusic(true);
    native.loadsAhead();
    native.ends();
    await settle();
    assert.equal(shown()[1], yt("A"));
    assert.equal(native.playWhenReady, true);
  });
}

for (const paused of [false, true]) {
  const how = paused ? "stays paused on" : "goes on from";
  test(`with YT Music off, a ${paused ? "paused" : "playing"} stream ${how} its download once it fails`, async () => {
    await playAlbum([yt("A"), "2"]);
    if (paused) native.playWhenReady = false;
    const copy = { ...track("7"), id: 7, durationMs: 1000, explicit: null, albumless: true };
    shared.copies = new Map([["A".repeat(11), copy]]);
    await setYtMusic(false);
    assert.equal(shown()[1], yt("A"));
    native.fails("ytDisabled");
    assert.equal(native.playWhenReady, false);
    await settle();
    assert.deepEqual(shown(), ["[7] 2", "7"]);
    assert.equal(native.playWhenReady, !paused);
  });
}

/** One run of commands overlapping song ends, all chosen by [seed]; [switches]: YT Music goes on and off. */
const overlap = async (seed: number, switches = false): Promise<void> => {
  const random = seeded(seed);
  const below = (count: number): number => Math.floor(random() * count);
  const picked = (count: number) =>
    Array.from({ length: count }, () =>
      switches && random() < 0.5 ? yt(String.fromCharCode(65 + below(26))) : `${1 + below(60)}`,
    );
  const size = 1 + below(12);
  await playAlbum(picked(size), below(size));
  const command = (): QueueCommand | null => {
    const state = queue.queueState.get();
    const coming = upNext(state);
    const entry = coming[below(coming.length)];
    switch (below(10)) {
      case 0:
        return { type: "next" };
      case 1:
        return { type: "previous", positionMs: 0 };
      case 2:
        return { type: "setShuffle", on: !state.shuffle };
      case 3:
        return { type: "playNext", trackIds: picked(2) };
      case 4:
        return { type: "addToQueue", trackIds: picked(2) };
      case 5:
        return { type: "setRepeat", mode: state.repeat === "all" ? "off" : "all" };
      case 6:
        return entry ? { type: "jumpTo", key: entry.key } : null;
      case 7:
        return entry
          ? { type: "move", ...upNextMove(state, entry.key, below(coming.length))! }
          : null;
      default:
        return entry ? { type: "remove", key: entry.key } : null;
    }
  };
  const done: string[] = [];
  for (let step = 0; step < 25; step++) {
    const kind = below(10);
    if (switches && below(6) === 0) {
      ytMusic.set(!ytMusic.on);
      done.push(ytMusic.on ? "on" : "off");
    } else if (kind < 4) runMain();
    else if (kind < 7) await runJs();
    else if (kind < 8) {
      const reason = random() < 0.7 ? "auto" : "seek";
      native.moves(reason);
      done.push(reason);
    } else {
      const next = command();
      if (next === null) continue;
      give(next);
      await turn();
      done.push(next.type);
    }
  }
  await settle();
  const state = queue.queueState.get();
  const ran = `seed ${seed}: ${done.join(", ")}`;
  assert.equal(player.playbackState.get().error, null, ran);
  assert.equal(currentEntry(state)?.key ?? null, native.player.current, `Not one song, ${ran}`);
  assert.deepEqual(
    playerQueueWindow(state, !ytMusic.on)?.keys,
    native.player.keys,
    `Not one list, ${ran}`,
  );
};

// One run again: QUEUE_SEED=<seed>.
test("commands overlapping song ends leave Wave and the player on one song", async (t) => {
  const only = process.env["QUEUE_SEED"];
  const seeds = only ? [Number(only)] : Array.from({ length: 1000 }, (_, i) => i + 1);
  for (const seed of seeds) {
    t.mock.method(Math, "random", seeded(seed));
    await runtime.dispose();
    await start();
    await overlap(seed);
  }
});

test("so do commands overlapping song ends as YT Music goes on and off", async (t) => {
  const only = process.env["QUEUE_SEED"];
  const seeds = only ? [Number(only)] : Array.from({ length: 500 }, (_, i) => i + 1);
  for (const seed of seeds) {
    t.mock.method(Math, "random", seeded(seed));
    await runtime.dispose();
    await start();
    await overlap(seed, true);
  }
});

test("a Recap gives the queue back, unless something else plays by then (#2670)", async () => {
  const recap = async () => {
    await playAlbum(["a", "b"]);
    const loan = await runtime.runPromise(
      queue.Queue.use((service) => service.borrow) as Effect.Effect<import("./Queue.ts").QueueLoan>,
    );
    void runtime.runPromise(loan.play(track("r")) as Effect.Effect<void>);
    await settle();
    assert.deepEqual(shown(), ["[r]", "r"]);
    return async () => {
      void runtime.runPromise(loan.giveBack as Effect.Effect<void>);
      await settle();
    };
  };
  await (
    await recap()
  )();
  assert.deepEqual(shown(), ["[a] b", "a"]);

  const close = await recap();
  await playAlbum(["f", "g"]);
  await close();
  assert.deepEqual(shown(), ["[f] g", "f"]);
});

test("a Magic Queue's pick stays its pick once its file goes on streamed", async () => {
  const pick = { at: { batch: 1, place: 1 }, fit: "unknown" } as const;
  shared.session = { id: "s1", picks: { "2": pick } };
  await playAlbum(["1", "2"]);
  give({ type: "filesStreamed", becomes: new Map([["2", "yt:two"]]) });
  await settle();
  assert.deepEqual(shared.session.picks?.["yt:two"], pick);
});
