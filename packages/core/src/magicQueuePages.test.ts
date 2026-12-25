import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  finishSteps,
  MAGIC_QUEUE_PAGES,
  MAGIC_QUEUE_SAMPLE,
  magicArtistKey,
  magicQueueDrawsEvenly,
  magicQueuePages,
  magicQueueSampleAsks,
  magicQueuePopularitySteps,
  magicQueuePagesStand,
  magicQueueShortlist,
  tasteProfile,
  type CatalogSong,
  type MagicQueuePagesDraw,
  type MagicQueuePagesPool,
  type MagicQueueSeedId,
  type MagicQueueShortlist,
  type RandomSource,
  type TasteProfile,
} from "./index.ts";

/** A seeded random source (mulberry32): the same draws on every run. */
const seeded = (seed: number): RandomSource => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const range = (from: number, count: number): number[] =>
  Array.from({ length: count }, (_, place) => from + place);

/** Songs 1–[played] played, the next [fresh] never played. */
const library = (played: number, fresh: number): MagicQueuePagesPool => ({
  trackIds: range(1, played + fresh),
  videoIds: [],
  played: new Set(range(1, played)),
});

const unplayed = (pool: MagicQueuePagesPool, page: readonly MagicQueueSeedId[]): number =>
  page.filter((id) => !(pool.played?.has(id) ?? false)).length;

const draw = (level: 0 | 1 | 2 | 3 | 4 | 5, popularity: 1 | 2 | 3 | 4 | 5 = 3, seed = 1) => ({
  level,
  popularity,
  random: seeded(seed),
});

/** What a listener brings to a draw: who made each song (absent: an artist of its own), their taste. */
interface Listener {
  readonly artistsOf?: (id: MagicQueueSeedId) => readonly string[] | undefined;
  readonly taste?: TasteProfile;
}

const pagesFrom = (shortlist: MagicQueueShortlist, { artistsOf, taste }: Listener) =>
  magicQueuePages(
    shortlist,
    new Map(
      shortlist.ids.flatMap((id) => {
        const artists = artistsOf === undefined ? [`Artist ${id}`] : artistsOf(id);
        return artists === undefined ? [] : [[id, artists]];
      }),
    ),
    taste,
  );

/** The row's pages drawn from [pool], keeping the songs of [kept]. */
const pagesOf = (
  pool: MagicQueuePagesPool,
  levels: MagicQueuePagesDraw,
  kept?: readonly (readonly MagicQueueSeedId[])[],
  listener: Listener = {},
) =>
  pagesFrom(
    magicQueueShortlist(
      pool,
      levels,
      kept === undefined ? { kind: "fresh" } : { kind: "keep", pages: kept },
    ),
    listener,
  );

/** [pages] with the one at [index] drawn again from [pool]. */
const redraw = (
  pool: MagicQueuePagesPool,
  levels: MagicQueuePagesDraw,
  pages: readonly (readonly MagicQueueSeedId[])[],
  index: number | "all",
  listener: Listener = {},
) => pagesFrom(magicQueueShortlist(pool, levels, { kind: "redraw", pages, index }), listener);

