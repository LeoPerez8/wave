import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";

import type { MagicTasteOwner, OrbitSummary } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const HARNESS = "__orbitLibraryTest";
const harness = {
  /** This Library's songs, by recording key. */
  songs: new Map<string, { readonly id: number; readonly playable: boolean }>(),
  /** How many reads the store answered. */
  reads: 0,
  store: {
    recordingTracks: (keys: readonly string[]) =>
      Effect.sync(() => {
        harness.reads += 1;
        return new Map(
          keys.flatMap((key) => {
            const song = harness.songs.get(key);
            return song === undefined ? [] : [[key, song] as const];
          }),
        );
      }),
  },
};
Object.assign(globalThis, { [HARNESS]: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const [{ orbitLibraryId, readOrbitLibrary }] = await loadWithStubs<
  [typeof import("./orbitLibrary.ts")]
>([import.meta.resolve("./orbitLibrary.ts")], {
  "@/library/LibraryStore": stubModule(
    `import * as Effect from ${effect};
     export const LibraryStore = Effect.sync(() => globalThis.${HARNESS}.store);`,
  ),
});

/** Runs [work]: the stubbed `LibraryStore` gives the harness's store, so it needs none. */
const run = <A, E>(work: Effect.Effect<A, E, unknown>) =>
  Effect.runPromise(work as Effect.Effect<A, E>);

/** An account whose summary, built at [at], dislikes the recording [disliked]. */
const owner = (accountId: string, at: number, disliked: string): MagicTasteOwner => {
  const summary: OrbitSummary = {
    at,
    orbit: [],
    taste: { songs: [], artists: [], genres: [] },
    disliked: [disliked],
  };
  return { accountId, name: accountId, summary };
};

test("each account's songs stay known after another account's summary is read", async () => {
  harness.songs = new Map([
    ["ana-dislike", { id: 11, playable: true }],
    ["bia-dislike", { id: 22, playable: false }],
  ]);
  const ana = owner("ana", 1_000, "ana-dislike");
  const bia = owner("bia", 2_000, "bia-dislike");

  await run(readOrbitLibrary(ana));
  // A tap on Bia's orbit reads hers, whether or not her queue starts.
  await run(readOrbitLibrary(bia));

  assert.equal(orbitLibraryId(ana)("ana-dislike"), 11);
  assert.equal(orbitLibraryId(bia)("bia-dislike"), 22);
  assert.equal(orbitLibraryId(bia, true)("bia-dislike"), undefined);
  const reads = harness.reads;
  await run(readOrbitLibrary(ana));
  assert.equal(harness.reads, reads, "a summary read already isn't read again");
});

test("a newer summary of an account is read again", async () => {
  harness.songs = new Map([["old", { id: 31, playable: true }]]);
  const before = owner("cris", 1_000, "old");
  await run(readOrbitLibrary(before));
  harness.songs = new Map([
    ["old", { id: 31, playable: true }],
    ["new", { id: 32, playable: true }],
  ]);
  const after = owner("cris", 5_000, "new");

  assert.equal(orbitLibraryId(after)("new"), undefined, "unread until it's read");
  await run(readOrbitLibrary(after));
  assert.equal(orbitLibraryId(after)("new"), 32);
});

test("the same summary holding another orbit song (a Listening now line's) is read again", async () => {
  harness.songs = new Map([
    ["dislike", { id: 41, playable: true }],
    ["playing", { id: 42, playable: true }],
  ]);
  const carousel = owner("dani", 1_000, "dislike");
  await run(readOrbitLibrary(carousel));
  const song = {
    recordingKey: "playing",
    videoId: null,
    title: "Playing",
    credit: "Dani",
    album: null,
    albumArtist: "Dani",
    durationMs: null,
  };
  const line = { ...carousel, summary: { ...carousel.summary, orbit: [song] } };

  await run(readOrbitLibrary(line));
  assert.equal(orbitLibraryId(line)("playing"), 42);
  assert.equal(orbitLibraryId(carousel)("dislike"), 41, "the carousel's songs stay known");
});
