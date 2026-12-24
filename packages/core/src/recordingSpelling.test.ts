import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  appleSearchQueries,
  appleStrictGenreNames,
  healthAppleSearchQueries,
  healthGenreRecording,
  isSameRecording,
  isSameSpelledRecording,
  latinSpelling,
  pickDeezerGenreRecording,
  pickDeezerRecording,
  type GenreCandidate,
  type RecordingMatchSide,
} from "./index.ts";

const side = (
  title: string,
  credit: string,
  more: Partial<RecordingMatchSide> = {},
): RecordingMatchSide => ({ title, credit, album: null, durationMs: 200_000, ...more });

/** Whether two sides match, checked both ways. */
const same = (a: RecordingMatchSide, b: RecordingMatchSide): boolean => {
  const found = isSameSpelledRecording(a, b);
  assert.equal(isSameSpelledRecording(b, a), found, `${a.title} / ${b.title} one way only`);
  return found;
};

const springDay = side("봄날 (Spring Day)", "BTS");

describe("isSameSpelledRecording", () => {
  test("a title in Hangul or Japanese with its Latin name in brackets", () => {
    assert.equal(isSameRecording(springDay, side("Spring Day", "BTS")), false);
    for (const title of ["Spring Day", "봄날", "Spring Day (봄날)", "봄날(Spring Day)"])
      assert.equal(same(springDay, side(title, "BTS")), true, title);
    assert.equal(same(side("群青（Gunjou）", "YOASOBI"), side("Gunjou", "YOASOBI")), true);
    for (const title of [
      "Butter",
      "Spring",
      "봄",
      "피 땀 눈물",
      "Dynamite (봄날)",
      "꿈 (Spring Day)",
    ])
      assert.equal(same(springDay, side(title, "BTS")), false, title);
  });

  test("a Japanese title joined to its romaji by a dash", () => {
    const both = side("夜に駆ける - Yoru ni Kakeru", "YOASOBI");
    for (const title of ["夜に駆ける", "Yoru ni Kakeru", "YOASOBI - 夜に駆ける"])
      assert.equal(same(both, side(title, "YOASOBI")), true, title);
    for (const title of ["群青", "Gunjou", "群青 - Yoru ni Kakeru", "夜に駆ける - Piano"])
      assert.equal(same(both, side(title, "YOASOBI")), false, title);
  });

  test("letters with a voicing mark are other letters", () => {
    assert.equal(same(side("かき (Kaki)", "Aurora"), side("かき", "Aurora")), true);
    assert.equal(same(side("かき (Kaki)", "Aurora"), side("がき", "Aurora")), false);
  });

  test("an artist in another script, in brackets or beside the name", () => {
    for (const credit of ["방탄소년단", "BTS (방탄소년단)", "방탄소년단 BTS", "방탄소년단(BTS)"])
      assert.equal(
        same(side("Dynamite", credit), side("Dynamite", "방탄소년단 (BTS)")),
        true,
        credit,
      );
    assert.equal(
      same(side("Dynamite", "BTS (방탄소년단) & Aurora"), side("Dynamite", "방탄소년단")),
      true,
    );
    for (const credit of ["블랙핑크", "BLACKPINK (블랙핑크)", "BTS (블랙핑크)", "BTS World"])
      assert.equal(
        same(side("Dynamite", credit), side("Dynamite", "방탄소년단 (BTS)")),
        false,
        credit,
      );
  });

  test("a name's note in brackets, unless it names another take", () => {
    const plain = side("Lithium", "Nirvana");
    assert.equal(same(side("Lithium", "Nirvana (US)"), plain), true);
    assert.equal(same(side("Lithium", "Nirvana (Karaoke)"), plain), false);
    assert.equal(same(side("Lithium", "Another (Nirvana)"), plain), false);
  });

  test('"$" is "s" in a name or title', () => {
    const praise = side("Praise the Lord", "A$AP Rocky");
    assert.equal(isSameRecording(praise, side("Praise the Lord", "ASAP Rocky")), false);
    assert.equal(same(praise, side("Praise the Lord", "ASAP Rocky")), true);
    assert.equal(same(side("Devastated", "Joey Bada$$"), side("Devastated", "Joey Badass")), true);
    assert.equal(same(side("Ca$h", "Aurora"), side("Cash", "Aurora")), true);
    assert.equal(same(praise, side("Praise the Lord", "ASAP Ferg")), false);
    assert.equal(same(side("Ca$h", "Aurora"), side("Crash", "Aurora")), false);
    assert.equal(same(side("$100", "Aurora"), side("S100", "Aurora")), false);
  });

  test("counts only when both lengths are known and within 3 s", () => {
    const at = (durationMs: number) => side("Spring Day", "BTS", { durationMs });
    assert.equal(same(springDay, at(203_000)), true);
    for (const length of [203_001, 196_999, 0]) assert.equal(same(springDay, at(length)), false);
    assert.equal(same({ ...springDay, durationMs: 0 }, at(0)), false);
  });

  test("version notes in either script still tell recordings apart", () => {
    const plain = side("Spring Day", "BTS");
    for (const title of [
      "봄날 (Spring Day) (Live)",
      "봄날 (Spring Day) [Remix]",
      "봄날 (Spring Day) - Sped Up",
      "봄날 (Spring Day) (Japanese ver.)",
      "봄날 (Spring Day) (Inst.)",
      "봄날 (Spring Day) (라이브)",
      "봄날 (Spring Day) (Part. 2)",
      "봄날 라이브 (Spring Day)",
    ])
      assert.equal(same(side(title, "BTS"), plain), false, title);
    assert.equal(same({ ...springDay, album: "Live in Seoul" }, plain), false);
    assert.equal(
      same(side("봄날 (Spring Day) (Live)", "BTS"), side("Spring Day (Live)", "BTS")),
      true,
    );
    assert.equal(same(side("봄날 (Spring Day) (Remastered)", "BTS"), plain), true);
  });

  test("a note about the track isn't a spelling of its title", () => {
    assert.equal(same(side("봄날 (Intro)", "BTS"), side("Intro", "BTS")), false);
    assert.equal(same(side("봄날 2 (Spring Day)", "BTS"), side("Spring Day", "BTS")), false);
    assert.equal(same(side("내 Love", "BTS"), side("Love", "BTS")), false);
  });
});

