import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  isMadeForYouId,
  madeForYouCardName,
  madeForYouEmpty,
  madeForYouHomeCards,
  madeForYouName,
  madeForYouPlaylists,
  madeForYouSongsToRead,
  madeForYouSummary,
  smartPlaylistSwitches,
  smartPlaylistsInPlaylists,
  throwbackWindow,
  throwbackWindows,
  type MadeForYouInputs,
  type MadeForYouPlaylist,
  type ThrowbackPlay,
} from "./index.ts";
import { inZone, zoned } from "./testZone.ts";

interface Song {
  readonly id: number;
  readonly addedAt: number;
}

interface Video {
  readonly videoId: string;
}

// Local days around a daylight-saving change: New York moved its clocks on 8 March 2026.
const NEW_YORK = "America/New_York";
// Register here so node:test attributes the timing to this file.
const test = (name: string, run: () => void | Promise<void>) =>
  nodeTest(name, inZone(NEW_YORK, run));

const at = (year: number, month: number, day: number, hour = 0, minute = 0) =>
  zoned(NEW_YORK, () => new Date(year, month - 1, day, hour, minute).getTime());

const NOW = at(2026, 12, 19, 15);
/** Every Library song the tests play: added long ago, newer ids added later. */
const song = (id: number): Song => ({ id, addedAt: at(2020, 1, 1) + id });

const played = (id: number, when: number, imported = false): ThrowbackPlay<Video> => ({
  ...song(id),
  at: when,
  imported,
});

/** [count] plays of each of [ids] at [when], a minute apart. */
const plays = (ids: readonly number[], when: number, count = 1): ThrowbackPlay<Video>[] =>
  ids.flatMap((id) =>
    Array.from({ length: count }, (_, index) => played(id, when + index * 60_000)),
  );

const inputs = (
  over: Partial<MadeForYouInputs<Song, Video>> = {},
): MadeForYouInputs<Song, Video> => {
  const base: MadeForYouInputs<Song, Video> = {
    now: NOW,
    arrived: [],
    listening: [],
    rows: new Map(),
    disliked: () => false,
    dislikedStream: () => false,
    ytMusic: true,
    releases: null,
    chart: null,
    chartCopies: { byVideo: new Map(), byRecording: new Map() },
    ...over,
  };
  // Every picked song's row is read, as the app reads them before drawing.
  const rows = new Map(
    madeForYouSongsToRead(base).map((id) => [id, base.rows.get(id) ?? song(id)] as const),
  );
  return { ...base, rows: over.rows ?? rows };
};

const throwbacks = (over: Partial<MadeForYouInputs<Song, Video>> = {}) =>
  madeForYouPlaylists(inputs(over)).filter((playlist) => playlist.id.startsWith("throwback-"));

const ids = (playlist: MadeForYouPlaylist<Song, Video> | undefined) =>
  (playlist?.songs ?? []).map((entry) =>
    entry.source === "library" ? entry.track.id : entry.song.videoId,
  );

/** [count] plays of the streamed song [videoId] (the Library lacks it) at [when], a minute apart. */
const streamedPlays = (videoId: string, when: number, count = 1): ThrowbackPlay<Video>[] =>
  Array.from({ length: count }, (_, index) => ({
    stream: { videoId },
    at: when + index * 60_000,
    imported: false,
  }));

const FIVE = [1, 2, 3, 4, 5];

test("a step's week is 7 local calendar days centred on today minus the step", () => {
  const week = throwbackWindow(NOW, { unit: "year", count: 1 });
  assert.equal(week.id, "throwback-1y");
  assert.equal(week.start, at(2025, 12, 16));
  assert.equal(week.end, at(2025, 12, 23));
  const month = throwbackWindow(NOW, { unit: "month", count: 1 });
  assert.equal(month.id, "throwback-1m");
  assert.equal(month.start, at(2026, 11, 16));
  assert.equal(month.end, at(2026, 11, 23));
});

