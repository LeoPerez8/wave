import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as Effect from "effect/Effect";

import type { CatalogPage, CatalogPageSong } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const HARNESS = "__candidateCatalogNotesTest";
const harness = {
  /** The pages written to the catalog, in order. */
  written: [] as CatalogPage[],
  /** Free turns asked for and not taken yet. */
  turns: [] as (() => void)[],
  store: {
    addCandidates: (page: CatalogPage) =>
      Effect.sync(() => {
        harness.written.push(page);
      }),
  },
};
Object.assign(globalThis, { [HARNESS]: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const [{ noteRadio, whileBatchQueues }] = await loadWithStubs<
  [typeof import("./candidateCatalog.ts")]
>([import.meta.resolve("./candidateCatalog.ts")], {
  "@/lib/backgroundWork": stubModule(
    `export const whenFree = (run) => { globalThis.${HARNESS}.turns.push(run); return () => {}; };`,
  ),
  "@/library/LibraryStore": stubModule(
    `import * as Effect from ${effect};
     export const LibraryStore = Effect.sync(() => globalThis.${HARNESS}.store);`,
  ),
  "@/dj/djMoodLookup": stubModule(`export const requestDjMoodFill = () => {};`),
  "./YtMusic": stubModule(
    `import * as Effect from ${effect};
     export const YtMusic = Effect.die("unused");`,
  ),
});

const song = (videoId: string): CatalogPageSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Massive Attack", "Tricky"],
  album: "Blue Lines",
  durationMs: 240_000,
  artworkUrl: null,
  explicit: false,
});

/** Runs [effect]: the stubbed `LibraryStore` gives the harness's store, so it needs none. */
const run = <A, E>(effect: Effect.Effect<A, E, unknown>) =>
  Effect.runPromiseExit(effect as Effect.Effect<A, E>);

/** Takes every free turn asked for so far, and those they ask for. */
const takeTurns = async () => {
  for (let round = 0; round < 10; round += 1) {
    for (const run of harness.turns.splice(0)) run();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

beforeEach(() => {
  harness.written = [];
  harness.turns = [];
});

test("a song radio's page is written once for all its credited artists, on a free turn", async () => {
  await run(noteRadio(["Massive Attack", "Tricky"], [song("a"), song("b")]));
  assert.equal(harness.written.length, 0);
  await takeTurns();
  assert.equal(harness.written.length, 1);
  assert.deepEqual(harness.written[0]?.seeds, ["Massive Attack", "Tricky"]);
  assert.deepEqual(
    harness.written[0]?.songs.map((entry) => entry.videoId),
    ["a", "b"],
  );
});

test("a radio answering while a Magic Queue batch is picked is written after it's queued", async () => {
  const order: string[] = [];
  await run(
    whileBatchQueues(
      Effect.gen(function* () {
        yield* noteRadio(["Massive Attack"], [song("a")]);
        yield* Effect.promise(takeTurns);
        order.push(`queued with ${harness.written.length} written`);
      }),
    ),
  );
  await takeTurns();
  assert.deepEqual(order, ["queued with 0 written"]);
  assert.equal(harness.written.length, 1);
});

test("a batch that fails still lets its radios' pages in", async () => {
  await run(
    whileBatchQueues(
      Effect.gen(function* () {
        yield* noteRadio(["Massive Attack"], [song("a")]);
        return yield* Effect.fail("timed out");
      }),
    ),
  );
  await takeTurns();
  assert.equal(harness.written.length, 1);
});

test("an empty page writes nothing", async () => {
  await run(noteRadio(["Massive Attack"], []));
  await takeTurns();
  assert.equal(harness.written.length, 0);
});
