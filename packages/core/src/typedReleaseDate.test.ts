import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  SYNCED_VALUE_MAX,
  TYPED_RELEASE_BUCKETS,
  formatReleaseDate,
  readTypedReleaseDate,
  readTypedReleaseDates,
  releaseAnswerKey,
  releaseDue,
  releaseShownDate,
  seededRandom,
  storedSyncedBucket,
  syncedBucket,
  typedReleaseDateOf,
  typedReleaseEntry,
  typedReleaseAnswerKey,
  typedReleaseHolds,
  typedReleaseKey,
  typedReleaseRetyped,
  withSyncedBucketEntry,
} from "./index.ts";

const TODAY = "2026-11-02";

describe("a typed release date", () => {
  test("the keys that hold typed dates say the same as asking about each song", () => {
    const random = seededRandom("2735");
    const pick = <A>(list: readonly A[]): A => list[Math.floor(random() * list.length)]!;
    const song = () => ({
      title: pick(["Intro", "Song"]),
      artist: pick(["Artist", "Other"]),
      album: pick([null, "One", "One (Deluxe)", "Two"]),
    });
    let held = 0;
    for (let round = 0; round < 300; round++) {
      const typed: Record<string, string> = { legacy: "1990" };
      for (let n = Math.floor(random() * 5); n > 0; n--) typed[typedReleaseKey(song())] = "1984";
      const holds = typedReleaseHolds(typed);
      const asked = song();
      const byKeys =
        holds.songs.includes(typedReleaseKey(asked)) ||
        holds.anyAlbum.includes(releaseAnswerKey(asked));
      assert.equal(byKeys, typedReleaseDateOf(typed, asked) !== null);
      if (byKeys) held++;
    }
    assert.ok(held > 50 && held < 250);
  });

  test("synced album keys map to their song while malformed and older keys are ignored", () => {
    const song = { title: "Água", artist: "  An Artist ", album: "Live (Deluxe)" };
    const key = typedReleaseKey(song);
    assert.equal(typedReleaseAnswerKey(key), releaseAnswerKey(song));
    for (const bad of ["legacy", "null", "[]", '[1,"two","three"]', releaseAnswerKey(song)]) {
      assert.equal(typedReleaseAnswerKey(bad), null);
      assert.equal(
        typedReleaseDateOf({ [bad]: "1987", [key]: "1991" }, { ...song, album: null }),
        "1991",
      );
    }
  });

  test("takes a year, a year and month, or a full date", () => {
    assert.deepEqual(readTypedReleaseDate({ year: "1985", month: "", day: "" }, TODAY), {
      ok: true,
      date: "1985",
    });
    assert.deepEqual(readTypedReleaseDate({ year: "1985", month: "6", day: "" }, TODAY), {
      ok: true,
      date: "1985-06",
    });
    assert.deepEqual(readTypedReleaseDate({ year: " 1985 ", month: "06", day: "21" }, TODAY), {
      ok: true,
      date: "1985-06-21",
    });
    assert.deepEqual(readTypedReleaseDate({ year: "2024", month: "2", day: "29" }, TODAY), {
      ok: true,
      date: "2024-02-29",
    });
  });

  test("an empty year is nothing to save yet, not a mistake", () => {
    assert.deepEqual(readTypedReleaseDate({ year: "", month: "", day: "" }, TODAY), {
      ok: false,
      problem: "empty",
    });
  });

  test("refuses a date that can't be", () => {
    for (const [year, month, day] of [
      ["0000", "", ""],
      ["985", "", ""],
      ["19a5", "", ""],
      ["1985", "13", ""],
      ["1985", "0", ""],
      ["1985", "2", "30"],
      ["2023", "2", "29"],
      ["1985", "4", "31"],
      ["1985", "", "21"],
      ["1985", "6", "32"],
      ["1985", "6", "0"],
      ["2027", "", ""],
      ["2026", "12", ""],
      ["2026", "11", "3"],
    ] as const)
      assert.deepEqual(
        readTypedReleaseDate({ year, month, day }, TODAY),
        { ok: false, problem: "impossible" },
        `${year}-${month}-${day}`,
      );
  });

  test("today is the latest a song can have come out", () => {
    assert.deepEqual(readTypedReleaseDate({ year: "2026", month: "11", day: "2" }, TODAY), {
      ok: true,
      date: "2026-11-02",
    });
    assert.deepEqual(readTypedReleaseDate({ year: "2026", month: "", day: "" }, TODAY), {
      ok: true,
      date: "2026",
    });
  });
});

