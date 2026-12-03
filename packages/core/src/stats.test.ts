import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  STATS_PERIODS,
  STATS_SEE_ALL,
  STATS_TOP,
  albumPlayTotals,
  albumPlayTotalsSteps,
  artistPlayTotals,
  artistPlayTotalsSteps,
  finishSteps,
  rankEntityPlays,
  rankEntityPlaysSteps,
  rankPlays,
  rankSongPlays,
  statsWindow,
  type CreditedPlayTotals,
  type PlayTotals,
  type SongPlayTotals,
  statsPeriods,
} from "./index.ts";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 9, 11, 15, 30);

describe("statsWindow", () => {
  test("calls on the same UTC day use the same window", () => {
    const morning = Date.UTC(2026, 9, 11, 8);
    const evening = Date.UTC(2026, 9, 11, 20);
    for (const period of ["week", "month", "year", "all"] as const)
      assert.deepEqual(statsWindow(period, morning), statsWindow(period, evening), period);
  });

  test("every play in a real period fits in the day-stable window", () => {
    const justAfterMidnight = Date.UTC(2026, 9, 11, 0, 1);
    for (const [period, duration] of [
      ["week", 7 * DAY],
      ["month", 30 * DAY],
    ] as const) {
      const window = statsWindow(period, justAfterMidnight);
      assert.ok(window.from! <= justAfterMidnight - duration, period);
      assert.ok(window.to! >= justAfterMidnight, period);
      assert.deepEqual(
        window,
        statsWindow(period, justAfterMidnight + 12 * 60 * 60 * 1000),
        period,
      );
    }
  });

  test("last 7 days includes the whole UTC day on which the period starts", () => {
    const endOfDay = Date.UTC(2026, 9, 11, 23, 59, 59, 999);
    assert.deepEqual(statsWindow("week", now), {
      from: Date.UTC(2026, 9, 4),
      to: endOfDay,
    });
  });

  test("last 30 days ends at the end of the current UTC day", () => {
    const endOfDay = Date.UTC(2026, 9, 11, 23, 59, 59, 999);
    assert.deepEqual(statsWindow("month", now), {
      from: Date.UTC(2026, 8, 11),
      to: endOfDay,
    });
  });

  test("last 12 months starts at the same moment a year earlier", () => {
    const endOfDay = Date.UTC(2026, 9, 11, 23, 59, 59, 999);
    assert.deepEqual(statsWindow("year", now), {
      from: Date.UTC(2025, 9, 11),
      to: endOfDay,
    });
    // Across a leap day the window is 366 days long.
    const march = Date.UTC(2028, 2, 1);
    assert.equal(
      statsWindow("year", march).from,
      Date.UTC(2027, 2, 1),
      "the year window keeps the calendar anniversary, including a leap day",
    );
  });

  test("from a leap day, last 12 months starts on the last day of February", () => {
    const leapDay = Date.UTC(2028, 1, 29, 8);
    assert.equal(statsWindow("year", leapDay).from, Date.UTC(2027, 1, 28));
  });

  test("all time has no start", () => {
    assert.deepEqual(statsWindow("all", now), {
      from: null,
      to: Date.UTC(2026, 9, 11, 23, 59, 59, 999),
    });
  });

  test("the periods are offered from the shortest to all time, with a short tab label", () => {
    assert.deepEqual(
      STATS_PERIODS.map((period) => [period.id, period.label, period.tab]),
      [
        ["week", "Last 7 days", "7 days"],
        ["month", "Last 30 days", "30 days"],
        ["year", "Last 12 months", "12 months"],
        ["all", "All time", "All time"],
      ],
    );
  });

  test("in Portuguese, the periods take the catalogue's names", () => {
    assert.deepEqual(
      statsPeriods(catalogueOf("pt-BR")).map((period) => [period.id, period.label, period.tab]),
      [
        ["week", "Últimos 7 dias", "7 dias"],
        ["month", "Últimos 30 dias", "30 dias"],
        ["year", "Últimos 12 meses", "12 meses"],
        ["all", "Todo o período", "Todo o período"],
      ],
    );
  });
});

