import assert from "node:assert/strict";
import { test } from "node:test";
import { longListBurstPace, type LibraryQueryTraits, type LibraryReads } from "@wave/core";
import * as Effect from "effect/Effect";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Drawn {
  readonly key: string;
  readonly reads: LibraryReads;
  readonly read: Effect.Effect<unknown>;
  readonly traits?: LibraryQueryTraits<unknown>;
}
const drawn: Drawn[] = [];
const visible = new Set<string>();
const turns = { free: 0, screen: 0 };
/** 60 songs of 2004, each played once on the phone. */
const store = {
  playedReleases: () =>
    Effect.succeed(
      Array.from({ length: 60 }, (_, id) => ({
        id,
        countedPlays: 1,
        listenedMs: 1,
        latestPlayAt: id,
        inLibrary: true,
        title: `Song ${id}`,
        artist: "Artist",
        album: null,
        original: "2004",
        year: null,
        sortKey: "",
      })),
    ),
  statsTasteHistory: () => Effect.succeed({ library: { songs: 80, heard: 60 }, devices: [] }),
};
Object.assign(globalThis, {
  __tasteQueries: drawn,
  __tasteStore: Effect.succeed(store),
  __tasteVisible: visible,
  __tasteTurns: turns,
});

const MODULES = [import.meta.resolve("./taste.ts")];
const [taste] = await loadWithStubs<[typeof import("./taste.ts")]>(
  MODULES as never,
  {
    "react-native": stubModule(
      "export const AppState = { addEventListener: () => ({ remove() {} }) };",
    ),
    ...stubImports(MODULES, /^(?:react|effect\/.*|@wave\/.*|@\/home\/useLocalDay)$/, {
      "@/library/sharedQueries": {
        libraryQuery: `(key, reads, read, traits) => ({ key, reads, read, traits })`,
        libraryQueryInSight: `(key) => globalThis.__tasteVisible.has(key)`,
        useLibraryQuery: `(query) => void globalThis.__tasteQueries.push(query)`,
      },
      "@/library/LibraryStore": { LibraryStore: `globalThis.__tasteStore` },
      "@/lib/backgroundWork": {
        freeTurnEffect: `Effect.sync(() => { globalThis.__tasteTurns.free++; })`,
        screenTurnEffect: `Effect.sync(() => { globalThis.__tasteTurns.screen++; })`,
      },
      "@/lib/stepped": {
        namedWork: `() => (effect) => effect`,
        runSteps: `(steps, between) => globalThis.__runSteps(steps, between)`,
      },
      "@/library/releaseAnswers": {
        releaseAnswers: `{ warm: () => Promise.resolve(true), read: () => undefined }`,
      },
      "@/library/typedReleaseDates": { typedReleaseDates: `{ get: () => ({}) }` },
      "@/localisation/localisation": { useLocalisation: `() => ({ language: "en" })` },
    }),
  },
  { compiled: true },
);

Object.assign(globalThis, {
  __runSteps: (steps: Generator<void, unknown>, between: Effect.Effect<void>) =>
    Effect.map(between, () => {
      for (;;) {
        const step = steps.next();
        if (step.done === true) return step.value;
      }
    }),
});

/** The query [useQuery] draws. */
const queryOf = (useQuery: () => unknown): Drawn => {
  function Page() {
    useQuery();
    return null;
  }
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(createElement(Page));
  });
  act(() => tree!.unmount());
  return drawn.at(-1)!;
};

test("the age, the decades and a decade's songs follow release dates, and Never played doesn't", () => {
  assert.equal(queryOf(taste.useStatsTaste).reads.releaseDates, true);
  assert.equal(queryOf(() => taste.useStatsDecade(1990)).reads.releaseDates, true);
  assert.equal(queryOf(taste.useNeverPlayed).reads.releaseDates, undefined);
});

test("a decade's songs and Never played pace their reads as other long lists do", () => {
  for (const useList of [() => taste.useStatsDecade(1990), taste.useNeverPlayed])
    assert.equal(queryOf(useList).traits?.burstPace?.(Array(2000)), longListBurstPace(2000));
});

test("the page is read on screen turns while the listener keeps touching it", async () => {
  const query = queryOf(taste.useStatsTaste);
  visible.add(query.key);
  turns.free = 0;
  turns.screen = 0;
  try {
    const shown = (await Effect.runPromise(query.read)) as Record<string, unknown>;
    assert.equal((shown.decades as { percent: number }).percent, 100);
    assert.equal(shown.age, new Date().getFullYear() - 2004 + 18);
    assert.ok(turns.screen > 0, "the visible page read on screen turns");
    assert.equal(turns.free, 0, "the visible page took no free turn");
  } finally {
    visible.delete(query.key);
  }
});

test("a kept page off screen waits for a free turn before its re-read", async () => {
  const query = queryOf(taste.useStatsTaste);
  visible.delete(query.key);
  turns.free = 0;
  turns.screen = 0;
  await Effect.runPromise(query.read);
  assert.ok(turns.free > 0, "the off-screen re-read took a free turn");
  assert.equal(turns.screen, 0, "the off-screen re-read took no screen turn");
});
