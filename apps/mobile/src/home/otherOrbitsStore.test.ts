import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import type { OrbitSong, ServedOrbit } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HARNESS = "__otherOrbitsStoreTest";
const shared = `globalThis.${HARNESS}`;
const harness = {
  /** The Wave account signed in, by email; null signed out. */
  account: "ana@example.com" as string | null,
  listeners: new Set<() => void>(),
  /** Home's focus, as `useFocusEffect` was given it. */
  focus: null as (() => void) | null,
  /** The reads of `GET /v1/orbits` not answered yet. */
  reads: [] as ((served: readonly ServedOrbit[]) => void)[],
  store: {
    recordingTracks: () => ({ _tag: "unused" }),
    songsByIds: () => ({ _tag: "unused" }),
  } as Record<string, unknown>,
};
Object.assign(globalThis, { [HARNESS]: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const [{ useOtherOrbits, currentOtherOrbits }] = await loadWithStubs<
  [typeof import("./otherOrbitsStore.ts")]
>([import.meta.resolve("./otherOrbitsStore.ts")], {
  ...nativeStubs(),
  "expo-router": stubModule(
    `export const useFocusEffect = (focus) => { ${shared}.focus = focus; };`,
  ),
  "@/sync/waveSignedIn": stubModule(
    `export const waveSignedInNow = () => ${shared}.account !== null;
     export const waveSignedIn = async () => ${shared}.account !== null;
     export const waveAccountNow = () => ${shared}.account;
     export const subscribeWaveSignedIn = (listener) => {
       ${shared}.listeners.add(listener);
       return () => ${shared}.listeners.delete(listener);
     };`,
  ),
  "@/sync/collaborations": stubModule(
    `export const orbits = {
       list: () => new Promise((resolve) => {
         ${shared}.reads.push((value) => resolve({ type: "done", value }));
       }),
     };`,
  ),
  "@/library/runtime": stubModule(
    `import * as Effect from ${effect};
     export const appRuntime = { runPromise: (work) => Effect.runPromise(work) };`,
  ),
  "@/library/LibraryStore": stubModule(
    `import * as Effect from ${effect};
     export const LibraryStore = Effect.sync(() => ({
       recordingTracks: () => Effect.succeed(new Map()),
       songsByIds: () => Effect.succeed([]),
     }));`,
  ),
  "@/lib/backgroundWork": stubModule(
    `import * as Effect from ${effect};
     export const settledTurnEffect = Effect.void;`,
  ),
  "@/lib/networkMeter": stubModule(`export const withNetworkLog = (_name, work) => work;`),
  "@/lib/stepped": stubModule(`export const namedWork = () => (work) => work;`),
  "@/library/backgroundReads": stubModule(`export const asBackgroundReads = (work) => work;`),
  "./homeWork": stubModule(`export const homeTurnOf = (turn) => turn;`),
  "./listeningNowStore": stubModule(
    `export const useListeningNow = () => null;
     export const keptListening = () => null;`,
  ),
  "@wave/client/artworkLookup": stubModule(`export const findSongCover = async () => null;`),
  "@wave/client/artworkUri": stubModule(`export const artworkUri = () => undefined;`),
});

const song = (index: number): OrbitSong => ({
  recordingKey: `k${index}`,
  videoId: `v${index}`,
  title: `Song ${index}`,
  credit: "Artist",
  album: null,
  albumArtist: "Artist",
  durationMs: 200_000,
});

const served = (accountId: string): ServedOrbit => ({
  accountId,
  name: accountId,
  photo: null,
  summary: {
    at: Date.now(),
    orbit: Array.from({ length: 9 }, (_, index) => song(index)),
    taste: { songs: [], artists: [], genres: [] },
    disliked: [],
  },
});

/** Lets the promises answered so far settle. */
const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

const listed = (): string[] => currentOtherOrbits().edit.map((entry) => entry.accountId);

function Home() {
  useOtherOrbits();
  return null;
}

test("a read that answers after another account signed in keeps nothing of the first account's", async () => {
  let renderer: ReturnType<typeof create> | undefined;
  act(() => {
    renderer = create(createElement(Home));
  });
  harness.focus!();
  await settle();
  assert.equal(harness.reads.length, 1, "Home's focus reads the served summaries");

  // Ana signs out and Bia signs in while Ana's read is under way.
  harness.account = "bia@example.com";
  harness.reads.shift()!([served("seen-by-ana")]);
  await settle();

  assert.deepEqual(listed(), []);
  // Bia's own read follows, and what it gives is kept.
  assert.equal(harness.reads.length, 1);
  harness.reads.shift()!([served("seen-by-bia")]);
  await settle();
  assert.deepEqual(listed(), ["seen-by-bia"]);
  act(() => renderer!.unmount());
});