describe("magicQueuePages", () => {
  test("three pages of nine, no song twice across the 27", () => {
    const pool = library(40, 40);
    const pages = pagesOf(pool, draw(3));
    assert.equal(MAGIC_QUEUE_PAGES, 3);
    assert.deepEqual(
      pages.map((page) => page.length),
      [9, 9, 9],
    );
    assert.equal(new Set(pages.flat()).size, 27);
  });

  test("each page's never-played share follows New music, 0% to 100%", () => {
    const pool = library(40, 40);
    const shares = ([0, 1, 2, 3, 4, 5] as const).map((level) =>
      pagesOf(pool, draw(level)).map((page) => unplayed(pool, page)),
    );
    assert.deepEqual(shares, [
      [0, 0, 0],
      [2, 2, 2],
      [4, 4, 4],
      [5, 5, 5],
      [7, 7, 7],
      [9, 9, 9],
    ]);
  });

  test("at 0%, known songs fill first and new songs only make up a shortfall", () => {
    const enoughKnown = library(30, 0);
    assert.deepEqual(
      pagesOf(enoughKnown, draw(0)).map((page) => unplayed(enoughKnown, page)),
      [0, 0, 0],
    );
    const fewKnown = library(3, 20);
    assert.deepEqual(
      pagesOf(fewKnown, draw(0)).map((page) => [page.length, unplayed(fewKnown, page)]),
      [
        [9, 6],
        [9, 9],
        [5, 5],
      ],
    );
  });

  test("when the never-played or the played songs run short, the others fill the page", () => {
    const fewNew = library(30, 3);
    assert.deepEqual(
      pagesOf(fewNew, draw(5)).map((page) => [page.length, unplayed(fewNew, page)]),
      [
        [9, 3],
        [9, 0],
        [9, 0],
      ],
    );
    const allNew = library(0, 30);
    assert.deepEqual(
      pagesOf(allNew, draw(1)).map((page) => page.length),
      [9, 9, 9],
    );
  });

  test("Popularity favours hits at one end and deep cuts at the other", () => {
    // Songs 1–20 are hits, 21–40 deep cuts, all played.
    const pool: MagicQueuePagesPool = {
      trackIds: range(1, 40),
      videoIds: [],
      played: new Set(range(1, 40)),
      popularityOf: (id) => (typeof id === "number" && id <= 20 ? 1 : 0),
    };
    const hitsOnFirstPage = (step: 1 | 3 | 5): number => {
      let hits = 0;
      for (let seed = 1; seed <= 200; seed++)
        hits += pagesOf(pool, draw(3, step, seed))[0]!.filter(
          (id) => typeof id === "number" && id <= 20,
        ).length;
      return hits / (200 * 9);
    };
    assert.ok(hitsOnFirstPage(1) > 0.75, `hits ${hitsOnFirstPage(1)}`);
    assert.ok(hitsOnFirstPage(5) < 0.25, `hits ${hitsOnFirstPage(5)}`);
    const balanced = hitsOnFirstPage(3);
    assert.ok(balanced > 0.4 && balanced < 0.6, `hits ${balanced}`);
  });

  test("a small pool fills the pages in order and leaves out a page with fewer than three", () => {
    assert.deepEqual(
      pagesOf(library(10, 10), draw(3)).map((page) => page.length),
      [9, 9],
    );
    assert.deepEqual(
      pagesOf(library(11, 10), draw(3)).map((page) => page.length),
      [9, 9, 3],
    );
    assert.deepEqual(
      pagesOf(library(2, 0), draw(3)).map((page) => page.length),
      [2],
    );
    assert.deepEqual(pagesOf(library(0, 0), draw(3)), []);
  });

  test("playlist entries are drawn with the Library's songs, and disliked ones never", () => {
    const pool: MagicQueuePagesPool = {
      trackIds: [1, 2],
      videoIds: ["a", "b", "c"],
      disliked: new Set(["2", "yt:b"]),
    };
    assert.deepEqual(pagesOf(pool, draw(5)).flat().map(String).toSorted(), ["1", "a", "c"]);
  });

  test("kept pages keep their surviving songs in their places and refill the others", () => {
    const pool = library(40, 40);
    const before = pagesOf(pool, draw(3));
    const gone = before[1]![4]!;
    const after = pagesOf(
      { ...pool, trackIds: pool.trackIds.filter((id) => id !== gone) },
      draw(3, 3, 7),
      before,
    );
    assert.deepEqual(after[0], before[0]);
    assert.deepEqual(after[2], before[2]);
    assert.deepEqual(
      after[1]!.filter((_, place) => place !== 4),
      before[1]!.filter((_, place) => place !== 4),
    );
    assert.notEqual(after[1]![4], gone);
    assert.equal(new Set(after.flat()).size, 27);
  });

  test("a kept page left too short takes later pages' songs, so no page moves", () => {
    const before = [range(1, 9), range(10, 9), range(19, 9)];
    // Seven songs of the middle page leave the pool, and nothing new is left to fill them.
    const pool: MagicQueuePagesPool = {
      trackIds: [...range(1, 9), 10, 11, ...range(19, 9)],
      videoIds: [],
    };
    const after = pagesOf(pool, draw(3), before);
    assert.deepEqual(after[0], before[0]);
    assert.deepEqual(after[1]!.slice(0, 2), [10, 11]);
    assert.deepEqual(
      after.map((page) => page.length),
      [9, 9],
    );
    assert.equal(new Set(after.flat()).size, 18);
  });

  test("an emptied first page takes later pages' songs rather than the second moving up", () => {
    const before = [range(1, 9), range(10, 9), range(19, 9)];
    const pool: MagicQueuePagesPool = { trackIds: range(10, 18), videoIds: [] };
    const after = pagesOf(pool, draw(3), before);
    assert.deepEqual(after[1], before[1]);
    assert.deepEqual(
      after.map((page) => page.length),
      [9, 9],
    );
    assert.deepEqual(new Set(after[0]), new Set(before[2]));
  });

  test("at the middle Popularity every song is as likely, and popularity isn't asked", () => {
    const pool: MagicQueuePagesPool = {
      trackIds: range(1, 20),
      videoIds: range(21, 20).map(String),
      popularityOf: () => assert.fail("no popularity at the middle step"),
    };
    const firstPage = new Map<MagicQueueSeedId, number>();
    for (let seed = 1; seed <= 2000; seed++)
      for (const id of pagesOf(pool, draw(3, 3, seed))[0]!)
        firstPage.set(id, (firstPage.get(id) ?? 0) + 1);
    assert.equal(firstPage.size, 40);
    // Nine of forty on the first page: each song about 450 times in 2,000 draws.
    for (const [id, times] of firstPage) assert.ok(Math.abs(times - 450) < 90, `${id}: ${times}`);
    assert.equal(magicQueueDrawsEvenly(3), true);
    assert.equal(magicQueueDrawsEvenly(1), false);
    assert.equal(magicQueueDrawsEvenly(5), false);
  });

  test("a sample of the playlists' videos stands for all of them, each as likely", () => {
    // 10 never-played files and 990 never-played videos, of which the sample holds a shortlist.
    const sample = (seed: number): MagicQueuePagesPool => {
      const random = seeded(seed + 10_000);
      const videos = range(1, 990).map((n) => `v${n}`);
      for (let at = 0; at < MAGIC_QUEUE_SAMPLE; at++) {
        const swap = at + Math.floor(random() * (videos.length - at));
        [videos[at], videos[swap]] = [videos[swap]!, videos[at]!];
      }
      return {
        trackIds: range(1, 10),
        videoIds: [],
        videoSample: { size: 990, videoIds: videos.slice(0, MAGIC_QUEUE_SAMPLE) },
      };
    };
    let files = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const pool = sample(seed);
      const pages = pagesOf(pool, draw(3, 3, seed));
      assert.deepEqual(
        pages.map((page) => page.length),
        [9, 9, 9],
      );
      assert.equal(new Set(pages.flat()).size, 27);
      const drawn = pages.flat().filter((id) => typeof id === "string");
      assert.ok(drawn.every((id) => pool.videoSample!.videoIds.includes(id)));
      files += pages.flat().length - drawn.length;
    }
    // 27 of 1,000 songs each draw, 1% of them files: about 108 files in 400 draws.
    assert.ok(files > 70 && files < 150, `${files} files`);
  });

  test("the sample's videos join the listed ones: played, kept and the files", () => {
    const pool: MagicQueuePagesPool = {
      trackIds: [1, 2, 3],
      videoIds: ["played", "kept"],
      played: new Set<MagicQueueSeedId>(["played", 1]),
      videoSample: { size: 2, videoIds: ["x", "y"] },
    };
    const kept = [["kept"]];
    const pages = pagesOf(pool, draw(3), kept);
    assert.equal(pages[0]![0], "kept");
    assert.deepEqual(pages.flat().map(String).toSorted(), [
      "1",
      "2",
      "3",
      "kept",
      "played",
      "x",
      "y",
    ]);
  });

  test("a redraw with a sample brings sampled videos and keeps the other pages", () => {
    const pages = [range(1, 9), range(10, 9), range(19, 9)];
    const pool: MagicQueuePagesPool = {
      trackIds: range(1, 27),
      videoIds: [],
      videoSample: { size: 500, videoIds: range(1, MAGIC_QUEUE_SAMPLE).map((n) => `v${n}`) },
    };
    const redrawn = redraw(pool, draw(3), pages, 1);
    assert.deepEqual(redrawn[0], pages[0]);
    assert.deepEqual(redrawn[2], pages[2]);
    assert.equal(redrawn[1]!.length, 9);
    assert.ok(redrawn[1]!.every((id) => typeof id === "string"));
  });
});