test("31 Mar minus 1 month is the last day of February", () => {
  const week = throwbackWindow(at(2026, 3, 31, 10), { unit: "month", count: 1 });
  assert.equal(week.start, at(2026, 2, 25));
  assert.equal(week.end, at(2026, 3, 4));
  // A leap year's February has its 29th.
  const leap = throwbackWindow(at(2028, 3, 31, 10), { unit: "month", count: 1 });
  assert.equal(leap.start, at(2028, 2, 26));
  assert.equal(leap.end, at(2028, 3, 4));
});

test("29 Feb minus 1 year is 28 Feb", () => {
  const week = throwbackWindow(at(2028, 2, 29, 10), { unit: "year", count: 1 });
  assert.equal(week.start, at(2027, 2, 25));
  assert.equal(week.end, at(2027, 3, 4));
});

test("a week across a daylight-saving change runs midnight to midnight, 7 calendar days", () => {
  const week = throwbackWindow(at(2026, 4, 8, 9), { unit: "month", count: 1 });
  assert.equal(week.start, at(2026, 3, 5));
  assert.equal(week.end, at(2026, 3, 12));
  // The clocks went forward on 8 March: the week is an hour short of 7 × 24 h.
  assert.equal(week.end - week.start, 7 * 86_400_000 - 3_600_000);
  const listed = throwbacks({
    now: at(2026, 4, 8, 9),
    throwbacks: {
      oldestPlayAt: at(2025, 1, 1),
      plays: [
        ...plays(FIVE, at(2026, 3, 8, 12)),
        played(6, at(2026, 3, 11, 23, 30)),
        played(7, at(2026, 3, 12, 0, 30)),
        played(8, at(2026, 3, 4, 23, 59)),
        played(9, at(2026, 3, 5)),
      ],
    },
  });
  const step = listed.find((playlist) => playlist.id === "throwback-1m");
  assert.deepEqual(new Set(ids(step)), new Set([1, 2, 3, 4, 5, 6, 9]));
});

test("steps run 1, 3, 6 months then 1, 2, 3… years while their week ends after the oldest play", () => {
  const oldestPlayAt = at(2023, 12, 20, 18);
  assert.deepEqual(
    throwbackWindows(NOW, oldestPlayAt).map((week) => week.id),
    [
      "throwback-1m",
      "throwback-3m",
      "throwback-6m",
      "throwback-1y",
      "throwback-2y",
      "throwback-3y",
    ],
  );
  // The 3-year week ended at 23 Dec 2023's midnight: a first play from then on leaves it out.
  assert.equal(throwbackWindows(NOW, at(2023, 12, 23)).at(-1)?.id, "throwback-2y");
  assert.deepEqual(throwbackWindows(NOW, null), []);
});

test("month steps count only plays Wave recorded, year steps BlackPlayer's imported plays too", () => {
  const listed = throwbacks({
    throwbacks: {
      oldestPlayAt: at(2020, 1, 1),
      plays: [
        ...plays(FIVE, at(2026, 11, 18)).map((play) => ({ ...play, imported: true })),
        ...plays(FIVE, at(2025, 12, 18)).map((play) => ({ ...play, imported: true })),
      ],
    },
  });
  assert.deepEqual(
    listed.map((playlist) => playlist.id),
    ["throwback-1y"],
  );
  assert.deepEqual(ids(listed[0]), [5, 4, 3, 2, 1]);
  // Both kinds in each week: the month counts Wave's plays alone, the year both.
  const both = throwbacks({
    throwbacks: {
      oldestPlayAt: at(2020, 1, 1),
      plays: [
        ...plays(FIVE, at(2026, 11, 18)),
        ...plays([1], at(2026, 11, 19), 3).map((play) => ({ ...play, imported: true })),
        ...plays(FIVE, at(2025, 12, 18)),
        ...plays([1], at(2025, 12, 19), 3).map((play) => ({ ...play, imported: true })),
      ],
    },
  });
  assert.deepEqual(
    both.map((playlist) => [playlist.id, playlist.songs[0]?.plays]),
    [
      ["throwback-1m", 1],
      ["throwback-1y", 4],
    ],
  );
});