describe("genre lookups across spellings", () => {
  const track = (more: Partial<GenreCandidate>): GenreCandidate => ({
    trackId: 1,
    title: "Spring Day",
    artist: "BTS",
    album: "You Never Walk Alone",
    albumId: 1,
    durationMs: 200_000,
    explicit: "clean",
    ...more,
  });
  const song = { title: "봄날 (Spring Day)", artist: "BTS", album: null, durationMs: 200_000 };

  test("Deezer's genre takes a spelling, a strict match first; the tags' match doesn't", () => {
    assert.equal(pickDeezerRecording(song, [track({})]), null);
    assert.equal(pickDeezerGenreRecording(song, [track({})])?.albumId, 1);
    const strict = track({ title: "봄날", albumId: 2, durationMs: 202_000 });
    assert.equal(pickDeezerGenreRecording(song, [track({}), strict])?.albumId, 2);
    assert.equal(pickDeezerGenreRecording(song, [track({ title: "Butter" })]), null);
  });

  test("Apple's genre takes a spelling", () => {
    const hit = { ...side("Spring Day", "BTS"), trackId: 7, genreName: "K-Pop" };
    assert.deepEqual(appleStrictGenreNames(springDay, [hit, { ...hit, title: "Butter" }]), {
      trackIds: [7],
      genreNames: ["K-Pop"],
      artist: null,
    });
  });

  test("Library Health needs the whole credit and drops no note", () => {
    assert.equal(healthGenreRecording(song, track({})), true);
    assert.equal(healthGenreRecording({ ...song, artist: "방탄소년단 (BTS)" }, track({})), true);
    assert.equal(
      healthGenreRecording(
        { ...song, title: "Praise the Lord", artist: "A$AP Rocky" },
        track({ title: "Praise the Lord", artist: "ASAP Rocky" }),
      ),
      true,
    );
    for (const change of [
      { artist: "BTS & Aurora" },
      { title: "Spring Day (feat. Aurora)" },
      { title: "봄날" },
      { title: "Butter" },
      { durationMs: 204_000 },
    ])
      assert.equal(healthGenreRecording(song, track(change)), false, JSON.stringify(change));
  });

  test("a title or artist in two scripts is also searched by its Latin spelling", () => {
    assert.deepEqual(latinSpelling("夜に駆ける - Yoru ni Kakeru", "YOASOBI"), {
      title: "Yoru ni Kakeru",
      artist: "YOASOBI",
    });
    assert.deepEqual(latinSpelling("봄날", "방탄소년단 (BTS)"), { title: "봄날", artist: "BTS" });
    assert.deepEqual(latinSpelling("Dynamite (Live)", "방탄소년단 (BTS) & Aurora"), {
      title: "Dynamite (Live)",
      artist: "BTS",
    });
    assert.deepEqual(healthAppleSearchQueries({ ...song, artist: "방탄소년단 (BTS)" }).at(-1), {
      title: "Spring Day",
      artist: "BTS",
    });
    assert.equal(latinSpelling("Spring Day (Live)", "BTS"), null);
    assert.equal(latinSpelling("봄날", "방탄소년단"), null);
    assert.deepEqual(appleSearchQueries(springDay), [
      { title: "봄날 (Spring Day)", artist: "BTS" },
      { title: "Spring Day", artist: "BTS" },
    ]);
  });
});