describe("which date a song shows and sorts by", () => {
  const found = { date: "1968", source: "first-release", retryAt: null } as const;
  const album = { date: "2015-01-01", source: "album", retryAt: 1 } as const;

  test("a typed date wins over everything", () => {
    assert.equal(
      releaseShownDate({ typed: "1970-03", original: "1985", answer: found, year: 2005 }),
      "1970-03",
    );
  });

  test("then the original-date tag, the first release found, the Year, the album's date", () => {
    assert.equal(releaseShownDate({ original: "1985", answer: found, year: 2005 }), "1985");
    assert.equal(releaseShownDate({ answer: found, year: 2005 }), "1968");
    assert.equal(releaseShownDate({ answer: album, year: 2005 }), "2005");
    assert.equal(releaseShownDate({ answer: album }), "2015-01-01");
    assert.equal(releaseShownDate({}), null);
  });

  test("a song with a typed date is never looked up", () => {
    const song = { title: "Hey Jude", artist: "The Beatles" };
    assert.equal(releaseDue(song, null, null, 0), true);
    assert.equal(releaseDue(song, "1970", null, 0), false);
  });
});

describe("the typed dates the Wave account keeps", () => {
  const key = '["hey jude","beatles",""]';

  test("a song's date is kept, replaced and cleared under its key", () => {
    const kept = withSyncedBucketEntry({}, key, "1968-08-26");
    assert.deepEqual(kept, { [key]: "1968-08-26" });
    assert.deepEqual(withSyncedBucketEntry(kept ?? {}, key, "1968"), { [key]: "1968" });
    assert.deepEqual(withSyncedBucketEntry(kept ?? {}, key, null), {});
    assert.equal(storedSyncedBucket({}), null);
  });

  test("reads back what it stored, and skips what isn't a date", () => {
    assert.deepEqual(readTypedReleaseDates(JSON.stringify({ [key]: "1968" })), { [key]: "1968" });
    assert.deepEqual(readTypedReleaseDates(JSON.stringify({ a: "1968-13", b: 5, c: "1970" })), {
      c: "1970",
    });
    assert.deepEqual(readTypedReleaseDates(null), {});
    assert.deepEqual(readTypedReleaseDates("not json"), {});
    assert.deepEqual(readTypedReleaseDates("[1]"), {});
  });

  test("songs spread over a few preferences, each song always in the same one", () => {
    const buckets = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const bucket = syncedBucket(`["song ${i}","artist",""]`, TYPED_RELEASE_BUCKETS);
      assert.ok(Number.isInteger(bucket) && bucket >= 0 && bucket < TYPED_RELEASE_BUCKETS);
      buckets.add(bucket);
    }
    assert.equal(buckets.size, TYPED_RELEASE_BUCKETS);
    assert.equal(
      syncedBucket(key, TYPED_RELEASE_BUCKETS),
      syncedBucket(key, TYPED_RELEASE_BUCKETS),
    );
  });

  test("a preference that would be too long for the account refuses one more song", () => {
    let dates: Record<string, string> = {};
    let i = 0;
    while (true) {
      const next = withSyncedBucketEntry(
        dates,
        `["a song with a long title ${i}","artist",""]`,
        "1985-06-21",
      );
      if (next === null) break;
      assert.ok(JSON.stringify(next).length <= SYNCED_VALUE_MAX);
      dates = next;
      i++;
    }
    assert.ok(i > 100);
    // Changing or clearing a song it holds still works.
    assert.notEqual(
      withSyncedBucketEntry(dates, '["a song with a long title 0","artist",""]', null),
      null,
    );
  });
});