test("a song only streamed counts as in Stats: a YT Music row with its plays that week", () => {
  const history = {
    oldestPlayAt: at(2020, 1, 1),
    plays: [...plays([1, 2, 3, 4], at(2025, 12, 18)), ...streamedPlays("s", at(2025, 12, 18), 3)],
  };
  const [step] = throwbacks({ throwbacks: history });
  assert.equal(step?.id, "throwback-1y");
  assert.deepEqual(ids(step), ["s", 4, 3, 2, 1]);
  assert.equal(step?.songs[0]?.source, "stream");
  assert.equal(step?.songs[0]?.plays, 3);
  // A streamed song ties after the Library's.
  const tie = throwbacks({
    throwbacks: {
      ...history,
      plays: [...plays(FIVE, at(2025, 12, 18)), ...streamedPlays("s", at(2025, 12, 18))],
    },
  });
  assert.equal(ids(tie[0]).at(-1), "s");
  // Disliked, or with YT Music off (nothing streams), it is out and the week has 4.
  assert.deepEqual(
    throwbacks({ throwbacks: history, dislikedStream: (streamed) => streamed.videoId === "s" }),
    [],
  );
  assert.deepEqual(throwbacks({ throwbacks: history, ytMusic: false }), []);
  // Home reads Library rows only.
  assert.deepEqual(
    madeForYouSongsToRead({
      now: NOW,
      listening: [],
      disliked: () => false,
      throwbacks: history,
    }).toSorted(),
    [1, 2, 3, 4],
  );
});

test("Home reads the rows of the Library songs a step can keep, whatever streams' dislikes", () => {
  // 25 streamed songs played more than 25 Library songs: if the streams are disliked, all 25
  // Library songs make the step, so their rows are read.
  const library = Array.from({ length: 25 }, (_, index) => 100 + index);
  const history = {
    oldestPlayAt: at(2020, 1, 1),
    plays: [
      ...plays(library, at(2025, 12, 18)),
      ...Array.from({ length: 25 }, (_, index) =>
        streamedPlays(`s${index}`, at(2025, 12, 18), 2),
      ).flat(),
    ],
  };
  assert.equal(
    madeForYouSongsToRead({ now: NOW, listening: [], disliked: () => false, throwbacks: history })
      .length,
    25,
  );
  const [step] = throwbacks({ throwbacks: history, dislikedStream: () => true });
  assert.deepEqual(new Set(ids(step)), new Set(library));
});

test("a step exists on a day its week has 5 distinct songs; with 4 it has no card and isn't there", () => {
  const four = { oldestPlayAt: at(2020, 1, 1), plays: plays([1, 2, 3, 4], at(2025, 12, 18), 3) };
  assert.deepEqual(throwbacks({ throwbacks: four }), []);
  const five = { oldestPlayAt: at(2020, 1, 1), plays: plays(FIVE, at(2025, 12, 18)) };
  const all = madeForYouPlaylists(inputs({ throwbacks: five }));
  assert.equal(all[0]?.id, "throwback-1y");
  assert.equal(madeForYouHomeCards(all)[0]?.id, "throwback-1y");
});

