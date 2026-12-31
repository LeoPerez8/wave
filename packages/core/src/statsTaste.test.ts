import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  decadeSongs,
  finishSteps,
  playedReleaseKeysSteps,
  playsByDecade,
  releaseYearsSteps,
  statsDecadeRoute,
  statsLibraryHeard,
  statsMusicalAge,
  type PlayedRelease,
  type ReleaseAnswer,
  typedReleaseKey,
} from "./index.ts";

const YEAR = 2026;

const release = (over: Partial<PlayedRelease> = {}): PlayedRelease => ({
  id: 1,
  sortKey: "song",
  countedPlays: 1,
  listenedMs: 180_000,
  latestPlayAt: 0,
  title: "Song",
  artist: "Artist",
  album: "Album",
  inLibrary: true,
  original: null,
  year: null,
  ...over,
});
const answer = (date: string, source: ReleaseAnswer["source"]): ReleaseAnswer => ({
  date,
  source,
  retryAt: null,
});
/** The year [song] is dated by, or undefined when it's left out. */
const yearOf = (
  song: Partial<PlayedRelease>,
  {
    typed = {},
    found,
  }: { typed?: Readonly<Record<string, string>>; found?: ReleaseAnswer | undefined } = {},
) => finishSteps(releaseYearsSteps([release(song)], typed, () => found, YEAR))[0]?.releaseYear;

/** Counted plays by release year, as the age and the decades read them. */
const plays = (years: Readonly<Record<number, number>>) =>
  Object.entries(years).map(([year, countedPlays]) => ({
    releaseYear: Number(year),
    countedPlays,
  }));
/** Ten plays of each year from [from] to [to]. */
const evenly = (from: number, to: number) =>
  plays(Object.fromEntries(Array.from({ length: to - from + 1 }, (_, at) => [from + at, 10])));

describe("the year a song is dated by", () => {
  test("its first release when Wave knows it, else its tag's year", () => {
    assert.equal(yearOf({ original: "1973-03-01", year: 2011 }), 1973);
    assert.equal(yearOf({ year: 2004 }), 2004);
    assert.equal(yearOf({}), undefined);
  });

  test("a date the owner typed wins over both", () => {
    const typed = { [typedReleaseKey(release())]: "1969" };
    assert.equal(yearOf({ original: "1973", year: 2011 }, { typed }), 1969);
  });

  test("a stream has only what the lookup found, and only a first release dates it", () => {
    const stream = { inLibrary: false, album: null };
    assert.equal(yearOf(stream, { found: answer("1991-09-24", "first-release") }), 1991);
    assert.equal(yearOf(stream, { found: answer("2011", "album") }), undefined);
    assert.equal(yearOf(stream), undefined);
  });

  test("only songs with no file and no date are asked about", () => {
    const steps = playedReleaseKeysSteps([
      release({ title: "File" }),
      release({ title: "Dated", inLibrary: false, original: "1991" }),
      release({ title: "Stream", inLibrary: false }),
    ]);
    for (let song = 0; song < 3; song++) assert.equal(steps.next().done, false, "a step a song");
    const keys = finishSteps(steps);
    assert.equal(keys.length, 1);
    assert.match(keys[0]!, /stream/u);
  });

  test("a remaster is left out unless its first release is known", () => {
    for (const name of [
      { title: "Time - 2011 Remastered Version" },
      { title: "Time (Remaster)" },
      { album: "The Dark Side of the Moon (Remasterizado)" },
      { album: "Animals (2018 Re-Mastered)" },
    ]) {
      assert.equal(yearOf({ ...name, year: 2011 }), undefined);
      assert.equal(yearOf({ ...name, year: 2011, original: "1973" }), 1973);
    }
    assert.equal(yearOf({ title: "Master of Puppets", year: 1986 }), 1986);
  });

  test("a year that can't be a recording's is no year", () => {
    assert.equal(yearOf({ year: 1 }), undefined);
    assert.equal(yearOf({ year: 2099 }), undefined);
  });
});

