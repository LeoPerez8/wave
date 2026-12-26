/** Song Details from Recognize's card and a Genius menu knows when the song misses its sound (#2656). */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const HARNESS = "__recognizedSongActionsTest";
const harness = {
  lookups: true,
  /** The songs whose sound was read. */
  reads: [] as unknown[],
  /** What each song's menu was asked to run. */
  ran: [] as unknown[],
};
Object.assign(globalThis, { [HARNESS]: harness });
const shared = `globalThis.${HARNESS}`;

const MODULES = [import.meta.resolve("./recognizedSongActions.ts")];
const [actions] = await loadWithStubs<[typeof import("./recognizedSongActions.ts")]>(
  MODULES as never,
  stubImports(MODULES, /^@wave\/core$/, {
    "@/library/findLyricsAndGenre": {
      readMenuSound: `async (...songs) => { ${shared}.reads.push(songs); return true; }`,
    },
    "@/library/routes": { currentPath: `() => "/"` },
    "@/playback/actionTargets": {
      targetFacts: `() => [{ id: 7, albumId: null, artists: [], hasFile: true, onYouTube: false }]`,
      tracksTarget: `(items) => ({ kind: "track", items })`,
    },
    "@/playback/itemActions": {
      prepareItemDetails: `(target) => { ${shared}.reads.push(target.items); }`,
      itemActionPress: `() => (entry) => () => { ${shared}.ran.push(entry); }`,
    },
    "@/settings/lyricsAndGenre": { lyricsAndGenreLookupsEnabled: `() => ${shared}.lookups` },
    "@/settings/ytMusic": { ytMusicEnabled: `() => true` },
    "@/ytmusic/YtSongActions": {
      runYtSongAction: `(_song, action, missingSound) => { ${shared}.ran.push([action, missingSound]); }`,
    },
  }),
);

const library = { kind: "library", track: { id: 7 } } as never;
const stream = { kind: "stream", song: { videoId: "invented" } } as never;

const run = async (result: never) => {
  actions.runRecognizedSongAction("editSong", result);
  await setImmediate();
};

beforeEach(() => {
  Object.assign(harness, { lookups: true, reads: [], ran: [] });
});

test("a song missing its sound gets Fix Song in its Song Details card", async () => {
  await run(library);
  await run(stream);
  assert.deepEqual(harness.reads, [
    [[7], []],
    [[], ["invented"]],
  ]);
  assert.deepEqual(harness.ran, [
    { action: "editSong", edits: ["fixSong", "releaseDate"] },
    ["editSong", true],
  ]);
});

test("with online lookups off its sound isn't read, and only Release Date is left", async () => {
  harness.lookups = false;
  await run(library);
  await run(stream);
  assert.deepEqual(harness.reads, []);
  assert.deepEqual(harness.ran, [
    { action: "editSong", edits: ["releaseDate"] },
    ["editSong", false],
  ]);
});

test("what offers Song Details starts its reads as it's shown, for a song there is", () => {
  actions.prepareRecognizedDetails(library);
  actions.prepareRecognizedDetails(stream);
  actions.prepareRecognizedDetails({ kind: "none" } as never);
  assert.deepEqual(harness.reads, [[{ song: { id: 7 } }], [{ ytSong: { videoId: "invented" } }]]);
});