test("a step switched on in Playlists stays below 5 songs, with no Home card, and empty too", () => {
  const shown = ["throwback-1y", "throwback-1m", "throwback-9y"];
  const all = madeForYouPlaylists(
    inputs({
      shown,
      throwbacks: { oldestPlayAt: at(2020, 1, 1), plays: plays([1, 2, 3, 4], at(2025, 12, 18)) },
    }),
  );
  const steps = all.filter((playlist) => playlist.id.startsWith("throwback-"));
  assert.deepEqual(
    steps.map((playlist) => [playlist.id, playlist.songs.length]),
    [
      ["throwback-1m", 0],
      ["throwback-1y", 4],
    ],
  );
  assert.ok(madeForYouHomeCards(all).every((playlist) => !playlist.id.startsWith("throwback-")));
  // Playlists (and the car, which lists the same) keep both, each step with its own switch.
  assert.deepEqual(
    smartPlaylistsInPlaylists(all, shown, true).map((playlist) => playlist.id),
    ["throwback-1m", "throwback-1y"],
  );
  assert.deepEqual(
    smartPlaylistSwitches(steps, shown, true).map((row) => [row.id, row.on]),
    [
      ["throwback-1m", true],
      ["throwback-1y", true],
    ],
  );
  // A shown step before the oldest play isn't there: its week has nothing to show, ever.
  assert.ok(!steps.some((playlist) => playlist.id === "throwback-9y"));
});

test("songs go by plays that week, then the latest play that week, then newest added; 25 at most", () => {
  const week = at(2025, 12, 17);
  const listed = throwbacks({
    throwbacks: {
      oldestPlayAt: at(2020, 1, 1),
      plays: [
        ...plays([1], week, 9),
        ...plays([2], week, 3),
        ...plays([3], week + 3_600_000, 3),
        ...plays([4, 5], week, 2),
        ...plays(
          Array.from({ length: 30 }, (_, index) => 100 + index),
          week,
        ),
        // Plays outside the week don't count for it.
        ...plays([2], at(2025, 12, 23), 9),
      ],
    },
  });
  const step = listed.find((playlist) => playlist.id === "throwback-1y")!;
  assert.equal(step.songs.length, 25);
  assert.deepEqual(ids(step).slice(0, 6), [1, 3, 2, 5, 4, 129]);
  assert.deepEqual(
    step.songs.slice(0, 5).map((entry) => entry.plays),
    [9, 3, 3, 2, 2],
  );
});

test("a disliked song is never in a step, nor counts toward its 5", () => {
  const listed = throwbacks({
    disliked: (picked) => picked.id === 3,
    throwbacks: {
      oldestPlayAt: at(2020, 1, 1),
      plays: plays([...FIVE, 6], at(2025, 12, 18)),
    },
  });
  assert.deepEqual(ids(listed[0]), [6, 5, 4, 2, 1]);
  const five = throwbacks({
    disliked: (picked) => picked.id === 3,
    throwbacks: { oldestPlayAt: at(2020, 1, 1), plays: plays(FIVE, at(2025, 12, 18)) },
  });
  assert.deepEqual(five, []);
});

test("the list moves at local midnight, when each week moves a day", () => {
  const history = {
    oldestPlayAt: at(2020, 1, 1),
    plays: [...plays(FIVE, at(2025, 12, 17)), played(6, at(2025, 12, 16, 12))],
  };
  assert.deepEqual(
    new Set(ids(throwbacks({ now: at(2026, 12, 19, 23, 59), throwbacks: history })[0])),
    new Set([1, 2, 3, 4, 5, 6]),
  );
  assert.deepEqual(
    new Set(ids(throwbacks({ now: at(2026, 12, 20, 0, 1), throwbacks: history })[0])),
    new Set(FIVE),
  );
});

test("steps come first in Home's order, the most recent first", () => {
  const all = madeForYouPlaylists(
    inputs({
      throwbacks: {
        oldestPlayAt: at(2020, 1, 1),
        plays: [
          ...plays(FIVE, at(2024, 12, 18)),
          ...plays(FIVE, at(2026, 6, 18)),
          ...plays(FIVE, at(2026, 11, 18)),
        ],
      },
    }),
  );
  assert.deepEqual(all.map((playlist) => playlist.id).slice(0, 4), [
    "throwback-1m",
    "throwback-6m",
    "throwback-2y",
    "releases-for-you",
  ]);
});