describe("which song a typed date is for", () => {
  const intro = (album: string | null) => ({ title: "Intro", artist: "The xx", album });
  const typed = (...songs: [ReturnType<typeof intro>, string][]) =>
    Object.fromEntries(songs.map(([song, date]) => [typedReleaseKey(song), date]));

  test("two songs with one title and artist on two albums keep two dates", () => {
    const dates = typed([intro("xx"), "2009"], [intro("Coexist"), "2012"]);
    assert.equal(typedReleaseDateOf(dates, intro("xx")), "2009");
    assert.equal(typedReleaseDateOf(dates, intro("Coexist")), "2012");
    assert.equal(typedReleaseDateOf(dates, intro("I See You")), null);
  });

  test("a song finds its date whatever its album's case, accents or version notes", () => {
    const dates = typed([intro("xx"), "2009"]);
    assert.equal(typedReleaseDateOf(dates, intro("XX (Deluxe Edition)")), "2009");
    assert.equal(typedReleaseDateOf(dates, { title: "intro", artist: "xx", album: "xx" }), "2009");
  });

  test("a song with no album finds the date typed for its title and artist on one", () => {
    assert.equal(typedReleaseDateOf(typed([intro("xx"), "2009"]), intro(null)), "2009");
    assert.equal(typedReleaseDateOf(typed([intro("xx"), "2009"]), intro("Unknown Album")), "2009");
    // Two albums have one: the song can't tell which it is.
    assert.equal(
      typedReleaseDateOf(typed([intro("xx"), "2009"], [intro("Coexist"), "2012"]), intro(null)),
      null,
    );
  });

  test("a date typed for a song with no album holds for that song on any album", () => {
    const dates = typed([intro(null), "2009"]);
    assert.equal(typedReleaseDateOf(dates, intro("xx")), "2009");
    assert.equal(typedReleaseDateOf(dates, intro(null)), "2009");
  });

  test("names the key that holds the date, for clearing it", () => {
    const dates = typed([intro(null), "2009"]);
    assert.deepEqual(typedReleaseEntry(dates, intro("xx")), {
      key: typedReleaseKey(intro(null)),
      date: "2009",
    });
    assert.equal(typedReleaseEntry(dates, { ...intro(null), title: "Outro" }), null);
  });

  /** [song], counting the reads of the names a lookup would have to normalise. */
  const counted = (song: ReturnType<typeof intro>) => {
    const read = { title: 0, artist: 0, album: 0 };
    return {
      read,
      song: {
        get title() {
          read.title++;
          return song.title;
        },
        get artist() {
          read.artist++;
          return song.artist;
        },
        get album() {
          read.album++;
          return song.album;
        },
      },
    };
  };

  test("with no typed dates, no name is read", () => {
    const { song, read } = counted(intro("xx"));
    assert.equal(typedReleaseEntry({}, song), null);
    assert.deepEqual(read, { title: 0, artist: 0, album: 0 });
  });

  test("given the song's answer key, only a song sharing a typed date's reads its album", () => {
    const dates = typed([intro("xx"), "2009"]);
    const other = { ...intro("xx"), title: "Outro" };
    const missed = counted(other);
    assert.equal(typedReleaseEntry(dates, missed.song, releaseAnswerKey(other)), null);
    assert.deepEqual(missed.read, { title: 0, artist: 0, album: 0 });
    const found = counted(intro("xx"));
    assert.equal(typedReleaseDateOf(dates, found.song, releaseAnswerKey(intro("xx"))), "2009");
    assert.equal(found.read.title + found.read.artist, 0);
  });

  test("finds what the rule that normalised every name found, on random songs and dates", () => {
    // The old rule, written with the public keys.
    const old = (dates: Readonly<Record<string, string>>, song: ReturnType<typeof intro>) => {
      const entry = (key: string) => (dates[key] === undefined ? null : { key, date: dates[key] });
      const exact = entry(typedReleaseKey(song));
      if (exact !== null) return exact;
      if (JSON.parse(typedReleaseKey(song))[2] !== "")
        return entry(typedReleaseKey({ ...song, album: null }));
      const keys = Object.keys(dates).filter(
        (key) => typedReleaseAnswerKey(key) === releaseAnswerKey(song),
      );
      return keys.length === 1 ? entry(keys[0]!) : null;
    };
    const random = seededRandom("2693");
    const pick = <A>(values: readonly A[]): A => values[Math.floor(random() * values.length)]!;
    const randomSong = () => ({
      title: pick(["Intro", "INTRO", "Água", "agua", 'Say "Hi"', "東京", ""]),
      artist: pick(["The xx", "xx", "Björk", "bjork", "A\\B"]),
      album: pick([null, "", "Unknown Album", "xx", "XX (Deluxe Edition)", "Coexist", 'A "B"']),
    });
    let found = 0;
    for (let round = 0; round < 400; round++) {
      const dates: Record<string, string> = {};
      for (let size = pick([0, 1, 3, 12]); size > 0; size--)
        dates[pick([typedReleaseKey(randomSong()), typedReleaseKey(randomSong()), "legacy"])] =
          pick(["1985", "1991-06", "2009-08-17"]);
      for (let index = 0; index < 20; index++) {
        const song = randomSong();
        const expected = old(dates, song);
        if (expected !== null) found++;
        assert.deepEqual(typedReleaseEntry(dates, song), expected);
        assert.deepEqual(typedReleaseEntry(dates, song, releaseAnswerKey(song)), expected);
      }
    }
    assert.ok(found > 500);
  });

  test("a date typed since a clear is told from the looser one the cleared date hid", () => {
    const song = intro("xx");
    const exact = typedReleaseKey(song);
    const loose = typedReleaseKey({ ...song, album: null });
    assert.equal(typedReleaseRetyped({}, song, exact), false);
    assert.equal(typedReleaseRetyped({ [loose]: "1990" }, song, exact), false);
    assert.equal(typedReleaseRetyped({ [exact]: "1990" }, song, exact), true);
    // Cleared from the looser key: typing again uses the song's own.
    assert.equal(typedReleaseRetyped({ [exact]: "1990" }, song, loose), true);
    assert.equal(typedReleaseRetyped({ [loose]: "1990" }, song, loose), true);
    assert.equal(typedReleaseRetyped({ [exact]: "1990" }, song, null), true);
  });

  test("the lookup's answers are kept by title and artist alone", () => {
    assert.equal(releaseAnswerKey(intro("xx")), releaseAnswerKey(intro("Coexist")));
    assert.notEqual(typedReleaseKey(intro("xx")), typedReleaseKey(intro("Coexist")));
  });
});

describe("a release date as the menu and screen say it", () => {
  test("in English, as precise as it's known", () => {
    assert.equal(formatReleaseDate("1985", "en"), "1985");
    assert.equal(formatReleaseDate("1985-06", "en"), "June 1985");
    assert.equal(formatReleaseDate("1985-06-21", "en"), "June 21, 1985");
  });

  test("in Portuguese, the month in lower case mid-sentence", () => {
    assert.equal(formatReleaseDate("1985", "pt-BR"), "1985");
    assert.equal(formatReleaseDate("1985-06", "pt-BR"), "junho de 1985");
    assert.equal(formatReleaseDate("1985-01-01", "pt-BR"), "1º de janeiro de 1985");
    assert.equal(formatReleaseDate("1985-06-21", "pt-BR"), "21 de junho de 1985");
  });
});
