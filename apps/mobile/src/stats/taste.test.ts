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
/** What the registry holds, by key, and the pages opened. */
const kept = new Map<string, unknown>();
const opened: Drawn[] = [];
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
  shownSongs: (ids: readonly number[]) =>
    Effect.succeed(new Map(ids.map((id) => [id, { kind: "library", id }]))),
  librarySongs: (ids: readonly number[]) => Effect.succeed(ids.map((id) => ({ id }))),
};
Object.assign(globalThis, {
  __tasteQueries: drawn,
  __tasteKept: kept,
  __tasteOpened: opened,
  __tasteStore: Effect.succeed(store),
  __turns: { free: Effect.never, screen: Effect.void },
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
        useLibraryQuery: `(query) => void globalThis.__tasteQueries.push(query)`,
        peekLibraryQuery: `(query) => globalThis.__tasteKept.get(query.key)`,
        keepRecentlyOpened: `(query) => void globalThis.__tasteOpened.push(query)`,
      },
      "@/library/LibraryStore": { LibraryStore: `globalThis.__tasteStore` },
      // As under a finger that never lifts: no free turn comes.
      "@/lib/backgroundWork": {
        freeTurnEffect: `globalThis.__turns.free`,
        screenTurnEffect: `globalThis.__turns.screen`,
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

test("the page is read while the listener keeps touching it", async () => {
  const shown = (await Promise.race([
    Effect.runPromise(queryOf(taste.useStatsTaste).read),
    new Promise((resolve) => setTimeout(resolve, 1000, "still blank")),
  ])) as Record<string, unknown>;
  assert.equal((shown.decades as { percent: number }).percent, 100);
  assert.equal(shown.age, new Date().getFullYear() - 2004 + 18);
});

test("Recap reads only release years for the same age and decade breakdown as Taste", async (t) => {
  const history = t.mock.method(store, "statsTasteHistory");
  const poster = await Effect.runPromise(queryOf(taste.useRecapTaste).read);
  assert.equal(history.mock.callCount(), 0);
  const { age, decades } = (await Effect.runPromise(queryOf(taste.useStatsTaste).read)) as Record<
    string,
    unknown
  >;
  assert.deepEqual(poster, { age, decades });
});

test("a decade opens with the dates its bar was drawn from, and dates its songs anew later", async (t) => {
  const shown = queryOf(taste.useStatsTaste);
  kept.set(shown.key, await Effect.runPromise(shown.read));
  t.after(() => kept.clear());
  const played = t.mock.method(store, "playedReleases");
  taste.readStatsDecade(2000);
  const tapped = opened.at(-1)!;
  const page = queryOf(() => taste.useStatsDecade(2000));
  assert.equal(page.key, tapped.key);
  const songs = (await Effect.runPromise(tapped.read)) as readonly unknown[];
  assert.equal(songs.length, 60);
  assert.equal(played.mock.callCount(), 0);
  kept.set(page.key, songs);
  await Effect.runPromise(page.read);
  assert.equal(played.mock.callCount(), 1);
});