describe("magicQueueShortlist", () => {
  const pool: MagicQueuePagesPool = {
    trackIds: range(1, 20_000),
    videoIds: range(1, 20_000).map((n) => `v${n}`),
    played: new Set(range(1, 9000)),
    popularityOf: (id) => (Number(id) % 100 === 0 ? 1 : 0),
  };

  test("holds the same few songs however big the pool, at every Popularity", () => {
    for (const popularity of [1, 3, 5] as const) {
      const { ids } = magicQueueShortlist(pool, draw(3, popularity), { kind: "fresh" });
      assert.equal(ids.length, 2 * MAGIC_QUEUE_SAMPLE);
      assert.equal(new Set(ids).size, ids.length);
      assert.equal(ids.filter((id) => pool.played!.has(id)).length, MAGIC_QUEUE_SAMPLE);
    }
  });

  test("isn't needed for full pages whose songs are all still there", () => {
    const pages = [range(1, 9), range(10, 9), range(19, 9)];
    assert.equal(magicQueuePagesStand(pool, { kind: "keep", pages }), true);
    const [first, second] = pages as [number[], number[]];
    for (const [kept, from] of [
      [[first, second, range(19, 8)], pool],
      [[first, second], pool],
      [pages, { ...pool, trackIds: range(2, 26) }],
      [pages, { ...pool, disliked: new Set(["5"]) }],
    ] as const)
      assert.equal(magicQueuePagesStand(from, { kind: "keep", pages: kept }), false);
    assert.equal(magicQueuePagesStand(pool, { kind: "redraw", pages, index: 0 }), false);
    assert.equal(magicQueuePagesStand(pool, { kind: "fresh" }), false);
  });

  test("keeps Popularity's lean over the whole pool", () => {
    // One Library song in 100 is a hit weighing 16 times a deep cut: 16 of every 115 drawn.
    const files = { ...pool, videoIds: [] };
    let hits = 0;
    for (let seed = 1; seed <= 100; seed++)
      hits += pagesOf(files, draw(3, 1, seed))
        .flat()
        .filter((id) => Number(id) % 100 === 0).length;
    const share = hits / 2700;
    assert.ok(Math.abs(share - 16 / 115) < 0.03, `${share}`);
  });
});

