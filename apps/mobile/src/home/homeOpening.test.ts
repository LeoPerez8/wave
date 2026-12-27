import assert from "node:assert/strict";
import test from "node:test";
import * as Effect from "effect/Effect";
import { createLibraryQueries } from "@wave/core";
import { fileURLToPath } from "node:url";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import { createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";
import { addTrack, closeTestDatabase, openTestDatabase, traceQueries } from "@wave/client/testing";
import {
  afterHomeFrame,
  homeContent,
  homeOpeningState,
  homeSectionWaiting,
  homePlaceholderHeight,
  sameHomeSection,
  homeSongGrid,
} from "./homeOpening.ts";
import type { HomeContent } from "./homeOpening.ts";
import type { HomePlays, HomeSections } from "@wave/client/db/playHistory";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

test("Home's shared queries publish each real slice without waiting for its neighbours", async () => {
  const { homeReads } = await import("../library/homeReads.ts");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const pending = new Map<string, () => void>();
    const definitions = Object.values(homeReads);
    const registry = createLibraryQueries<HomeContent>({
      now: () => fixture.now,
      schedule: () => () => {},
      read: (key, settle) => {
        pending.set(key, () => {
          pending.delete(key);
          const definition = definitions.find((query) => query.key === key)!;
          settle({ ok: true, value: Effect.runSync<HomeContent, unknown>(definition.read(store)) });
        });
      },
    });
    const snapshot = () =>
      homeContent(
        registry.current(homeReads.added.key)?.value as
          Pick<HomeSections, "recentlyAdded"> | undefined,
        registry.current(homeReads.plays.key)?.value as HomePlays | undefined,
        registry.current(homeReads.favorites.key)?.value as
          Pick<HomeSections, "favorites"> | undefined,
      );
    const shown: HomeContent[] = [];
    const frames: (() => void)[] = [];
    const initial = traceQueries(fixture.db, () => {
      afterHomeFrame(
        () => {
          for (const { key, reads } of definitions)
            registry.attach(key, reads, { visible: true, onChange: () => shown.push(snapshot()) });
        },
        { request: (run) => frames.push(run), cancel: () => {} },
      );
      frames.shift()!();
    });
    assert.equal(initial.queries.length, 0);
    assert.equal(pending.size, 0);
    assert.equal(traceQueries(fixture.db, () => frames.shift()!()).queries.length, 0);
    const favorites = traceQueries(fixture.db, () => pending.get(homeReads.favorites.key)!());
    // The starred Library songs, then the favorites without a file (none in the fixture).
    assert.deepEqual(
      favorites.queries.map((query) => query.rows),
      [10, 0],
    );
    assert.equal(shown.at(-1)?.favorites?.length, 10);
    assert.equal(shown.at(-1)?.recentlyAdded, undefined);
    assert.equal(shown.at(-1)?.mostPlayed, undefined);
    assert.equal(homeOpeningState(snapshot()).played, undefined);
    const plays = traceQueries(fixture.db, () => pending.get(homeReads.plays.key)!());
    // Recently played (its plays and their songs), and Most played (the top songs' totals,
    // every play of a song counted, streams included; then their rows).
    assert.equal(plays.queries.length, 2 + 2);
    assert.equal(
      plays.queries.reduce((sum, query) => sum + query.rows, 0),
      60 + 10 + 10,
    );
    assert.equal(shown.at(-1)?.mostPlayed?.length, 10);
    // Discover must distinguish an unanswered plays query from a genuinely unplayed Library.
    assert.equal(homeOpeningState(snapshot()).played, true);
    assert.equal(shown.at(-1)?.recentlyAdded, undefined);
    registry.change({ kind: "favorites" });
    assert.deepEqual([...pending.keys()].sort(), ["home:added", "home:favorites"]);
    const added = traceQueries(fixture.db, () => pending.get(homeReads.added.key)!());
    assert.equal(added.queries.length, 2);
    assert.equal(
      added.queries.reduce((sum, query) => sum + query.rows, 0),
      24,
    );
    assert.equal(shown.at(-1)?.recentlyAdded?.length, 12);
  } finally {
    fixture.close();
  }
});

