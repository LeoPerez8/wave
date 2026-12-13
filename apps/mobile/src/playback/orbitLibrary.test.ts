import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";

import { OWNER_TASTE_MEMBER, type MagicTasteAccount, type OrbitSummary } from "@wave/core";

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
const [{ orbitLibraryId, readOrbitLibrary, readSessionOrbitLibraries, sessionOrbitLibraryId }] =
  await loadWithStubs<[typeof import("./orbitLibrary.ts")]>(
    [import.meta.resolve("./orbitLibrary.ts")],
    {
      "@/library/LibraryStore": stubModule(
        `import * as Effect from ${effect};
     export const LibraryStore = Effect.sync(() => globalThis.${HARNESS}.store);`,
      ),
    },
  );

/** Runs [work]: the stubbed `LibraryStore` gives the harness's store, so it needs none. */
const run = <A, E>(work: Effect.Effect<A, E, unknown>) =>
  Effect.runPromise(work as Effect.Effect<A, E>);

/** An account whose summary, built at [at], dislikes the recording [disliked]. */
const owner = (accountId: string, at: number, disliked: string): MagicTasteAccount => {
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

test("a session reads and names the songs of every account it follows, not the owner's", async () => {
  harness.songs = new Map([
    ["dan-dislike", { id: 41, playable: true }],
    ["eva-dislike", { id: 42, playable: true }],
  ]);
  const dan = owner("dan", 1_000, "dan-dislike");
  const eva = owner("eva", 1_000, "eva-dislike");
  const session = { tasteMembers: [OWNER_TASTE_MEMBER, dan, eva] };

  await run(readSessionOrbitLibraries(session));

  const id = sessionOrbitLibraryId(session);
  assert.equal(id("dan-dislike"), 41);
  assert.equal(id("eva-dislike"), 42);
  assert.equal(sessionOrbitLibraryId({})("dan-dislike"), undefined);
});