describe("the draw leans towards what the listener plays", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const NOW = Date.UTC(2026, 11, 1);
  /** An invented Library: 120 artists of ten songs, the first five of the first 60 artists played. */
  const artistOf = (id: MagicQueueSeedId): number => Math.floor((Number(id) - 1) / 10);
  const artistsOf = (id: MagicQueueSeedId) => [`Artist ${artistOf(id)}`];
  const songs = range(1, 1200);
  const songOf = (artist: number, song: number): number => artist * 10 + song;
  const firstFive = (artist: number): number[] => range(songOf(artist, 1), 5);
  /** Artists 0-9 are this month's; the listener loved the other 50 a year ago. */
  const lately = range(0, 10);
  const longAgo = range(10, 50);
  const starred = new Set(lately.flatMap((artist) => [songOf(artist, 1), songOf(artist, 2)]));
  /** Skipped three times this month: songs played before, and one by this month's favorite artist. */
  const skipped = new Set([...range(10, 5).map((artist) => songOf(artist, 1)), songOf(0, 10)]);
  const pool: MagicQueuePagesPool = {
    trackIds: songs,
    videoIds: [],
    played: new Set([...lately, ...longAgo].flatMap(firstFive)),
  };
  const ended = (id: number, daysAgo: number, endReason: "completed" | "skipped") => ({
    trackId: String(id),
    startedAt: NOW - daysAgo * DAY,
    listenedMs: endReason === "completed" ? 180_000 : 5_000,
    endReason,
  });
  const taste = tasteProfile(
    {
      plays: [
        ...lately
          .flatMap(firstFive)
          .flatMap((id) => [3, 10, 20].map((ago) => ended(id, ago, "completed"))),
        ...longAgo
          .flatMap(firstFive)
          .flatMap((id) => [300, 350, 400].map((ago) => ended(id, ago, "completed"))),
        ...[...skipped].flatMap((id) => [2, 5, 9].map((ago) => ended(id, ago, "skipped"))),
      ],
      favorites: [
        ...[...starred].map((id) => ({ trackId: String(id), starredAt: NOW - 10 * DAY })),
        ...longAgo.map((artist) => ({
          trackId: String(songOf(artist, 2)),
          starredAt: NOW - 350 * DAY,
        })),
      ],
      downloads: [],
    },
    (trackId) => ({
      trackId,
      artists: artistsOf(trackId).map(magicArtistKey),
      genre: "rock",
      style: null,
    }),
    NOW,
  );
  /** How often 1,000 draws showed each song. */
  const shows = (listener: Listener): Map<MagicQueueSeedId, number> => {
    const times = new Map<MagicQueueSeedId, number>();
    for (let seed = 1; seed <= 1000; seed++)
      for (const id of pagesOf(pool, draw(3, 3, seed), undefined, {
        artistsOf,
        ...listener,
      }).flat())
        times.set(id, (times.get(id) ?? 0) + 1);
    return times;
  };
  const even = shows({});
  const leaning = shows({ taste });
  const total = (times: ReadonlyMap<MagicQueueSeedId, number>, which: Iterable<number>): number =>
    [...which].reduce((sum, id) => sum + (times.get(id) ?? 0), 0);

  test("recent favorites come up clearly more often than in an even draw", () => {
    assert.ok(
      total(leaning, starred) > 2.5 * total(even, starred),
      `${total(leaning, starred)} of ${total(even, starred)}`,
    );
  });

  test("unplayed songs by the artists they play lately do too", () => {
    const unheard = lately
      .flatMap((artist) => range(songOf(artist, 6), 5))
      .filter((id) => !skipped.has(id));
    assert.ok(
      total(leaning, unheard) > 2.5 * total(even, unheard),
      `${total(leaning, unheard)} of ${total(even, unheard)}`,
    );
  });

  test("a song the listener skips comes up less, one by an artist they love too", () => {
    for (const id of skipped)
      assert.ok(
        total(leaning, [id]) < 0.6 * total(even, [id]),
        `${id}: ${total(leaning, [id])} of ${total(even, [id])}`,
      );
  });

  test("every song keeps a chance", () => {
    assert.equal(leaning.size, songs.length);
  });

  test("New music's share stays the same", () => {
    const pages = pagesOf(pool, draw(3), undefined, { artistsOf, taste });
    assert.deepEqual(
      pages.map((page) => unplayed(pool, page)),
      [5, 5, 5],
    );
  });

  test("a taste that knows none of the songs draws as with none", () => {
    const stranger = {
      at: NOW,
      songs: new Map([["yt:x", 9]]),
      artists: new Map([["x", 9]]),
      genres: new Map([["rock", 90]]),
    };
    assert.deepEqual(
      pagesOf(pool, draw(3), undefined, { artistsOf, taste: stranger }),
      pagesOf(pool, draw(3), undefined, { artistsOf }),
    );
  });

  test("a streamed song leans by its own plays too", () => {
    const videos = range(1, 200).map((n) => `v${n}`);
    const streams: MagicQueuePagesPool = {
      trackIds: [],
      videoIds: videos,
      played: new Set(videos),
    };
    const loved = {
      at: NOW,
      songs: new Map([["yt:v7", 9]]),
      artists: new Map(),
      genres: new Map(),
    };
    let withTaste = 0;
    let without = 0;
    for (let seed = 1; seed <= 300; seed++) {
      withTaste += Number(
        pagesOf(streams, draw(3, 3, seed), undefined, { taste: loved })
          .flat()
          .includes("v7"),
      );
      without += Number(
        pagesOf(streams, draw(3, 3, seed))
          .flat()
          .includes("v7"),
      );
    }
    assert.ok(withTaste > 2 * without, `${withTaste} of ${without}`);
  });
});

