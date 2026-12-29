import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  magicArtistKey,
  type BlendedDiscoverMix,
  type DiscoverMixesSection,
  type DiscoverMixLevel,
  type MagicQueueSeed,
  type TasteProfile,
  type YtAlbumSong,
} from "@wave/core";
import { addTrack, closeTestDatabase, openTestDatabase } from "@wave/client/testing";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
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
  toasts: 0,
  undo: undefined as (() => void) | undefined,
  /** How often the row asked for a taste profile to be ready. */
  tastes: 0,
  /** The phone's store, for the tests that draw from one; null: the canned pages above. */
  store: null as Awaited<ReturnType<typeof loadLibraryStore>> | null,
  /** What a derivation gives, and the profile as it stands (null until derived, or once cleared). */
  taste: null as TasteProfile | null,
  standing: null as TasteProfile | null,
  level: 3 as DiscoverMixLevel,
  levelListeners: new Set<() => void>(),
  disliked: new Set<string>() as ReadonlySet<string>,
  /** Whether this start has read the dislikes yet: none are known before. */
  dislikesRead: false,
  dislikeListeners: new Set<() => void>(),
  /** The phone's key-value store, which outlives a start of the app. */
  storage: new Map<string, string>(),
  /** The background work the row started. */
  fibers: [] as Fiber.Fiber<unknown, unknown>[],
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
let starts = 0;
/** The row's module in a new start of the app: what it kept in memory is gone, [harness.storage] isn't. */
const startApp = () => {
  const start = `?start=${++starts}`;
  return reactCompilerBuilds<Section>(
    new URL(`./magicQueueSection.ts${start}`, import.meta.url).href,
    {
      "@/lib/persistedSetting": new URL(`../lib/persistedSetting.ts${start}`, import.meta.url).href,
      "expo-sqlite/kv-store": stubModule(
        `const { storage } = globalThis.__magicQueueSectionTest;
       export const Storage = {
         getItemSync: (key) => storage.get(key) ?? null,
         setItem: async (key, value) => void storage.set(key, value),
         removeItem: async (key) => void storage.delete(key),
       };`,
      ),
      "react-native": stubModule(
        `export const AppState = { addEventListener: () => ({ remove: () => {} }) };`,
      ),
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
        `import { useEffect, useState } from ${react};
       import * as Effect from ${effect};
       const test = globalThis.__magicQueueSectionTest;
       export const libraryQuery = (key, reads, read) => ({ key, reads, read });
       export const useLibraryQuery = (query, initial) => {
         const [answer, setAnswer] = useState(null);
         useEffect(() => {
           if (test.store !== null && query !== null)
             test.fibers.push(Effect.runFork(Effect.tap(query.read, (value) =>
               Effect.sync(() => setAnswer({ query, value })))));
         }, [query]);
         if (test.store !== null) return answer?.query === query ? answer.value : initial;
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
        `export const showToast = async (_, action) => { globalThis.__magicQueueSectionTest.toasts++; globalThis.__magicQueueSectionTest.undo=action.run; };`,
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
        `const test = globalThis.__magicQueueSectionTest;
       export const discoverLevel = {
         get: () => test.level,
         subscribe: (listener) => {
           test.levelListeners.add(listener);
           return () => test.levelListeners.delete(listener);
         },
       };
       export const discoverSliders = {
         get: () => ({ faithfulness: 3, popularity: 3 }),
         subscribe: () => () => {},
       };`,
      ),
      "./recommendationSnapshot": stubModule(
        `import * as Effect from ${effect};
       export const homeRecommendationSnapshot = { library: Effect.die("unused"), catalog: Effect.die("unused") };`,
      ),
      "./homeWork": stubModule(`export const homeTurnOf = (turn) => turn;`),
      "@/library/libraryChanges": stubModule(`export const onLibraryChange = () => {};`),
      "@/library/dislikes": stubModule(
        `import { useSyncExternalStore } from ${react};
       const test = globalThis.__magicQueueSectionTest;
       const subscribe = (listener) => {
         test.dislikeListeners.add(listener);
         return () => test.dislikeListeners.delete(listener);
       };
       const none = new Set();
       export const currentDislikedSongs = async () => {
         await null;
         if (!test.dislikesRead) {
           test.dislikesRead = true;
           for (const listener of test.dislikeListeners) listener();
         }
         return test.disliked;
       };
       export const useDislikedSongs = () =>
         useSyncExternalStore(subscribe, () => (test.dislikesRead ? test.disliked : none));`,
      ),
      "@/library/LibraryStore": stubModule(
        `import * as Effect from ${effect};
       export const LibraryStore = Effect.suspend(() => {
         const { store } = globalThis.__magicQueueSectionTest;
         return store === null ? Effect.never : Effect.succeed(store);
       });`,
      ),
      "@/library/runtime": stubModule(
        `import * as Effect from ${effect};
       export const appRuntime = {
         runFork: (effect) => {
           const fiber = Effect.runFork(effect);
           globalThis.__magicQueueSectionTest.fibers.push(fiber);
           return fiber;
         },
       };`,
      ),
      "@/playback/TasteProfile": stubModule(
        `import * as Effect from ${effect};
       const test = globalThis.__magicQueueSectionTest;
       export const latestTasteProfile = () => test.standing;
       export const tasteProfile = Effect.sync(() => {
         test.tastes++;
         return (test.standing = test.taste);
       });`,
      ),
      "@wave/client": stubModule(``),
      "@/playback/MagicQueue": unused("startMagicQueue"),
      "@/playback/magicQueueStart": unused("runMagicQueueStart", "startMagicQueueFromStream"),
      "./streamedMagicQueueStart": unused("startFromLibraryMatch"),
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
};
const builds = await startApp();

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
      assert.equal(row.section().undoPage, undefined);
      act(() => harness.undo!());
      assert.equal(row.section().undoPage, 0);
      act(() => row.section().refresh(0));
      assert.equal(row.section().undoPage, undefined);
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

type Build = keyof typeof builds;

/** Everything the row started done, its writes and the renders and work those bring too. */
const settled = async () => {
  while (harness.fibers.length > 0)
    await act(async () => {
      await Effect.runPromise(Fiber.await(harness.fibers.shift()!));
      await sleep(5);
    });
};

/** The app is killed: what the row started stops where it is, a write already asked for aside. */
const kill = () =>
  act(async () => {
    for (const fiber of harness.fibers.splice(0)) await Effect.runPromise(Fiber.interrupt(fiber));
    await sleep(5);
  });

const idsOf = (row: ReturnType<typeof open>): number[][] | null => {
  const { shown } = row.section();
  return shown.kind === "pages"
    ? shown.pages.map((page) => page.map((seed) => (seed.source === "library" ? seed.song.id : 0)))
    : null;
};

/** A phone with [count] songs, each by an artist of its own; the listener plays the first 20's. */
const phone = async (count: number, run: (ids: readonly number[]) => Promise<void>) => {
  const db = await openTestDatabase();
  // What the tests without a store left waiting for one.
  harness.fibers.length = 0;
  try {
    const ids = Array.from({ length: count }, (_, i) =>
      addTrack(db, { title: `Song ${i}`, artist: `Artist ${i}` }),
    );
    harness.store = await loadLibraryStore(
      fileURLToPath(new URL("../../../../", import.meta.url)),
      db,
    );
    harness.taste = {
      at: 0,
      songs: new Map(),
      artists: new Map(ids.slice(0, 20).map((_, i) => [magicArtistKey(`Artist ${i}`), 20])),
      genres: new Map(),
    };
    await run(ids);
  } finally {
    closeTestDatabase(db);
    Object.assign(harness, { store: null, taste: null, standing: null, level: 3 });
    harness.disliked = new Set();
    harness.storage.clear();
    // A failed test leaves its row mounted: it hears no more.
    harness.levelListeners.clear();
    harness.dislikeListeners.clear();
    harness.fibers.length = 0;
  }
};

/**
 * Opens Wave anew on Home and lets it settle, unless it's [killed] first.
 * [first] is what its first frame drew, null for no row yet.
 */
const openWave = async (build: Build, killed = false) => {
  harness.standing = null;
  harness.dislikesRead = false;
  const { [build]: hooks } = await startApp();
  const row = open(hooks, NO_MIXES);
  const first = idsOf(row);
  await (killed ? kill() : settled());
  return { ...row, first, ids: () => idsOf(row)! };
};

const tell = (listeners: ReadonlySet<() => void>) =>
  act(() => {
    for (const listener of listeners) listener();
  });

/** The listener played [ids]. */
const played = (ids: readonly number[]): void => {
  for (const id of ids)
    Effect.runSync(
      harness.store!.recordPlay(
        {
          trackId: String(id),
          context: null,
          startedAt: Date.UTC(2026, 10, 1),
          listenedMs: 180_000,
          durationMs: 180_000,
          endReason: "completed",
          counted: true,
          source: "phone",
        },
        false,
      ),
    );
};

for (const build of Object.keys(builds) as Build[]) {
  test(`${build}: after the first start, Wave opens on new pages that lean towards taste (#2604)`, () =>
    phone(200, async (ids) => {
      const liked = new Set(ids.slice(0, 20));
      const starts: { first: number[][] | null; shown: number[][] }[] = [];
      for (let start = 0; start <= 8; start++) {
        const wave = await openWave(build);
        starts.push({ first: wave.first, shown: wave.ids() });
        wave.close();
      }
      assert.ok(starts.every(({ shown }) => shown.flat().length === 27));
      assert.equal(new Set(starts.map(({ shown }) => JSON.stringify(shown))).size, 9, "new pages");
      const later = starts.slice(1);
      const count = later.flatMap(({ shown }) => shown.flat()).filter((id) => liked.has(id)).length;
      // An even draw gives 20 of 200 songs 2.7 of the 27 tiles: 22 over 8 starts.
      assert.ok(count > 44, `${count} tiles by artists the listener plays`);
      for (const { first, shown } of later)
        assert.deepEqual(first, shown, "drawn in the first frame, and they stay");
    }));

  test(`${build}: a start that ends before Home settles leaves the next one its pages (#2604)`, () =>
    phone(200, async () => {
      (await openWave(build)).close();
      const killed = await openWave(build, true);
      assert.ok(killed.first !== null);
      killed.close();
      const next = await openWave(build);
      assert.deepEqual(next.first, killed.first, "the same pages, in the first frame");
      next.close();
      const later = await openWave(build);
      assert.ok(later.first !== null);
      assert.notDeepEqual(later.first, killed.first, "new ones once Home has settled");
      later.close();
    }));

  test(`${build}: a song disliked in a start that ends before Home settles stays off the next one (#2604)`, () =>
    phone(200, async () => {
      (await openWave(build)).close();
      const killed = await openWave(build, true);
      const disliked = new Set(killed.first!.map((page) => page[0]!));
      harness.disliked = new Set([...disliked].map(String));
      harness.dislikesRead = true;
      tell(harness.dislikeListeners);
      await kill();
      killed.close();
      const next = await openWave(build);
      assert.deepEqual(
        next.first,
        killed.first!.map((page) => page.filter((id) => !disliked.has(id))),
      );
      const shown = next.ids().flat();
      assert.ok(shown.every((id) => !disliked.has(id)));
      next.close();
    }));

  test(`${build}: a refresh draws new pages for the next start too (#2604)`, () =>
    phone(200, async () => {
      const stored = () => harness.storage.get("home.magicQueueNext");
      const wave = await openWave(build);
      const before = stored();
      assert.ok(before !== undefined);
      act(() => wave.section().refresh(0));
      await settled();
      assert.notEqual(stored(), before);
      wave.close();
    }));

  for (const [when, settles] of [
    ["while Home shows", true],
    ["just before Wave closes", false],
  ] as const)
    test(`${build}: New music moved ${when} applies to the next start's pages (#2604)`, () =>
      phone(200, async (ids) => {
        played(ids.slice(0, 100));
        const newOn = (pages: readonly (readonly number[])[]) =>
          pages.map((page) => page.filter((id) => id > ids[99]!).length);
        const wave = await openWave(build);
        assert.deepEqual(newOn(wave.ids()), [5, 5, 5]);
        const before = wave.ids();
        harness.level = 1;
        tell(harness.levelListeners);
        await (settles ? settled() : kill());
        assert.deepEqual(wave.ids(), before, "the pages in sight stay");
        wave.close();
        const next = await openWave(build);
        assert.deepEqual(newOn(next.ids()), [2, 2, 2]);
        assert.deepEqual(next.first, settles ? next.ids() : null);
        next.close();
      }));

  test(`${build}: songs disliked since the next start's pages were drawn are never on them (#2604)`, () =>
    phone(200, async (ids) => {
      const wave = await openWave(build);
      const disliked = new Set(ids.slice(0, 100));
      harness.disliked = new Set([...disliked].map(String));
      tell(harness.dislikeListeners);
      await kill();
      wave.close();
      const next = await openWave(build);
      assert.ok(next.first!.flat().length > 0);
      for (const pages of [next.first!, next.ids()])
        assert.ok(pages.flat().every((id) => !disliked.has(id)));
      assert.equal(next.ids().flat().length, 27);
      next.close();
    }));

  test(`${build}: a file gone since the next start's pages were drawn is replaced in its place (#2604)`, () =>
    phone(200, async (ids) => {
      (await openWave(build)).close();
      const gone = new Set(ids.slice(0, 100));
      await Effect.runPromise(harness.store!.removeSongs([...gone]));
      const next = await openWave(build);
      const first = next.first!.flat();
      const shown = next.ids().flat();
      assert.equal(shown.length, 27);
      assert.ok(first.some((id) => gone.has(id)));
      first.forEach((id, place) =>
        gone.has(id) ? assert.ok(!gone.has(shown[place]!)) : assert.equal(shown[place], id),
      );
      next.close();
    }));

  test(`${build}: a refresh leans towards taste while a scan has cleared the profile (#2604)`, () =>
    phone(200, async (ids) => {
      const liked = new Set(ids.slice(0, 20));
      const wave = await openWave(build);
      harness.standing = null;
      harness.taste = null;
      let count = 0;
      for (let refresh = 0; refresh < 20; refresh++) {
        act(() => wave.section().refresh(0));
        await settled();
        count += wave.ids()[0]!.filter((id) => liked.has(id)).length;
      }
      wave.close();
      // An even draw gives 20 of 200 songs 0.9 of a page's 9 tiles: 18 over 20 refreshes.
      assert.ok(count > 36, `${count} tiles by artists the listener plays`);
    }));
}