/** An entity's totals; only what a test cares about needs saying. */
const totals = (id: number, overrides: Partial<PlayTotals> = {}): PlayTotals => ({
  id,
  sortKey: `song ${String(id).padStart(3, "0")}`,
  countedPlays: 1,
  listenedMs: 180_000,
  latestPlayAt: 1_000,
  ...overrides,
});

const ids = (ranking: readonly PlayTotals[]) => ranking.map((entry) => entry.id);

const song = (
  ref: SongPlayTotals["song"],
  overrides: Partial<SongPlayTotals> = {},
): SongPlayTotals => ({
  song: ref,
  sortKey: "same",
  countedPlays: 1,
  listenedMs: 180_000,
  latestPlayAt: 1_000,
  ...overrides,
});
const library = (id: number) => ({ kind: "library", id }) as const;
const streamed = (videoId: string) => ({ kind: "yt", videoId }) as const;

describe("rankSongPlays", () => {
  test("ranks streamed and Library songs together by the same rule", () => {
    const ranking = rankSongPlays(
      [
        song(library(1), { countedPlays: 2 }),
        song(streamed("v1"), { countedPlays: 5 }),
        song(library(2), { countedPlays: 3, latestPlayAt: 9_000 }),
        song(streamed("v2"), { countedPlays: 3, latestPlayAt: 1_000 }),
        song(streamed("v3"), { countedPlays: 0, listenedMs: 60_000 }),
      ],
      STATS_TOP,
    );
    assert.deepEqual(
      ranking.map((entry) => entry.song),
      [streamed("v1"), library(2), streamed("v2"), library(1)],
    );
  });

  test("a complete tie is settled by sort key, then Library ids before video ids", () => {
    const tied = [
      song(streamed("b")),
      song(library(10)),
      song(streamed("a")),
      song(library(9)),
      song(streamed("z"), { sortKey: "first" }),
    ];
    const expected = [streamed("z"), library(9), library(10), streamed("a"), streamed("b")];
    assert.deepEqual(
      rankSongPlays(tied, STATS_TOP).map((entry) => entry.song),
      expected,
    );
    assert.deepEqual(
      rankSongPlays(tied.toReversed(), 3).map((entry) => entry.song),
      expected.slice(0, 3),
    );
  });
});