describe("one song per artist on a page", () => {
  /** Ten songs an artist, in the order of their ids. */
  const tenEach = (id: MagicQueueSeedId) => [`Artist ${Math.floor((Number(id) - 1) / 10)}`];
  const repeats = (page: readonly MagicQueueSeedId[], artistsOf = tenEach): number =>
    page.length - new Set(page.flatMap(artistsOf)).size;

  test("no artist repeats on a page, drawn fresh, refilled or drawn again", () => {
    // 15 artists of songs played, 15 of songs never played.
    const pool = library(150, 150);
    for (let seed = 1; seed <= 200; seed++) {
      const pages = pagesOf(pool, draw(3, 3, seed), undefined, { artistsOf: tenEach });
      assert.deepEqual(
        pages.map((page) => repeats(page)),
        [0, 0, 0],
      );
      const gone = new Set([pages[0]![2], pages[0]![6]]);
      const left = { ...pool, trackIds: pool.trackIds.filter((id) => !gone.has(id)) };
      const refilled = pagesOf(left, draw(3, 3, seed + 1000), pages, { artistsOf: tenEach });
      assert.deepEqual(
        refilled.map((page) => page.length),
        [9, 9, 9],
      );
      assert.deepEqual(
        refilled.map((page) => repeats(page)),
        [0, 0, 0],
      );
      const redrawn = redraw(pool, draw(3, 3, seed + 2000), pages, 1, { artistsOf: tenEach });
      assert.equal(repeats(redrawn[1]!), 0);
    }
  });

  test("a featured artist counts, whatever the case or accents their name is written in", () => {
    const artistsOf = (id: MagicQueueSeedId) => (id === 1 ? ["Beyoncé"] : ["Someone", "BEYONCE"]);
    const pool = { trackIds: [1, 2, 3, 4, 5, 6], videoIds: ["other"] };
    const artists = (id: MagicQueueSeedId) => (id === "other" ? ["Other"] : artistsOf(id));
    // Only two songs can stand together, so they come before any repeat.
    for (let seed = 1; seed <= 20; seed++)
      assert.ok(
        pagesOf(pool, draw(5, 3, seed), undefined, { artistsOf: artists })[0]!.indexOf("other") < 2,
      );
  });

  test("the few artists the listener has played keep their places from new songs of theirs", () => {
    // Four artists played, two songs each; thirty others never played, and more by those four.
    const artistsOf = (id: MagicQueueSeedId) => [
      Number(id) <= 48 ? `Known ${Number(id) % 4}` : `New ${Number(id) % 30}`,
    ];
    const pool: MagicQueuePagesPool = {
      trackIds: range(1, 100),
      videoIds: [],
      played: new Set(range(1, 8)),
    };
    for (let seed = 1; seed <= 200; seed++)
      assert.equal(
        repeats(pagesOf(pool, draw(3, 3, seed), undefined, { artistsOf })[0]!, artistsOf),
        0,
      );
  });

  test("with too few artists they repeat, and the page stays full at New music's share", () => {
    const pool = library(40, 40);
    const pages = pagesOf(pool, draw(3), undefined, { artistsOf: () => ["Only"] });
    assert.deepEqual(
      pages.map((page) => [page.length, unplayed(pool, page)]),
      [
        [9, 5],
        [9, 5],
        [9, 5],
      ],
    );
  });
});