describe("the musical age", () => {
  test("a listener of one era gets that era's age, within 3 years", () => {
    const near = (age: number | null, wanted: number) =>
      assert.ok(age !== null && Math.abs(age - wanted) <= 3, `${age} is not near ${wanted}`);
    near(statsMusicalAge(evenly(1960, 1969), YEAR), 79);
    near(statsMusicalAge(evenly(1990, 1999), YEAR), 49);
    near(statsMusicalAge(evenly(2022, 2026), YEAR), 20);
    near(statsMusicalAge(plays({ 2025: 40, 2026: 60 }), YEAR), 20);
  });

  test("a recent year weighs from a tenth up to the whole at 18 years", () => {
    // 2008 weighs 1 and 2026 a tenth: it takes over ten times the plays to win.
    const from2008 = YEAR - 2008 + 18;
    assert.equal(statsMusicalAge(plays({ 2008: 100, 2026: 900 }), YEAR), from2008);
    assert.equal(statsMusicalAge(plays({ 2008: 100, 2026: 1100 }), YEAR), 20);
    // 2017 weighs 0.55, half way.
    assert.equal(statsMusicalAge(plays({ 1980: 100, 2017: 180 }), YEAR), YEAR - 1980 + 18);
    assert.equal(statsMusicalAge(plays({ 1980: 100, 2017: 183 }), YEAR), YEAR - 2017 + 18);
  });

  test("a second, older peak wins over a larger run of recent years", () => {
    assert.equal(
      statsMusicalAge(
        plays({
          2004: 60,
          2005: 50,
          2006: 70,
          2007: 60,
          2008: 60,
          2022: 150,
          2023: 150,
          2024: 200,
        }),
        YEAR,
      ),
      38,
    );
  });

  test("a tie takes the middle one", () => {
    assert.equal(statsMusicalAge(plays({ 1985: 60 }), YEAR), YEAR - 1985 + 18);
  });

  test("no age under 50 plays with a known year, and never over 100", () => {
    assert.equal(statsMusicalAge(plays({ 1985: 49 }), YEAR), null);
    assert.notEqual(statsMusicalAge(plays({ 1985: 50 }), YEAR), null);
    assert.equal(statsMusicalAge(plays({ 1925: 60 }), YEAR), 100);
    assert.equal(statsMusicalAge([], YEAR), null);
  });
});

describe("plays by decade", () => {
  test("every decade from the first to the last, with the largest's share", () => {
    assert.deepEqual(playsByDecade(plays({ 1969: 2, 1991: 3, 1999: 4, 2004: 11 })), {
      bars: [
        { decade: 1960, plays: 2, songs: 1 },
        { decade: 1970, plays: 0, songs: 0 },
        { decade: 1980, plays: 0, songs: 0 },
        { decade: 1990, plays: 7, songs: 2 },
        { decade: 2000, plays: 11, songs: 1 },
      ],
      strongest: 4,
      percent: 55,
      total: 20,
    });
  });

  test("a stray play or two from long before doesn't start the chart", () => {
    assert.equal(playsByDecade(plays({ 1925: 1, 1968: 2, 1975: 9, 2004: 400 }))?.total, 412);
    const first = (years: Readonly<Record<number, number>>) =>
      playsByDecade(plays(years))?.bars[0]?.decade;
    assert.equal(first({ 1925: 1, 1968: 2, 1975: 9, 2004: 400 }), 1960);
    assert.equal(first({ 1925: 5, 1968: 2, 1975: 9, 2004: 400 }), 1920);
    assert.equal(first({ 1959: 1, 1968: 2, 1975: 9, 2004: 400 }), 1950);
  });

  test("a tie goes to the later decade", () => {
    assert.equal(playsByDecade(plays({ 1995: 8, 2005: 8 }))?.strongest, 1);
  });

  test("left out while fewer than 10 plays have a year", () => {
    assert.equal(playsByDecade(plays({ 1995: 9 })), null);
    assert.equal(playsByDecade([]), null);
  });
});

test("a decade's songs are its own, most played first", () => {
  const songs = [
    { ...release({ id: 1, countedPlays: 2 }), releaseYear: 1990 },
    { ...release({ id: 2, countedPlays: 5 }), releaseYear: 1999 },
    { ...release({ id: 3, countedPlays: 9 }), releaseYear: 2000 },
  ];
  assert.deepEqual(
    decadeSongs(songs, 1990).map(({ id }) => id),
    [2, 1],
  );
});

test("the Library heard, and nothing while none of it was", () => {
  assert.deepEqual(statsLibraryHeard({ songs: 2563, heard: 1240 }), {
    songs: 2563,
    heard: 1240,
    share: 1240 / 2563,
    never: 1323,
  });
  assert.equal(statsLibraryHeard({ songs: 5, heard: 5 })?.never, 0);
  assert.equal(statsLibraryHeard({ songs: 5, heard: 0 }), null);
  assert.equal(statsLibraryHeard({ songs: 0, heard: 0 }), null);
});

test("a decade's route is its first year", () => {
  assert.equal(statsDecadeRoute("1990"), 1990);
  for (const wrong of [undefined, "", "1995", "nineties", "19900"])
    assert.equal(statsDecadeRoute(wrong), undefined);
});
