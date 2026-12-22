import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type {
  BlendedDiscoverMix,
  DiscoverMixesSection,
  MagicQueueSeed,
  YtAlbumSong,
} from "@wave/core";

import { reactCompilerBuilds, stubModule } from "../perf/reactCompilerBuilds.ts";

// Home's Magic Queue row as written and as the React Compiler builds it: both
// keep the songs they show while Home is left and come back to (#1251).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Focused {
  readonly callback: () => void | (() => void);
  leave: void | (() => void);
}

const song = (videoId: string): YtAlbumSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["a"],
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

const page = (id: string, title = id): MagicQueueSeed<never>[] => [
  { source: "stream", song: { ...song(id), title } },
];

const harness = {
  /** The screen's focus effects, as the navigator holds them. */
  focused: new Set<Focused>(),
  /** The key of every pool read the row asked for, in order, each once. */
  loads: [] as string[],
  /** Whether the pool has songs: without them the row shows the mixes' songs. */
  pool: true,
  answers: new Map<string, readonly (readonly MagicQueueSeed<never>[])[]>(),
  nextPages: undefined as readonly (readonly MagicQueueSeed<never>[])[] | undefined,
  /** Whether pool reads are still on their way (the first frame of a cold start). */
  pending: false,
  /** The cold-start snapshot's pages, or undefined for none. */
  snapshot: undefined as readonly (readonly MagicQueueSeed<never>[])[] | undefined,
  toasts: 0,
  /** How often the row asked for a taste profile to be ready. */
  tastes: 0,
};
Object.assign(globalThis, { __magicQueueSectionTest: harness });

/** Another screen covers Home (Settings pushed over it, another tab), then Home is back. */
const leaveAndReturn = () =>
  act(() => {
    for (const entry of harness.focused) {
      if (typeof entry.leave === "function") entry.leave();
      entry.leave = entry.callback();
    }
  });

const react = JSON.stringify(import.meta.resolve("react"));
const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const unused = (...names: string[]) =>
  stubModule(
    names.map((name) => `export const ${name} = () => { throw new Error("unused"); };`).join("\n"),
  );
