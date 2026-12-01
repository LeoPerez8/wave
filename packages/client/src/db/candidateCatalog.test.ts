/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { catalogLeaving, type CatalogPageSong } from "@wave/core";
import { sql } from "drizzle-orm";

import {
  addCandidates,
  candidateRadioCounts,
  pruneCandidates,
  selectCandidateCatalog,
} from "./candidateCatalog.ts";
import { openTestDatabase, traceQueries, type TestDatabase } from "./testDatabase.ts";

const DAY = 24 * 60 * 60 * 1000;

let db: TestDatabase;

beforeEach(async () => {
  db = await openTestDatabase();
});

const song = (videoId: string, title = `Song ${videoId}`): CatalogPageSong => ({
  videoId,
  title,
  artists: ["Portishead"],
  album: "Dummy",
  albumId: "MPREb_dummy",
  durationMs: 240_000,
  artworkUrl: null,
  explicit: true,
});

/** [count] songs, `v<from>` on. */
const songs = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => song(`v${from + i}`));

const byId = () =>
  new Map(selectCandidateCatalog(db).map((entry) => [entry.song.videoId, entry] as const));

describe("The candidate catalog", () => {
  test("a radio's songs are kept with its seed and when they were seen", () => {
    addCandidates(
      db,
      { songs: [song("a", "Roads"), { ...song("v"), video: true }], seeds: ["Massive Attack"] },
      10 * DAY,
    );
    assert.deepEqual(selectCandidateCatalog(db), [
      {
        song: song("a", "Roads"),
        firstSeenAt: 10 * DAY,
        lastSeenAt: 10 * DAY,
        radios: [{ seed: "massive attack", seedName: "Massive Attack", lastSeenAt: 10 * DAY }],
      },
    ]);
  });

  test("a song seen again is seen now and counts a new radio once", () => {
    addCandidates(db, { songs: [song("a")], seeds: ["Massive Attack"] }, 10 * DAY);
    addCandidates(db, { songs: [song("a")], seeds: ["Massive Attack"] }, 11 * DAY);
    addCandidates(db, { songs: [song("a", "Roads")], seeds: ["Tricky"] }, 12 * DAY);
    addCandidates(db, { songs: [song("a", "Roads")], seeds: [] }, 13 * DAY);
    const entry = byId().get("a");
    assert.equal(entry?.song.title, "Roads");
    assert.equal(entry?.firstSeenAt, 10 * DAY);
    assert.equal(entry?.lastSeenAt, 13 * DAY);
    assert.deepEqual(
      entry?.radios.toSorted((x, y) => x.seed.localeCompare(y.seed)),
      [
        { seed: "massive attack", seedName: "Massive Attack", lastSeenAt: 11 * DAY },
        { seed: "tricky", seedName: "Tricky", lastSeenAt: 12 * DAY },
      ],
    );
  });

  test("a song unseen for 60 days leaves, and so does a radio that long gone", () => {
    addCandidates(db, { songs: [song("old"), song("kept")], seeds: ["Massive Attack"] }, 0);
    addCandidates(db, { songs: [song("kept")], seeds: ["Tricky"] }, 40 * DAY);
    addCandidates(db, { songs: [song("new")], seeds: ["Tricky"] }, 61 * DAY);
    const catalog = byId();
    assert.deepEqual([...catalog.keys()].toSorted(), ["kept", "new"]);
    assert.deepEqual(
      catalog.get("kept")?.radios.map((radio) => radio.seed),
      ["tricky"],
    );
  });

  test("past 5,000 songs, the least recently seen leave", () => {
    addCandidates(db, { songs: songs(0, 3_000), seeds: ["Massive Attack"] }, DAY);
    addCandidates(db, { songs: songs(3_000, 2_000), seeds: ["Tricky"] }, 2 * DAY);
    addCandidates(db, { songs: songs(5_000, 2), seeds: ["Tricky"] }, 3 * DAY);
    const catalog = byId();
    assert.equal(catalog.size, 5_000);
    assert.equal(catalog.has("v5001"), true);
    assert.equal(catalog.has("v3000"), true);
    assert.equal([...catalog.keys()].filter((id) => Number(id.slice(1)) < 3_000).length, 2_998);
  });
});