test("Home paints its skeleton frame before starting any of its real section reads", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const frames = new Map<number, () => void>();
    let next = 0;
    let content = homeContent(undefined, undefined, undefined);
    const paint = () => {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((run) => run());
    };
    const initial = traceQueries(fixture.db, () =>
      afterHomeFrame(
        () => {
          content = homeContent(Effect.runSync(store.homeAdded), undefined, undefined);
        },
        {
          request: (run) => {
            frames.set(++next, run);
            return next;
          },
          cancel: (id) => {
            frames.delete(id);
          },
        },
      ),
    );
    assert.equal(initial.queries.length, 0);
    assert.equal(homeOpeningState(content).ready, false);
    assert.equal(traceQueries(fixture.db, paint).queries.length, 0);
    const ownRead = traceQueries(fixture.db, paint);
    assert.equal(ownRead.queries.length, 2);
    assert.equal(
      ownRead.queries.reduce((sum, q) => sum + q.rows, 0),
      24,
    );
    assert.equal(content.recentlyAdded?.length, 12);
    assert.equal(content.recentlyPlayed, undefined);
    assert.equal(content.favorites, undefined);
    assert.equal(homeOpeningState(content).ready, true);
  } finally {
    fixture.close();
  }
});

test("Favorites and plays draw from their own reads even while Recently added has no answer", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const starred = traceQueries(fixture.db, () => Effect.runSync(store.homeFavorites));
    const first = homeContent(undefined, undefined, starred.result);
    assert.equal(starred.queries.length, 2);
    assert.equal(
      starred.queries.reduce((sum, q) => sum + q.rows, 0),
      10,
    );
    assert.equal(first.favorites?.length, 10);
    assert.equal(homeSectionWaiting("most-played", { favorites: first.favorites }), false);
    assert.equal(homeSectionWaiting("most-played", { favorites: [] }), true);
    assert.equal(homeSectionWaiting("favorites", first), false);
    assert.equal(homeSectionWaiting("recently-added", first), true);
    assert.equal(homeSectionWaiting("recently-played", first), true);

    const played = traceQueries(fixture.db, () => Effect.runSync(store.homePlays));
    const next = homeContent(undefined, played.result, starred.result);
    // Recently played's plays and songs, Most played's totals and rows.
    assert.equal(played.queries.length, 2 + 2);
    assert.equal(
      played.queries.reduce((sum, q) => sum + q.rows, 0),
      60 + 10 + 10,
    );
    assert.equal(next.recentlyPlayed?.length, 12);
    assert.equal(next.mostPlayed?.length, 10);
    assert.equal(homeSectionWaiting("recently-played", next), false);
    assert.equal(homeSectionWaiting("most-played", next), false);
    assert.equal(homeSectionWaiting("recently-added", next), true);
    assert.strictEqual(next.favorites, first.favorites);
  } finally {
    fixture.close();
  }
});

test("first content can draw independently while settlement waits for the local slices", () => {
  const first = homeContent(undefined, undefined, { favorites: [] });
  assert.equal(homeOpeningState(first).ready, true);
  assert.equal(homeOpeningState(first).settled, false);
  const done = homeContent(
    { recentlyAdded: [] },
    { recentlyPlayed: [], mostPlayed: [] },
    { favorites: [] },
  );
  assert.equal(homeOpeningState(done).settled, true);
});

test("a Home section redraws only when the slice of Home it reads changes", () => {
  const favorites = [] as unknown as HomeSections["favorites"];
  const before = homeContent(
    { recentlyAdded: [] },
    { recentlyPlayed: [], mostPlayed: [] },
    { favorites },
  );
  const played = { ...before, recentlyPlayed: [...before.recentlyPlayed!] };
  assert.equal(sameHomeSection("favorites", before, played), true);
  assert.equal(sameHomeSection("most-played", before, { ...before, favorites: [] }), false);
  assert.equal(sameHomeSection("recently-played", before, played), false);
  assert.equal(
    sameHomeSection("in-your-orbit", before, homeContent(undefined, undefined, undefined)),
    true,
  );
  assert.equal(sameHomeSection("favorites", before, { ...before, favorites: undefined }), false);
  // Discover reads only whether the Library is empty and whether anything was played.
  const added = { ...before, recentlyAdded: [...before.recentlyAdded!] };
  assert.equal(sameHomeSection("discover", before, added), true);
  assert.equal(sameHomeSection("discover", before, { ...before, mostPlayed: undefined }), false);
});