test("a song whose artists can't be read isn't drawn, and leaves its place on a page kept", () => {
  const artistsOf = (id: MagicQueueSeedId) => (id === 5 ? undefined : [`Artist ${id}`]);
  const pool = library(0, 10);
  assert.ok(!pagesOf(pool, draw(3), undefined, { artistsOf })[0]!.includes(5));
  const kept = pagesOf(pool, draw(3), [[4, 5, 6]], { artistsOf })[0]!;
  assert.deepEqual([kept[0], kept[2], kept.length], [4, 6, 9]);
  assert.ok(!kept.includes(5));
});

describe("magicQueueSampleAsks", () => {
  test("asks the pool about the played and shown videos, and leaves them out of the sample", () => {
    const asks = magicQueueSampleAsks({
      played: new Set<MagicQueueSeedId>([4, "p", "q"]),
      disliked: new Set(["yt:d", "7"]),
      plan: { kind: "keep", pages: [[1, "shown", "p"]] },
    });
    assert.deepEqual(asks.among.toSorted(), ["p", "q", "shown"]);
    assert.deepEqual(asks.leftOut.toSorted(), ["d", "p", "q", "shown"]);
  });
});

describe("a page drawn again", () => {
  test("draws only the page in sight again, with songs no page shows", () => {
    const pool = library(40, 40);
    const pages = pagesOf(pool, draw(3));
    const redrawn = redraw(pool, draw(3, 3, 9), pages, 1);
    assert.deepEqual(redrawn[0], pages[0]);
    assert.deepEqual(redrawn[2], pages[2]);
    assert.equal(redrawn[1]!.length, 9);
    assert.equal(
      redrawn[1]!.filter((id) => pages.flat().includes(id)).length,
      0,
      "the page brings songs none of the pages showed",
    );
    assert.equal(unplayed(pool, redrawn[1]!), 5);
  });

  test("the levels as they are now apply to the redrawn page", () => {
    const pool = library(40, 40);
    const pages = pagesOf(pool, draw(1));
    const redrawn = redraw(pool, draw(5), pages, 0);
    assert.equal(unplayed(pool, pages[0]!), 2);
    assert.equal(unplayed(pool, redrawn[0]!), 9);
  });

  test("with too few other songs, the page takes its own songs back to stay full", () => {
    const pool = library(12, 0);
    const pages = pagesOf(pool, draw(3));
    assert.deepEqual(
      pages.map((page) => page.length),
      [9, 3],
    );
    const redrawn = redraw(pool, draw(3, 3, 4), pages, 0);
    assert.deepEqual(redrawn[1], pages[1]);
    assert.equal(redrawn[0]!.length, 9);
    assert.equal(new Set(redrawn.flat()).size, 12);
  });

  test("all pages drawn again bring only songs none of them showed, at New music's share", () => {
    const pool = library(60, 60);
    const pages = pagesOf(pool, draw(3));
    const redrawn = redraw(pool, draw(3, 3, 9), pages, "all");
    assert.deepEqual(
      redrawn.map((page) => page.length),
      [9, 9, 9],
    );
    assert.equal(new Set([...pages.flat(), ...redrawn.flat()]).size, 54);
    for (const page of redrawn) assert.equal(unplayed(pool, page), 5);
  });

  test("with too few other songs, all pages take shown songs back to stay full", () => {
    const pool = library(30, 0);
    const pages = pagesOf(pool, draw(3));
    const redrawn = redraw(pool, draw(3, 3, 4), pages, "all");
    assert.deepEqual(
      redrawn.map((page) => page.length),
      [9, 9, 9],
    );
    assert.equal(new Set(redrawn.flat()).size, 27, "no song twice");
    const others = pool.trackIds.filter((id) => !pages.flat().includes(id));
    assert.ok(
      others.every((id) => redrawn.flat().includes(id)),
      "the songs not shown come first",
    );
  });

  test("pulls in a row keep New music's share while the pool has enough of each kind", () => {
    for (const [unplayedSongs, playedSongs, level, share] of [
      [30, 200, 5, 9],
      [20, 200, 3, 5],
      [200, 30, 1, 2],
    ] as const) {
      const pool = library(playedSongs, unplayedSongs);
      let pages = pagesOf(pool, draw(level));
      for (let pull = 0; pull < 3; pull++) {
        pages = redraw(pool, draw(level, 3, pull + 2), pages, "all");
        assert.deepEqual(
          pages.map((page) => unplayed(pool, page)),
          [share, share, share],
        );
      }
    }
  });

  test("a small pool drawn again keeps the pages it can fill", () => {
    const pool = library(12, 0);
    const redrawn = redraw(pool, draw(3, 3, 4), pagesOf(pool, draw(3)), "all");
    assert.deepEqual(
      redrawn.map((page) => page.length),
      [9, 3],
    );
    assert.equal(new Set(redrawn.flat()).size, 12);
  });
});