type Section = typeof import("./magicQueueSection.ts");
const builds = await reactCompilerBuilds<Section>(
  new URL("./magicQueueSection.ts", import.meta.url).href,
  {
    "expo-router": stubModule(
      `import { useEffect } from ${react};
       const { focused } = globalThis.__magicQueueSectionTest;
       export const useFocusEffect = (callback) => useEffect(() => {
         const entry = { callback, leave: callback() };
         focused.add(entry);
         return () => {
           focused.delete(entry);
           if (typeof entry.leave === "function") entry.leave();
         };
       }, [callback]);`,
    ),
    "@/library/sharedQueries": stubModule(
      `const test = globalThis.__magicQueueSectionTest;
       export const libraryQuery = (key, reads, read) => ({ key, reads, read });
       export const useLibraryQuery = (query, initial) => {
         if (query === null || test.pending) return initial;
         if (!test.answers.has(query.key)) {
           test.loads.push(query.key);
           test.answers.set(
             query.key,
             test.nextPages ?? (test.pool ? [[{ source: "stream", song: { videoId: query.key } }]] : []),
           );
         }
         return test.answers.get(query.key);
       };`,
    ),
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ({
         strings: { discover: { newSongs: "", undo: "" } },
       });`,
    ),
    "@/overlay/toast": stubModule(
      `export const showToast = async () => { globalThis.__magicQueueSectionTest.toasts++; };`,
    ),
    "@/lib/backgroundWork": stubModule(
      `import * as Effect from ${effect};
       export const freeTurnEffect = undefined;
       export const settledTurnEffect = Effect.void;`,
    ),
    "@/lib/recommendationWork": stubModule(`export const recommendationTurnEffect = undefined;`),
    "./magicQueuePopularity": stubModule(
      `import * as Effect from ${effect};
       export const magicQueuePopularity = () => Effect.die("unused");`,
    ),
    "@/lib/discoverSettings": stubModule(
      `export const discoverLevel = { get: () => 3 };
       export const discoverSliders = { get: () => ({ faithfulness: 3, popularity: 3 }) };`,
    ),
    "./recommendationSnapshot": stubModule(
      `import * as Effect from ${effect};
       export const homeRecommendationSnapshot = { library: Effect.die("unused"), catalog: Effect.die("unused") };`,
    ),
    "./homeWork": stubModule(`export const homeTurnOf = (turn) => turn;`),
    "@/library/libraryChanges": stubModule(`export const onLibraryChange = () => {};`),
    // No song is disliked here; the set is the store's, which isn't run.
    "@/library/dislikes": stubModule(
      `const none = new Set();
       export const currentDislikedSongs = async () => none;
       export const useDislikedSongs = () => none;`,
    ),
    "@/library/LibraryStore": stubModule(
      `import * as Effect from ${effect};
       export const LibraryStore = Effect.die("unused");`,
    ),
    "@/library/runtime": stubModule(
      `import * as Effect from ${effect};
       export const appRuntime = { runFork: (effect) => Effect.runFork(effect) };`,
    ),
    "@/playback/TasteProfile": stubModule(
      `import * as Effect from ${effect};
       export const latestTasteProfile = () => null;
       export const tasteProfile = Effect.sync(() => {
         globalThis.__magicQueueSectionTest.tastes++;
         return null;
       });`,
    ),
    "@wave/client": stubModule(``),
    "@/playback/MagicQueue": unused("startMagicQueue"),
    "@/playback/magicQueueStart": unused("runMagicQueueStart", "startMagicQueueFromStream"),
    "./streamedMagicQueueStart": unused("startFromLibraryMatch"),
    // The cold-start snapshot is the harness's.
    "./homeSnapshot": stubModule(
      `export const snapshotSection = () => globalThis.__magicQueueSectionTest.snapshot;
       export const useSnapshotted = (_name, value) => value;`,
    ),
    "./playlistSeedIds": stubModule(
      `import * as Effect from ${effect};
       export const readPlaylistSeedIds = () => Effect.succeed([]);
       export const createPlaylistSeedIdsRead = () => ({
         change: () => {},
         get: Effect.succeed([]),
       });`,
    ),
  },
);

const chartMix: BlendedDiscoverMix = {
  id: "artist:a",
  seed: { kind: "artist", name: "a", from: "chart" },
  songs: Array.from({ length: 40 }, (_, place) => ({
    source: "stream" as const,
    song: song(`a${place + 1}`),
  })),
};
const MIXES: DiscoverMixesSection = {
  kind: "mixes",
  mixes: [chartMix],
  updating: false,
  failed: false,
};
const NO_MIXES: DiscoverMixesSection = { kind: "hidden", failed: false };

/** Renders the row over [artistMixes] and hands back what it shows now. */
const open = (hooks: Section, artistMixes: DiscoverMixesSection) => {
  let section: ReturnType<Section["useMagicQueueSection"]> | undefined;
  function Row() {
    section = hooks.useMagicQueueSection(true, artistMixes);
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(Row));
  });
  return {
    section: () => section!,
    close: () => act(() => renderer?.unmount()),
  };
};

for (const [build, hooks] of Object.entries(builds)) {
  // First: the pages a session has shown come before the snapshot's.
  test(`${build}: a cold start draws the snapshot's pages before the pool's read answers`, () => {
    const pages = [[{ source: "stream", song: song("kept") }]] as never;
    harness.snapshot = pages;
    harness.pending = true;
    const row = open(hooks, NO_MIXES);
    try {
      const shown = row.section().shown;
      assert.equal(shown.kind, "pages");
      assert.deepEqual(shown.kind === "pages" && shown.pages, pages);
    } finally {
      row.close();
      harness.snapshot = undefined;
      harness.pending = false;
    }
  });

  test(`${build}: coming back to Home keeps the pool's songs and starts no new read`, () => {
    harness.pool = true;
    harness.loads.length = 0;
    const row = open(hooks, NO_MIXES);
    try {
      const before = row.section().shown;
      assert.equal(before.kind, "pages");
      assert.equal(harness.loads.length, 1);

      leaveAndReturn();
      leaveAndReturn();

      assert.equal(harness.loads.length, 1, "no new read");
      const after = row.section().shown;
      assert.equal(after.kind, "pages");
      assert.equal(
        after.kind === "pages" && after.pages,
        before.kind === "pages" && before.pages,
        "the same songs",
      );
    } finally {
      row.close();
    }
  });

  test(`${build}: coming back to Home keeps the songs picked from the mixes`, () => {
    harness.pool = false;
    harness.loads.length = 0;
    const row = open(hooks, MIXES);
    try {
      const before = row.section().shown;
      assert.equal(before.kind, "mixes");
      assert.equal(harness.loads.length, 1);

      leaveAndReturn();
      leaveAndReturn();

      assert.equal(harness.loads.length, 1, "no new read");
      const after = row.section().shown;
      assert.equal(
        after.kind === "mixes" && after.songs,
        before.kind === "mixes" && before.songs,
        "the same songs",
      );
    } finally {
      row.close();
    }
  });

  test(`${build}: the owner's refresh still draws other songs`, () => {
    harness.pool = true;
    harness.loads.length = 0;
    harness.toasts = 0;
    const row = open(hooks, NO_MIXES);
    try {
      const before = row.section().shown;
      act(() => row.section().refresh(0));
      assert.equal(harness.loads.length, 2, "a new read");
      assert.notDeepEqual(row.section().shown, before);
      assert.equal(harness.toasts, 1);
    } finally {
      row.close();
    }
  });

  test(`${build}: the taste profile is made ready once the row is drawn, and at a refresh`, () => {
    harness.pool = true;
    harness.pending = true;
    harness.tastes = 0;
    const row = open(hooks, NO_MIXES);
    try {
      assert.equal(harness.tastes, 0, "nothing before the row is drawn");
      harness.pending = false;
      act(() => row.section().refresh(0));
      const drawn = harness.tastes;
      assert.ok(drawn > 0);
      act(() => row.section().refresh(0));
      assert.equal(harness.tastes, drawn + 1);
    } finally {
      row.close();
      harness.pending = false;
    }
  });

  for (const [kind, pool, mixes] of [
    ["pool pages", true, NO_MIXES],
    ["mixes' songs", false, MIXES],
  ] as const)
    test(`${build}: a render with nothing new keeps the row's section (${kind}, #1423)`, () => {
      harness.pool = pool;
      harness.answers.clear();
      const seen: ReturnType<Section["useMagicQueueSection"]>[] = [];
      function Row() {
        seen.push(hooks.useMagicQueueSection(true, mixes));
        return null;
      }
      let renderer: ReactTestRenderer | undefined;
      act(() => {
        renderer = create(createElement(Row));
      });
      try {
        const before = seen.at(-1);
        act(() => renderer?.update(createElement(Row)));
        assert.equal(seen.at(-1), before, "the row's section, so its rows don't render again");
      } finally {
        act(() => renderer?.unmount());
        harness.pool = true;
      }
    });

  test(`${build}: Artist mixes updates do not churn the Magic Queue section while pool pages are shown (#2175)`, () => {
    harness.pool = true;
    harness.answers.clear();
    let currentMixes: DiscoverMixesSection = NO_MIXES;
    const seen: ReturnType<Section["useMagicQueueSection"]>[] = [];
    function Row() {
      seen.push(hooks.useMagicQueueSection(true, currentMixes));
      return null;
    }
    let renderer: ReactTestRenderer | undefined;
    act(() => {
      renderer = create(createElement(Row));
    });
    try {
      const before = seen.at(-1)!;
      assert.equal(before.shown.kind, "pages");
      currentMixes = { kind: "skeleton", failed: false };
      act(() => renderer?.update(createElement(Row)));
      assert.equal(seen.at(-1), before, "skeleton artistMixes must not churn Magic Queue section");
      currentMixes = MIXES;
      act(() => renderer?.update(createElement(Row)));
      assert.equal(seen.at(-1), before, "loaded artistMixes must not churn Magic Queue section");
    } finally {
      act(() => renderer?.unmount());
    }
  });

  test(`${build}: refreshing one page keeps the other pages and picks up changed metadata (#2175)`, () => {
    harness.pool = true;
    harness.answers.clear();
    harness.nextPages = [page("a"), page("b"), page("c")];
    const row = open(hooks, NO_MIXES);
    try {
      const initial = row.section().shown;
      assert.equal(initial.kind, "pages");
      if (initial.kind !== "pages") return;
      const initialPages = initial.pages;

      harness.nextPages = [page("d"), page("b"), page("c", "New title")];
      act(() => row.section().refresh(0));
      const after = row.section().shown;
      assert.equal(after.kind, "pages");
      if (after.kind !== "pages") return;
      assert.notEqual(after.pages[0], initialPages[0], "refreshed page 0 updates");
      assert.equal(after.pages[1], initialPages[1], "unchanged page 1 keeps its array identity");
      assert.equal(after.pages[2]?.[0]?.song.title, "New title");
    } finally {
      row.close();
      harness.nextPages = undefined;
    }
  });
}
