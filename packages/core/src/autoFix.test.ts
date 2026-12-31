import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FIX_AGAIN_MS,
  FIX_FAILED_AGAIN_MS,
  FIX_SEARCH_RULES,
  autoFixBlock,
  autoFixLine,
  autoFixesDue,
  carryHealthMarks,
  fillingOnly,
  filledProblems,
  genreReplacementsDue,
  healthMark,
  missingProblems,
  missingTags,
  nextAutoFixMs,
  problemsLost,
  type AutoFixSong,
  type FoundTags,
} from "./index.ts";

const NOW = 1_000 * FIX_AGAIN_MS;

const song = (id: number, over: Partial<AutoFixSong> = {}): AutoFixSong => ({
  id,
  path: `/music/${id}.mp3`,
  albumId: 1,
  recordingKey: `album\u001fsong ${id}\u001f1.${id}`,
  durationMs: 200_000,
  hasLyrics: true,
  genre: "Rock",
  trackNumber: id,
  year: 2001,
  explicit: "clean",
  thumbPath: "/thumbs/1.jpg",
  albumless: null,
  plays: 0,
  attempts: [],
  ...over,
});

const due = (songs: readonly AutoFixSong[], marks: ReadonlySet<string> = new Set()) =>
  autoFixesDue(songs, marks, NOW).map(({ song: { id }, problems }) => [id, problems]);

describe("autoFixesDue", () => {
  it("takes the songs missing something, most played first, ties in the order given", () => {
    assert.deepEqual(
      due([
        song(1),
        song(2, { hasLyrics: false }),
        song(3, { genre: null, thumbPath: null, plays: 9 }),
        song(4, { year: null }),
      ]),
      [
        [3, ["cover", "genre"]],
        [2, ["lyrics"]],
        [4, ["place"]],
      ],
    );
  });

  it("leaves out what is left as is, and only that", () => {
    const both = song(1, { hasLyrics: false, year: null });
    assert.deepEqual(due([both], new Set([healthMark("lyrics", both)])), [[1, ["place"]]]);
  });

  it("rests a song not found until 90 days pass or the search rules rise", () => {
    const at = (when: number, rules = FIX_SEARCH_RULES) =>
      due([song(1, { hasLyrics: false, attempts: [{ problem: "lyrics", at: when, rules }] })]);
    assert.deepEqual(at(NOW - FIX_AGAIN_MS + 1), []);
    assert.deepEqual(at(NOW - FIX_AGAIN_MS), [[1, ["lyrics"]]]);
    assert.deepEqual(at(NOW, FIX_SEARCH_RULES - 1), [[1, ["lyrics"]]]);
  });

  it("isn't about a genre to replace, a genre kept beside the tag, a flag or a video's album", () => {
    assert.deepEqual(
      due([
        song(1, { genreReplacement: "Nu Metal" }),
        song(2, { genre: null, besideGenre: "Shoegaze" }),
        song(3, { explicit: "unknown" }),
        song(4, { albumless: "video", year: null, trackNumber: null }),
      ]),
      [],
    );
  });
});

describe("genreReplacementsDue", () => {
  const offered = (id: number, over: Partial<AutoFixSong> = {}) =>
    song(id, { genreReplacement: "Nu Metal", ...over });
  const replaced = (songs: readonly AutoFixSong[], marks: ReadonlySet<string> = new Set()) =>
    genreReplacementsDue(songs, marks, NOW).map(({ id }) => id);

  it("takes the songs with a genre on offer, most played first, and no probable one", () => {
    assert.deepEqual(
      replaced([song(1, { besideGenre: "Shoegaze" }), offered(2), offered(3, { plays: 4 })]),
      [3, 2],
    );
  });

  it("leaves out a song left as is for genre, and one whose genre Wave already replaced", () => {
    const left = offered(1);
    const lyrics = offered(2);
    const marks = new Set([healthMark("genre", left), healthMark("lyrics", lyrics)]);
    const done = offered(3, { genreChange: { state: "replaced", at: 0 } });
    assert.deepEqual(replaced([left, lyrics, done], marks), [2]);
  });

  it("rests a song it couldn't write for a day, and one that kept its own genre for 90", () => {
    for (const [state, rests] of [
      ["failed", FIX_FAILED_AGAIN_MS],
      ["kept", FIX_AGAIN_MS],
    ] as const) {
      const since = (at: number) => replaced([offered(1, { genreChange: { state, at } })]);
      assert.deepEqual(since(NOW - rests + 1), [], state);
      assert.deepEqual(since(NOW - rests), [1], state);
    }
  });
});