describe("magicQueuePopularitySteps", () => {
  const catalogSong = (videoId: string, radios: number): CatalogSong => ({
    song: {
      videoId,
      title: `Song ${videoId}`,
      artists: ["Someone"],
      album: null,
      albumId: null,
      durationMs: 200_000,
      artworkUrl: null,
      explicit: false,
    },
    firstSeenAt: 0,
    lastSeenAt: 0,
    radios: Array.from({ length: radios }, (_, place) => ({
      seed: `artist ${place}`,
      seedName: `Artist ${place}`,
      lastSeenAt: 0,
    })),
  });

  test("a song more radios carry is more of a hit; one no radio brought is a deep cut", () => {
    const popularity = finishSteps(
      magicQueuePopularitySteps(
        [catalogSong("one", 1), catalogSong("three", 3), catalogSong("none", 0)],
        () => null,
      ),
    );
    assert.equal(popularity("one"), 0.5);
    assert.equal(popularity("three"), 0.875);
    assert.equal(popularity("none"), 0);
    assert.equal(popularity("unknown"), 0);
    assert.equal(popularity(7), 0);
  });

  test("a Library song takes the popularity of the catalog song it is", () => {
    const popularity = finishSteps(
      magicQueuePopularitySteps([catalogSong("a", 1), catalogSong("b", 2)], (song) =>
        song.videoId === "a" || song.videoId === "b" ? { id: 7 } : null,
      ),
    );
    assert.equal(popularity(7), 0.75, "the higher of the two recordings it matches");
  });
});
