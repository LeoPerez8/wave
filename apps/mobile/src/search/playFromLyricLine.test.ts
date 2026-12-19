import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

import { stubModule } from "../perf/reactCompilerBuilds.ts";

// A lyric result's time: what it starts (a play, a seek) is stubbed and recorded; the queue's
// current song and whether the player plays are set per test.
const calls = stubModule(
  `export const calls = [];
   export const state = { current: null, playing: true, videoIds: new Map(), files: new Map() };`,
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
  // The Library's video ids by song id, and its files by a stream's video id.
  "@/library/runtime": stubModule(
    "export const appRuntime = { runPromise: async (read) => read };",
  ),
  "@/library/LibraryStore": stubModule(`
    import { state } from ${JSON.stringify(calls)};
    export const LibraryStore = {
      use: (read) => read({
        videoIds: (ids) => new Map(ids.flatMap((id) => state.videoIds.has(id) ? [[id, state.videoIds.get(id)]] : [])),
      }),
    };
  `),
  "@/ytmusic/libraryFinder": stubModule(`
    import { state } from ${JSON.stringify(calls)};
    export const currentLibraryFinder = async () => (song) => state.files.get(song.videoId) ?? null;
  `),
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    return stub === undefined ? nextResolve(specifier, context) : { url: stub, shortCircuit: true };
  },
});
let lyricLine: typeof import("./playFromLyricLine.ts");
let started: unknown[][];
type State = {
  current: string | null;
  playing: boolean;
  videoIds: Map<number, string>;
  files: Map<string, { id: number }>;
};
let state: State;
try {
  lyricLine = await import("./playFromLyricLine.ts");
  ({ calls: started, state } = (await import(calls)) as {
    calls: unknown[][];
    state: State;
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
const tapped = async (
  hit: Hit,
  current: string | null,
  playing = true,
  known: Pick<State, "videoIds" | "files"> = { videoIds: new Map(), files: new Map() },
): Promise<unknown[][]> => {
  started.length = 0;
  Object.assign(state, { current, playing, ...known });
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

test("the current song under its other id only seeks: a row's tap may have played either", async () => {
  // A streamed hit the Library has as a file: the row's tap played the file.
  assert.deepEqual(
    await tapped(stream, "5", true, {
      videoIds: new Map(),
      files: new Map([["u7K72X4eo_s", song]]),
    }),
    [["seekTo", 100_150, "lyric"]],
  );
  // A Library hit playing from the stream it was downloaded from.
  assert.deepEqual(
    await tapped(library, "yt:u7K72X4eo_s", true, {
      videoIds: new Map([[5, "u7K72X4eo_s"]]),
      files: new Map(),
    }),
    [["seekTo", 100_150, "lyric"]],
  );
  // Another song under the other kind of id still plays the hit's song.
  assert.deepEqual(await tapped(stream, "5"), [
    ["playSearchSong", { source: "stream", song: ytSong }, 100_150],
  ]);
  assert.deepEqual(await tapped(library, "yt:u7K72X4eo_s"), [
    ["playSearchSong", { source: "library", track: song }, 100_150],
  ]);
});