describe("fillingOnly", () => {
  const everything: FoundTags = {
    lyrics: { text: "Words", synced: false },
    genre: "Metal",
    trackNumber: 4,
    discNumber: 1,
    year: 1999,
    explicit: "explicit",
    coverUrl: "https://covers/1.jpg",
    album: "Another Album",
  };
  const bare = song(1, {
    hasLyrics: false,
    genre: null,
    trackNumber: null,
    year: null,
    thumbPath: null,
    explicit: "unknown",
    albumless: "video",
    genreReplacement: "Nu Metal",
  });

  it("lets Fix Song write the problems asked for and nothing else", () => {
    const written = (problems: Parameters<typeof fillingOnly>[1]) => {
      const {
        discNumber: _,
        explicit,
        ...found
      } = missingTags(everything, fillingOnly(bare, problems));
      assert.equal(explicit, "unknown");
      return Object.entries(found).flatMap(([tag, value]) => (value === null ? [] : [tag]));
    };
    assert.deepEqual(written(["lyrics"]), ["lyrics"]);
    assert.deepEqual(written(["genre"]), ["genre"]);
    assert.deepEqual(written(["cover"]), ["coverUrl"]);
    assert.deepEqual(missingProblems(fillingOnly(song(1, { year: null }), ["place"])), ["place"]);
    assert.deepEqual(missingProblems(fillingOnly(song(1, { year: null }), ["lyrics"])), []);
  });
});

it("a song keeps what it was left as is for when a track number changes its recording key", () => {
  const before = song(1, { recordingKey: "album\u001fsong", hasLyrics: false });
  const after = song(1, { hasLyrics: false });
  const marks = new Set([healthMark("lyrics", before)]);
  const carried = carryHealthMarks(marks, before, after);
  assert.deepEqual([...carried], [healthMark("lyrics", before), healthMark("lyrics", after)]);
  assert.equal(carryHealthMarks(carried, before, after), carried);
});

it("says which problems a fix filled", () => {
  const nothing = {
    lyrics: "none",
    genre: "none",
    trackNumber: "none",
    year: "none",
    explicit: "tags",
  } as const;
  assert.deepEqual(filledProblems({ kind: "updated", written: nothing }), []);
  assert.deepEqual(
    filledProblems({ kind: "updated", written: { ...nothing, lyrics: "sidecar", year: "tags" } }),
    ["lyrics", "place"],
  );
  assert.deepEqual(filledProblems({ kind: "notFound" }), []);
});

it("runs only while charging, on an unmetered network, with lookups on and no Fix Songs run", () => {
  const good = { fixSongs: false, lookupsOn: true, charging: true, online: true, metered: false };
  assert.equal(autoFixBlock(good), null);
  assert.equal(autoFixBlock({ ...good, fixSongs: true }), "fixSongs");
  assert.equal(autoFixBlock({ ...good, lookupsOn: false }), "off");
  assert.equal(autoFixBlock({ ...good, charging: false }), "unplugged");
  assert.equal(autoFixBlock({ ...good, metered: true }), "network");
  assert.equal(autoFixBlock({ ...good, metered: undefined }), "network");
  assert.equal(autoFixBlock({ ...good, online: false }), "network");
});

it("a batch's log line has its counts and why it ended, and no song", () => {
  assert.equal(
    autoFixLine({ filled: 3, replaced: 4, notFound: 2, failed: 1, ended: "unplugged" }),
    "Automatic fixes: 3 filled, 4 genres replaced, 2 not found, 1 failed; ended: the phone stopped charging",
  );
});

it("the next batch comes soon, later when there is nothing to do, and closed only with lookups on", () => {
  const minutes = (ms: number | null) => (ms === null ? null : ms / 60_000);
  for (const ended of ["full", "time", "network", "unplugged", "fixSongs", "error"] as const)
    for (const closed of [false, true]) assert.equal(minutes(nextAutoFixMs(ended, closed)), 10);
  for (const ended of ["done", "storage"] as const) {
    assert.equal(minutes(nextAutoFixMs(ended, false)), 60);
    assert.equal(minutes(nextAutoFixMs(ended, true)), 360);
  }
  assert.equal(minutes(nextAutoFixMs("off", false)), 10);
  assert.equal(nextAutoFixMs("off", true), null);
});

describe("problemsLost", () => {
  const lacking = song(1, { hasLyrics: false, year: null });

  it("is what a song lacks whose service didn't answer", () => {
    assert.deepEqual(problemsLost(lacking, { kind: "notFound" }, ["place"]), ["lyrics"]);
    assert.deepEqual(problemsLost(lacking, { kind: "notFound" }, ["place", "lyrics"]), []);
    assert.deepEqual(problemsLost(lacking, { kind: "failed", reason: "lookup" }, []), [
      "lyrics",
      "place",
    ]);
  });

  it("is everything when the file couldn't be written", () => {
    const failed = { kind: "failed", reason: "write" } as const;
    assert.deepEqual(problemsLost(lacking, failed, ["lyrics", "place"]).toSorted(), [
      "cover",
      "genre",
      "lyrics",
      "place",
    ]);
  });

  it("has a genre to replace only when the song failed: none of its lookups is for it", () => {
    const replaced = { ...lacking, genreReplacement: "Funk" };
    assert.deepEqual(problemsLost(replaced, { kind: "notFound" }, ["place", "lyrics"]), []);
    const silent = problemsLost(replaced, { kind: "failed", reason: "lookup" }, []);
    assert.ok(silent.includes("genre"));
  });
});
