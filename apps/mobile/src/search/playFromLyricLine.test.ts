import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

import { stubModule } from "../perf/reactCompilerBuilds.ts";

// A lyric result's time: what it starts (a play, a seek) is stubbed and recorded; the queue's
// current song and whether the player plays are set per test.
const calls = stubModule(
  "export const calls = []; export const state = { current: null, playing: true };",
);
const record = (...names: string[]) =>
  `import { calls } from ${JSON.stringify(calls)};
   ${names
     .map(
       (name) =>
         `export const ${name} = (...args) => void calls.push([${JSON.stringify(name)}, ...args]);`,
     )
     .join("\n")}`;
const stubs: Record<string, string> = {
  "@/playback/actions": stubModule(record("seekTo", "resumePlayback")),
  "@/playback/Queue": stubModule(`
    import { state } from ${JSON.stringify(calls)};
    export const queueState = {
      get: () => ({
        entries: state.current === null ? [] : [{ key: "k", trackId: state.current }],
        index: 0,
      }),
    };
  `),
  "@/playback/Player": stubModule(`
    import { state } from ${JSON.stringify(calls)};
    export const playbackState = { get: () => ({ playWhenReady: state.playing }) };
  `),
  "./playSearchSong": stubModule(record("playSearchSong")),
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    return stub === undefined ? nextResolve(specifier, context) : { url: stub, shortCircuit: true };
  },
});
let lyricLine: typeof import("./playFromLyricLine.ts");
let started: unknown[][];
let state: { current: string | null; playing: boolean };
try {
  lyricLine = await import("./playFromLyricLine.ts");
  ({ calls: started, state } = (await import(calls)) as {
    calls: unknown[][];
    state: { current: string | null; playing: boolean };
  });
} finally {
  hooks.deregister();
}

type Hit = Parameters<typeof lyricLine.playFromLyricLine>[0];
const song = { id: 5, title: "Teardrop", artist: "Massive Attack", path: "/music/teardrop.flac" };
const library = {
  source: "library",
  song,
  line: "Love",
  ranges: [],
  timeMs: 102_150,
} as unknown as Hit;
const ytSong = { videoId: "u7K72X4eo_s", title: "Teardrop", artists: [] };
const stream = {
  source: "stream",
  song: ytSong,
  line: "Love",
  ranges: [],
  timeMs: 102_150,
} as unknown as Hit;

/** Taps [hit]'s time with [current] playing (or paused) and returns what it started. */
const tapped = async (hit: Hit, current: string | null, playing = true): Promise<unknown[][]> => {
  started.length = 0;
  Object.assign(state, { current, playing });
  await lyricLine.playFromLyricLine(hit, 102_150);
  return [...started];
};

test("another song plays as its row's tap plays it, loaded 2 s before the line", async () => {
  assert.deepEqual(await tapped(library, "9"), [
    ["playSearchSong", { source: "library", track: song }, 100_150],
  ]);
  assert.deepEqual(await tapped(stream, null), [
    ["playSearchSong", { source: "stream", song: ytSong }, 100_150],
  ]);
});

test("the current song only seeks there: the queue stays", async () => {
  assert.deepEqual(await tapped(library, "5"), [["seekTo", 100_150, "lyric"]]);
  assert.deepEqual(await tapped(stream, "yt:u7K72X4eo_s"), [["seekTo", 100_150, "lyric"]]);
});

test("the current song, paused, seeks and plays", async () => {
  assert.deepEqual(await tapped(library, "5", false), [
    ["seekTo", 100_150, "lyric"],
    ["resumePlayback"],
  ]);
});