test("unanswered plays never show the first-play hint; an empty Library and unplayed Library stay distinct", async () => {
  const db = await openTestDatabase();
  try {
    const store = await loadLibraryStore(root, db);
    const blank = homeContent(undefined, undefined, undefined);
    assert.equal(homeOpeningState(blank).empty, false);
    assert.equal(homeOpeningState(blank).nothingPlayed, false);
    const empty = homeContent(Effect.runSync(store.homeAdded), undefined, undefined);
    assert.equal(homeOpeningState(empty).empty, true);
    assert.equal(homeOpeningState(empty).nothingPlayed, false);
    addTrack(db, { title: "Unplayed", artist: "A", album: "One" });
    const unplayed = homeContent(
      Effect.runSync(store.homeAdded),
      Effect.runSync(store.homePlays),
      Effect.runSync(store.homeFavorites),
    );
    assert.equal(homeOpeningState(unplayed).empty, false);
    assert.equal(homeOpeningState(unplayed).nothingPlayed, true);
    assert.equal(homeOpeningState(unplayed).played, false);
    assert.equal(homeSectionWaiting("favorites", unplayed), false);
    assert.deepEqual(unplayed.favorites, []);
  } finally {
    closeTestDatabase(db);
  }
});

test("leaving Home before either frame cancels its read-backed mount", () => {
  for (const firstPaint of [false, true]) {
    const frames = new Map<number, () => void>();
    let id = 0;
    let mounts = 0;
    const cancel = afterHomeFrame(
      () => {
        mounts++;
      },
      {
        request: (run) => {
          frames.set(++id, run);
          return id;
        },
        cancel: (key) => {
          frames.delete(key);
        },
      },
    );
    if (firstPaint) {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((run) => run());
    }
    cancel();
    [...frames.values()].forEach((run) => run());
    assert.equal(mounts, 0);
  }
});

test("Home reserves matching shelf, list and adaptive Magic Queue dimensions at both text sizes", () => {
  for (const scale of [1, 1.3]) {
    assert.equal(homePlaceholderHeight("most-played", scale, 312), scale === 1 ? 280 : 350);
    assert.equal(homePlaceholderHeight("favorites", scale, 312), scale === 1 ? 560 : 700);
    assert.equal(homePlaceholderHeight("recently-added", scale, 312), scale === 1 ? 200 : 212);
    assert.equal(homePlaceholderHeight("recently-played", scale, 312), 160);
    assert.equal(
      homePlaceholderHeight("most-played-albums", scale, 312),
      homePlaceholderHeight("recently-added", scale, 312),
    );
    assert.equal(
      homePlaceholderHeight("most-played-artists", scale, 312),
      scale === 1 ? 182 : 188.6,
    );
    // In your orbit's 3×3 grid reserves the Magic Queue grid's height, columns dropping at large text.
    assert.equal(
      homePlaceholderHeight("in-your-orbit", scale, 312),
      homeSongGrid(312, scale).height,
    );
    // Made for you's cards are From your library's.
    assert.equal(
      homePlaceholderHeight("made-for-you", scale, 312),
      homePlaceholderHeight("from-your-library", scale, 312),
    );
    // A playlist card is an album card with its sleeves' room above the cover.
    assert.equal(
      homePlaceholderHeight("from-your-library", scale, 312),
      homePlaceholderHeight("recently-added", scale, 312) + 10,
    );
    assert.equal(Math.round(homePlaceholderHeight("stats", scale, 312)!), scale === 1 ? 64 : 83);
  }
  assert.equal(homeSongGrid(312, 1).columns, 3);
  assert.equal(homeSongGrid(312, Math.fround(1.3)).columns, 2);
  assert.equal(homeSongGrid(312, 2).columns, 1);
});

test("the Magic Queue reserves all nine tile places before its saved picks answer", () => {
  assert.equal(Math.round(homeSongGrid(312, 1).height), 312);
  assert.equal(Math.round(homeSongGrid(312, Math.fround(1.3)).height), 786);
});

test("In your orbit holds the height of the tiles it has while they mount", () => {
  // Nine tiles take three rows of three; four take two, five as many as six.
  assert.equal(homeSongGrid(312, 1, 9).height, homeSongGrid(312, 1).height);
  assert.equal(Math.round(homeSongGrid(312, 1, 4).height), 207);
  assert.equal(homeSongGrid(312, 1, 5).height, homeSongGrid(312, 1, 6).height);
});

test("Magic Queue tiles fit their row at fractional Android widths", () => {
  const f = Math.fround;
  for (const width of [1080 / 2.625 - 48, 360.7272644042969, 312, 410.6666564941406]) {
    for (const scale of [1, 1.5, 2]) {
      const { columns, size } = homeSongGrid(width, scale);
      assert.equal(columns, scale === 1 ? 3 : scale === 1.5 ? 2 : 1);
      // Yoga adds each tile and its preceding gap in single precision before wrapping.
      let used = f(size);
      for (let i = 1; i < columns; i++) used = f(used + f(f(size) + 4));
      assert.ok(used <= f(width), `${used} exceeds ${f(width)}`);
      assert.ok(f(width) - used < 0.01);
    }
  }
});