describe("A page added to a full catalog (#1581)", () => {
  /** The statements [add] ran, transaction control left out. */
  const statementsOf = (add: () => void) =>
    traceQueries(db, add).queries.filter(
      (query) => !/^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(query.sql),
    );

  const full = () => {
    addCandidates(db, { songs: songs(0, 5_000), seeds: ["Massive Attack"] }, DAY);
  };

  test("reads only the page's songs and writes them in one statement per table", () => {
    full();
    // 20 songs the catalog has, 30 it doesn't, from a song radio crediting two artists.
    const page = [...songs(4_980, 20), ...songs(9_000, 30)];
    const statements = statementsOf(() =>
      addCandidates(db, { songs: page, seeds: ["Tricky", "Portishead"] }, 2 * DAY, {
        prune: false,
      }),
    );
    assert.equal(statements.length, 4, statements.map((query) => query.sql).join("\n"));
    // The known songs and their one radio each: nothing of the other 4,980 songs.
    assert.equal(
      statements.reduce((rows, query) => rows + query.rows, 0),
      40,
    );
    const catalog = byId();
    assert.equal(catalog.size, 5_030);
    assert.deepEqual(
      catalog.get("v4999")?.radios.map((radio) => radio.seed),
      ["massive attack", "tricky", "portishead"],
    );
    assert.equal(catalog.get("v4999")?.firstSeenAt, DAY);
    assert.equal(catalog.get("v4999")?.lastSeenAt, 2 * DAY);
    assert.deepEqual(catalog.get("v9000"), {
      song: song("v9000"),
      firstSeenAt: 2 * DAY,
      lastSeenAt: 2 * DAY,
      radios: [
        { seed: "tricky", seedName: "Tricky", lastSeenAt: 2 * DAY },
        { seed: "portishead", seedName: "Portishead", lastSeenAt: 2 * DAY },
      ],
    });
  });

  test("a prune reads no song into JS: it deletes in SQL on the last-seen index", () => {
    full();
    const statements = statementsOf(() =>
      addCandidates(db, { songs: songs(9_000, 50), seeds: ["Tricky"] }, 2 * DAY),
    );
    assert.ok(statements.length <= 8, statements.map((query) => query.sql).join("\n"));
    // Past the page's own songs, JS reads the count of what stays and the ids of the 50 songs
    // that leave (the kept catalog takes them out too, #1587), never a song.
    assert.equal(
      statements.reduce((rows, query) => rows + query.rows, 0),
      1 + 50,
    );
    assert.ok(
      statements
        .filter((query) => /^\s*delete/i.test(query.sql))
        .every((query) => query.plan.every((step) => !/^SCAN candidate_songs$/.test(step))),
      statements.map((query) => `${query.sql}\n  ${query.plan.join("; ")}`).join("\n"),
    );
    assert.equal(byId().size, 5_000);
  });

  test("what a prune deletes is what Core's catalogLeaving decides", () => {
    // Songs seen over 90 days, some on the same day (ties by video id), past the cap.
    const now = 90 * DAY;
    for (let day = 0; day < 90; day += 1) {
      const count = day % 7 === 0 ? 200 : 100;
      addCandidates(
        db,
        { songs: songs(day * 200, count), seeds: [`Artist ${day % 5}`] },
        day * DAY + (day % 3) * 1_000,
        { prune: false },
      );
    }
    const before = db.all<{ videoId: string; lastSeenAt: number }>(
      sql`SELECT video_id AS videoId, last_seen_at AS lastSeenAt FROM candidate_songs`,
    );
    assert.ok(before.length > 5_000);
    const leaving = catalogLeaving(before, now);
    // Stale songs, then the oldest of a day cut in two by the cap.
    assert.equal(before.length - leaving.songs.length, 5_000);
    pruneCandidates(db, now);
    const gone = new Set(leaving.songs);
    assert.deepEqual(
      [...byId().keys()].toSorted(),
      before
        .map((row) => row.videoId)
        .filter((id) => !gone.has(id))
        .toSorted(),
    );
    const radios = db.all<{ stale: number }>(
      sql`SELECT count(*) AS stale FROM candidate_radios WHERE last_seen_at <= ${leaving.radiosSeenBefore}`,
    );
    assert.equal(radios[0]?.stale, 0);
  });

  test("an add told not to prune leaves stale songs for the next prune", () => {
    addCandidates(db, { songs: [song("old")], seeds: ["Massive Attack"] }, 0);
    addCandidates(db, { songs: [song("new")], seeds: ["Tricky"] }, 61 * DAY, { prune: false });
    assert.deepEqual([...byId().keys()].toSorted(), ["new", "old"]);
    pruneCandidates(db, 61 * DAY);
    assert.deepEqual([...byId().keys()], ["new"]);
  });
});

describe("Candidate radio counts", () => {
  test("count the distinct radios that brought each asked song, as the catalog's radios do", () => {
    addCandidates(db, { songs: [song("a"), song("b")], seeds: ["Massive Attack"] }, 10 * DAY);
    addCandidates(db, { songs: [song("a")], seeds: ["Massive Attack"] }, 11 * DAY);
    addCandidates(db, { songs: [song("a"), song("c")], seeds: ["Tricky"] }, 12 * DAY);
    addCandidates(db, { songs: [song("d")], seeds: [] }, 12 * DAY);
    const counts = new Map(
      candidateRadioCounts(db, ["a", "b", "d", "unknown"]).map((row) => [row.videoId, row.radios]),
    );
    assert.deepEqual(
      counts,
      new Map([
        ["a", 2],
        ["b", 1],
      ]),
    );
    const catalog = byId();
    assert.equal(counts.get("a"), catalog.get("a")?.radios.length);
  });

  test("asking for no song reads nothing", () => {
    assert.deepEqual(candidateRadioCounts(db, []), []);
  });
});