describe("rankPlays", () => {
  test("orders by counted plays, most first", () => {
    const ranking = rankPlays(
      [totals(1, { countedPlays: 2 }), totals(2, { countedPlays: 5 }), totals(3)],
      STATS_TOP,
    );
    assert.deepEqual(ids(ranking), [2, 1, 3]);
  });

  test("breaks a tie in plays by listened time, then by the most recent play", () => {
    const ranking = rankPlays(
      [
        totals(1, { countedPlays: 3, listenedMs: 500_000, latestPlayAt: 1_000 }),
        totals(2, { countedPlays: 3, listenedMs: 500_000, latestPlayAt: 9_000 }),
        totals(3, { countedPlays: 3, listenedMs: 900_000, latestPlayAt: 1 }),
      ],
      STATS_TOP,
    );
    assert.deepEqual(ids(ranking), [3, 2, 1]);
  });

  test("a complete tie is settled by sort key, then id, whatever the input order", () => {
    const tied = [
      totals(4, { sortKey: "b" }),
      totals(2, { sortKey: "a" }),
      totals(3, { sortKey: "b" }),
      totals(1, { sortKey: "c" }),
    ];
    assert.deepEqual(ids(rankPlays(tied, STATS_TOP)), [2, 3, 4, 1]);
    assert.deepEqual(ids(rankPlays(tied.toReversed(), STATS_TOP)), [2, 3, 4, 1]);
  });

  test("leaves out entities without a counted play", () => {
    const ranking = rankPlays(
      [totals(1, { countedPlays: 0, listenedMs: 60_000 }), totals(2)],
      STATS_TOP,
    );
    assert.deepEqual(ids(ranking), [2]);
  });

  test("cuts the ranking to the top 10, or 100 for See all", () => {
    assert.equal(STATS_TOP, 10);
    assert.equal(STATS_SEE_ALL, 100);
    const many = Array.from({ length: 150 }, (_, i) => totals(i + 1, { countedPlays: 200 - i }));

    assert.deepEqual(ids(rankPlays(many, STATS_TOP)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const all = rankPlays(many, STATS_SEE_ALL);
    assert.equal(all.length, 100);
    assert.equal(all.at(-1)?.id, 100);
  });

  test("a short ranking keeps every entity", () => {
    assert.deepEqual(ids(rankPlays([totals(1), totals(2)], STATS_TOP)), [1, 2]);
    assert.deepEqual(rankPlays([], STATS_TOP), []);
  });

  test("keeps the caller's own fields on each entry", () => {
    const [entry] = rankPlays([{ ...totals(7), title: "Blue in Green" }], STATS_TOP);
    assert.equal(entry?.title, "Blue in Green");
  });
});

/** Totals for the tracks of one album crediting one artist, by default as their primary artist. */
const credit = (
  album: { id: number; sort: string },
  artist: { id: number; sort: string },
  overrides: Partial<CreditedPlayTotals> = {},
): CreditedPlayTotals => ({
  albumId: album.id,
  albumSort: album.sort,
  artistId: artist.id,
  artistSort: artist.sort,
  primary: true,
  countedPlays: 1,
  listenedMs: 180_000,
  latestPlayAt: 1_000,
  ...overrides,
});

const kindOfBlue = { id: 1, sort: "kind of blue" };
const jazzHits = { id: 2, sort: "jazz hits" };
const miles = { id: 10, sort: "davis, miles" };
const coltrane = { id: 11, sort: "coltrane, john" };
const evans = { id: 12, sort: "evans, bill" };

/** Runs [steps] to their end, counting the turns they yielded. */
const runSteps = <A>(steps: Generator<void, A>): { result: A; turns: number } => {
  let turns = 0;
  for (;;) {
    const next = steps.next();
    if (next.done) return { result: next.value, turns };
    turns++;
  }
};

const entityTotals = (id: number | string, countedPlays: number) => ({
  id,
  sortKey: "b",
  countedPlays,
  listenedMs: 0,
  latestPlayAt: 0,
});

describe("rankEntityPlays", () => {
  test("a full tie goes to Library ids, the lowest first, then online ids in order", () => {
    const tied = [
      entityTotals("album:b", 1),
      entityTotals(12, 1),
      entityTotals("album:a", 1),
      entityTotals(3, 1),
    ];
    const expected = [3, 12, "album:a", "album:b"];
    assert.deepEqual(
      rankEntityPlays(tied, STATS_TOP).map((entry) => entry.id),
      expected,
    );
    assert.deepEqual(
      rankEntityPlays(tied.toReversed(), STATS_TOP).map((entry) => entry.id),
      expected,
    );
  });
});

describe("rankEntityPlaysSteps", () => {
  test("ranks online artists among Library ones, in steps, a Library id first on a full tie", () => {
    const { result, turns } = runSteps(
      rankEntityPlaysSteps(
        [
          entityTotals("artist:a", 2),
          entityTotals(7, 2),
          entityTotals("artist:never", 0),
          entityTotals(3, 5),
          entityTotals("artist:c", 9),
        ],
        3,
      ),
    );
    assert.deepEqual(
      result.map((entry) => entry.id),
      ["artist:c", 3, 7],
    );
    assert.ok(turns >= 5);
  });
});

describe("album and artist rankings", () => {
  // Jazz Hits is a compilation (album artist "Various Artists", id 99): its
  // tracks are by Miles Davis and John Coltrane.
  const credits = [
    credit(kindOfBlue, miles, { countedPlays: 3, listenedMs: 600_000, latestPlayAt: 5_000 }),
    credit(jazzHits, miles, { countedPlays: 2, listenedMs: 300_000, latestPlayAt: 9_000 }),
    credit(jazzHits, coltrane, { countedPlays: 4, listenedMs: 700_000, latestPlayAt: 2_000 }),
    credit(kindOfBlue, evans, { countedPlays: 0, listenedMs: 0, latestPlayAt: 0 }),
  ];

  test("an album sums the plays of all its tracks, whoever plays on them", () => {
    assert.deepEqual(rankPlays(albumPlayTotals(credits), STATS_TOP), [
      {
        id: jazzHits.id,
        sortKey: "jazz hits",
        countedPlays: 6,
        listenedMs: 1_000_000,
        latestPlayAt: 9_000,
      },
      {
        id: kindOfBlue.id,
        sortKey: "kind of blue",
        countedPlays: 3,
        listenedMs: 600_000,
        latestPlayAt: 5_000,
      },
    ]);
  });

  test("artists are credited by track artist, so a compilation credits its real artists", () => {
    const ranking = rankPlays(artistPlayTotals(credits), STATS_TOP);
    assert.deepEqual(ranking, [
      {
        id: miles.id,
        sortKey: "davis, miles",
        countedPlays: 5,
        listenedMs: 900_000,
        latestPlayAt: 9_000,
      },
      {
        id: coltrane.id,
        sortKey: "coltrane, john",
        countedPlays: 4,
        listenedMs: 700_000,
        latestPlayAt: 2_000,
      },
    ]);
    assert.ok(!ranking.some((entry) => entry.id === 99), "Various Artists is never credited");
  });

  test("a collaboration's plays count once for its album and for each of its artists", () => {
    const positions = { id: 3, sort: "positions" };
    const ariana = { id: 20, sort: "grande, ariana" };
    const doja = { id: 21, sort: "doja cat" };
    // "motive" by "Ariana Grande, Doja Cat", played twice, and "34+35" by Ariana alone.
    const collab = [
      credit(positions, ariana, { countedPlays: 3, listenedMs: 540_000, latestPlayAt: 7_000 }),
      credit(positions, doja, {
        primary: false,
        countedPlays: 2,
        listenedMs: 360_000,
        latestPlayAt: 7_000,
      }),
    ];

    assert.deepEqual(albumPlayTotals(collab), [
      {
        id: positions.id,
        sortKey: "positions",
        countedPlays: 3,
        listenedMs: 540_000,
        latestPlayAt: 7_000,
      },
    ]);
    assert.deepEqual(
      rankPlays(artistPlayTotals(collab), STATS_TOP).map((entry) => [entry.id, entry.countedPlays]),
      [
        [ariana.id, 3],
        [doja.id, 2],
      ],
    );
  });

  test("albums and artists rank and cut like songs", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      credit(
        { id: i + 1, sort: `album ${i}` },
        { id: 100 + i, sort: `artist ${i}` },
        {
          countedPlays: 50 - i,
        },
      ),
    );
    assert.deepEqual(
      ids(rankPlays(albumPlayTotals(many), STATS_TOP)),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    );
    assert.deepEqual(ids(rankPlays(artistPlayTotals(many), 3)), [100, 101, 102]);
  });

  test("nothing played, nothing ranked", () => {
    assert.deepEqual(albumPlayTotals([]), []);
    assert.deepEqual(artistPlayTotals([]), []);
  });

  test("in steps, albums and artists sum as the whole sums do, a step per credited row", () => {
    const positions = { id: 3, sort: "positions" };
    const other = { id: 4, sort: "other" };
    const ariana = { id: 20, sort: "grande, ariana" };
    const doja = { id: 21, sort: "doja cat" };
    const credits = [
      credit(positions, ariana, { countedPlays: 3, listenedMs: 540_000, latestPlayAt: 7_000 }),
      credit(positions, doja, { primary: false, countedPlays: 2, latestPlayAt: 7_000 }),
      credit(other, doja, { countedPlays: 5, listenedMs: 9, latestPlayAt: 9_000 }),
    ];
    const count = (steps: Generator<void, unknown>) => {
      let n = 0;
      while (!steps.next().done) n++;
      return n;
    };
    assert.deepEqual(finishSteps(albumPlayTotalsSteps(credits)), albumPlayTotals(credits));
    assert.deepEqual(finishSteps(artistPlayTotalsSteps(credits)), artistPlayTotals(credits));
    assert.ok(count(albumPlayTotalsSteps(credits)) >= credits.length);
    assert.ok(count(artistPlayTotalsSteps(credits)) >= credits.length);
  });
});