test("Home reads the rows of each step's picked songs, never the whole week's", () => {
  const read = madeForYouSongsToRead({
    now: NOW,
    listening: [],
    disliked: () => false,
    throwbacks: {
      oldestPlayAt: at(2020, 1, 1),
      plays: [
        ...plays(
          Array.from({ length: 40 }, (_, index) => 100 + index),
          at(2025, 12, 18),
        ),
        ...plays([1, 2], at(2024, 12, 18)),
      ],
    },
  });
  assert.equal(read.length, 25);
  assert.ok(!read.includes(1));
});

test("a step's id is its own, and only real steps are ids", () => {
  for (const id of [
    "throwback-1m",
    "throwback-3m",
    "throwback-6m",
    "throwback-1y",
    "throwback-12y",
  ])
    assert.ok(isMadeForYouId(id), id);
  for (const id of ["throwback-2m", "throwback-0y", "throwback-01y", "throwback-1", "throwback-y"])
    assert.ok(!isMadeForYouId(id), id);
});

test("a step's name keeps its step together; its Home card puts the step first", () => {
  assert.equal(madeForYouName("throwback-1y", en), "Throwbacks · 1\u00a0year\u00a0ago");
  assert.equal(madeForYouName("throwback-3m", en), "Throwbacks · 3\u00a0months\u00a0ago");
  assert.equal(madeForYouName("throwback-1m", en), "Throwbacks · 1\u00a0month\u00a0ago");
  assert.equal(madeForYouName("throwback-1y", ptBR), "Lembranças · há\u00a01\u00a0ano");
  assert.equal(madeForYouName("throwback-2y", ptBR), "Lembranças · há\u00a02\u00a0anos");
  assert.equal(madeForYouName("throwback-1m", ptBR), "Lembranças · há\u00a01\u00a0mês");
  assert.equal(madeForYouName("throwback-6m", ptBR), "Lembranças · há\u00a06\u00a0meses");
  assert.deepEqual(madeForYouCardName("throwback-1y", ptBR), {
    title: "Há\u00a01\u00a0ano",
    line: "Lembranças",
  });
  assert.deepEqual(madeForYouCardName("throwback-3m", en), {
    title: "3\u00a0months\u00a0ago",
    line: "Throwbacks",
  });
  assert.deepEqual(madeForYouCardName("just-arrived", en), { title: "Just arrived", line: null });
});

test("a step's summary names its week, the year only when it isn't this one", () => {
  assert.equal(madeForYouSummary("throwback-1y", ptBR, NOW), "Semana de 16–22 dez 2025");
  assert.equal(madeForYouSummary("throwback-1y", en, NOW), "Week of Dec 16–22, 2025");
  assert.equal(madeForYouSummary("throwback-1m", ptBR, NOW), "Semana de 16–22 nov");
  // A week across two months names both.
  const now = at(2026, 12, 2, 10);
  assert.equal(madeForYouSummary("throwback-1m", ptBR, now), "Semana de 30 out–5 nov");
  assert.equal(madeForYouSummary("throwback-1m", en, now), "Week of Oct 30–Nov 5");
  // And across two years, both years.
  assert.equal(
    madeForYouSummary("throwback-1y", en, at(2027, 1, 1, 10)),
    "Week of Dec 29, 2025–Jan 4, 2026",
  );
  // Other playlists keep their own line.
  assert.equal(madeForYouSummary("just-arrived", en, NOW), en.madeForYou.summary.justArrived);
});

test("an empty step says which days had nothing", () => {
  const now = at(2026, 12, 17, 10);
  assert.equal(
    madeForYouEmpty("throwback-1m", ptBR, now),
    "Você não tocou nada entre 14 e 20 de nov.",
  );
  assert.equal(
    madeForYouEmpty("throwback-1m", en, now),
    "You didn't play anything between Nov 14 and Nov 20.",
  );
  assert.equal(
    madeForYouEmpty("throwback-1m", ptBR, at(2026, 12, 2, 10)),
    "Você não tocou nada entre 30 de out. e 5 de nov.",
  );
  assert.equal(madeForYouEmpty("never-played", en, now), en.madeForYou.empty.neverPlayed);
});
