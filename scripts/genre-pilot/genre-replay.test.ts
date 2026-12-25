import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  appleSearchQueries,
  appleSearchUrl,
  deezerAlbumUrl,
  deezerTrackSearchUrl,
  songLookup,
  wikidataArtistGenresQuery,
  wikidataQueryUrl,
} from "../../packages/core/src/index.ts";
import {
  replayGenres,
  requestKey,
  requestsByHost,
  type RecordedAnswer,
  type ReplayedOutcome,
  type SampleSong,
} from "./genre-replay.ts";

const song = (over: Partial<SampleSong> = {}): SampleSong => ({
  library: 0,
  videoId: null,
  title: "Harbor Lights",
  credit: "Paper Lanterns",
  album: "Low Tide",
  durationMs: 200_000,
  year: 2015,
  genre: null,
  artistId: null,
  ...over,
});

const answered = (url: string, body: unknown): RecordedAnswer => ({
  request: requestKey(url),
  status: 200,
  body,
});

const recording = (answers: readonly RecordedAnswer[]) =>
  new Map(answers.map((it) => [it.request, it]));

/**
 * Deezer's answers for [of]: its search finds it on an album with [genres]. Wikidata, asked about
 * that artist, has nobody.
 */
const deezer = (of: SampleSong, genres: readonly string[], albumId = 7): RecordedAnswer[] => [
  answered(deezerTrackSearchUrl(songLookup({ ...of, artist: of.credit, album: of.album ?? "" })!), {
    data: [
      {
        id: 1,
        title: of.title,
        duration: of.durationMs / 1000,
        artist: { id: 5, name: of.credit },
        album: { id: albumId, title: of.album },
      },
    ],
  }),
  answered(deezerAlbumUrl(albumId), {
    id: albumId,
    genres: { data: genres.map((name) => ({ name })) },
  }),
  answered(wikidataQueryUrl(wikidataArtistGenresQuery({ catalogue: "deezer", id: 5 })!), {
    results: { bindings: [] },
  }),
];

/** Apple's answers for [of], under each search the app makes: a track with [genre], or none. */
const apple = (of: SampleSong, genre: string | null): RecordedAnswer[] =>
  appleSearchQueries({ ...of }).map((query) =>
    answered(appleSearchUrl(query), {
      results:
        genre === null
          ? []
          : [
              {
                wrapperType: "track",
                kind: "song",
                trackId: 9,
                trackName: of.title,
                artistName: of.credit,
                collectionName: of.album,
                trackTimeMillis: of.durationMs,
                primaryGenreName: genre,
              },
            ],
    }),
  );

test("a song without a genre gets the one the recorded answers give, through the app's classifier", async () => {
  const blank = song();
  const tagged = song({ title: "North Pier", genre: "Folk" });
  const replay = await replayGenres(
    [blank, tagged],
    recording([...deezer(blank, ["Rock"]), ...apple(blank, "Rock")]),
  );
  assert.deepEqual(
    replay.songs.map(({ decision, incomplete }) => [decision.genres, decision.reason, incomplete]),
    [
      [["Rock"], replay.songs[0]!.decision.reason, false],
      [["Folk"], "fileTag", false],
    ],
  );
  assert.equal(replay.songs[0]!.decision.outcome, "confirmed");
  assert.deepEqual(replay.missing, []);
  assert.deepEqual(replay.failed, {});
});

test("a broad-tagged song keeps its tag and is given the genre beside it", async () => {
  const pop = song({ genre: "Pop" });
  const answers = recording([...deezer(pop, ["Reggae"]), ...apple(pop, null)]);
  const besides = async (deezerGenres: boolean) =>
    (await replayGenres([pop], answers, { deezerGenres })).songs.map(({ decision, beside }) => [
      decision.genres,
      beside?.genre ?? null,
      beside?.confirmed ?? null,
    ]);
  assert.deepEqual(await besides(true), [[["Pop"], "Reggae", false]]);
  assert.deepEqual(await besides(false), [[["Pop"], null, null]]);
});

test("a request with no recorded answer is reported by host and leaves its song undecided", async () => {
  // More failures in a row than pause a host: every song must still be asked.
  const blanks = ["One", "Two", "Three", "Four", "Five"].map((title) => song({ title }));
  const known = blanks[4]!;
  const replay = await replayGenres(blanks, recording(apple(known, "Rock")));
  assert.deepEqual(
    replay.songs.map(({ decision, incomplete }) => [decision.outcome, incomplete]),
    [
      ["unknown", true],
      ["unknown", true],
      ["unknown", true],
      ["unknown", true],
      ["confirmed", true],
    ],
  );
  const byHost = requestsByHost(replay.missing);
  assert.equal(byHost["api.deezer.com"], 5);
  // Four songs' track search and their one artist's search, asked again for each song.
  assert.equal(byHost["itunes.apple.com"], 5);
  assert.deepEqual(replay.failed, {});
});

test("a recorded answer that finds nothing is a miss, not an unanswered request", async () => {
  const blank = song();
  const answers: RecordedAnswer[] = [];
  let replay = await replayGenres([blank], new Map());
  assert.equal(replay.songs[0]!.incomplete, true);
  // Each round answers what the last one still asked for, as a recording run does.
  for (let round = 0; round < 5 && replay.missing.length > 0; round++) {
    for (const request of replay.missing)
      answers.push({
        request,
        status: 200,
        body: request.includes("deezer") ? { data: [] } : { results: [] },
      });
    replay = await replayGenres([blank], recording(answers));
  }
  assert.deepEqual(replay.missing, []);
  assert.equal(replay.songs[0]!.incomplete, false);
  assert.equal(replay.songs[0]!.decision.outcome, "unknown");
});

test("a recorded refusal is a failed lookup, and the song stays undecided", async () => {
  const blank = song();
  const refused = apple(blank, null).map((it) => ({ ...it, status: 403 }));
  const replay = await replayGenres([blank], recording([...deezer(blank, ["Rock"]), ...refused]));
  assert.equal(replay.failed["apple"], 1);
  assert.equal(replay.songs[0]!.incomplete, true);
});

/** Wikidata's answer about the band: its [genres], and a genre on each of its [songs]. */
const wikidata = (genres: readonly string[], songs: Readonly<Record<string, string>>) => {
  const entity = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });
  return answered(wikidataQueryUrl(wikidataArtistGenresQuery({ catalogue: "deezer", id: 5 })!), {
    results: {
      bindings: [
        { item: entity("Q1"), genres: { value: genres.join("\n") } },
        ...Object.entries(songs).map(([title, genre], at) => ({
          item: entity("Q1"),
          song: entity(`Q${at + 2}`),
          titles: { value: title },
          genres: { value: genre },
          performers: { value: "1" },
        })),
      ],
    },
  });
};

test("a song's own stated genre is hidden from the classifier, and the rest it knows stays", async () => {
  const blank = song();
  const other = song({ title: "North Pier" });
  const answers = recording([
    ...deezer(blank, ["Rock"]),
    ...deezer(other, ["Rock"]),
    wikidata(["folk music"], { "Harbor Lights": "nu metal", "North Pier": "grunge" }),
    ...apple(blank, "Reggae"),
  ]);
  const besides = async (hideStatement?: (of: SampleSong) => boolean) => {
    const { songs, missing } = await replayGenres([blank, other], answers, { hideStatement });
    const genresOf = (it: ReplayedOutcome | null) => it && [it.decision.genres, it.incomplete];
    return { songs: songs.map((it) => [genresOf(it), genresOf(it.hidden)]), missing };
  };
  const plain = [
    [["Nu Metal"], false],
    [["Grunge"], false],
  ];
  const { songs, missing } = await besides();
  assert.deepEqual(songs, [
    [plain[0], null],
    [plain[1], null],
  ]);
  assert.deepEqual(missing, []);

  const hidden = await besides(() => true);
  assert.deepEqual(
    hidden.songs.map(([own]) => own),
    plain,
  );
  // Apple, asked only now, answers for the first; it has no recorded answer for the second.
  assert.deepEqual(hidden.songs[0]![1], [["Reggae"], false]);
  assert.equal((hidden.songs[1]![1] as [unknown, boolean])[1], true);
  assert.equal(requestsByHost(hidden.missing)["itunes.apple.com"]! > 0, true);
  // Only the picked songs, and only those Wikidata states a genre for.
  const one = await besides((of) => of.title === "North Pier");
  assert.equal(one.songs[0]![1], null);
  assert.notEqual(one.songs[1]![1], null);
  const unknown = song({ title: "Slow Ferry", genre: "Folk" });
  const none = await replayGenres([unknown], answers, { hideStatement: () => true });
  assert.equal(none.songs[0]!.hidden, null);
});

test("each Library is a device of its own", async () => {
  // A cover takes the genre of the original only where the listener has the original.
  const original = song({ genre: "Folk" });
  const cover = song({
    title: "Harbor Lights (Paper Lanterns piano cover)",
    credit: "Quiet Keys",
  });
  const replay = await replayGenres([original, cover, { ...cover, library: 1 }], new Map());
  assert.deepEqual(
    replay.songs.map(({ decision }) => decision.genres),
    [["Folk"], ["Folk"], []],
  );
});

test("no request reaches the real network", async () => {
  const real = globalThis.fetch;
  let reached = 0;
  globalThis.fetch = async () => {
    reached += 1;
    return Response.json({});
  };
  try {
    await replayGenres([song()], new Map());
    assert.equal(reached, 0);
  } finally {
    globalThis.fetch = real;
  }
});

test("a request is told apart by its method and body", () => {
  assert.equal(requestKey("https://a.test/x?y=1"), "GET https://a.test/x?y=1");
  assert.equal(
    requestKey("https://a.test/q", { method: "post", body: new URLSearchParams({ query: "a b" }) }),
    "POST https://a.test/q query=a+b",
  );
});

test("the commands import saved answers and print totals, with no title, artist or path", () => {
  const pilot = mkdtempSync(join(tmpdir(), "genre-replay-"));
  const run = (script: string, ...args: readonly string[]) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [fileURLToPath(new URL(script, import.meta.url)), ...args],
      {
        encoding: "utf8",
        env: { ...process.env, WAVE_GENRE_PILOT_DIR: pilot },
        windowsHide: true,
      },
    );
    const output = stdout + stderr;
    assert.doesNotMatch(output, /Harbor|Lanterns|North Pier|genre-replay-/);
    return { status, output };
  };
  const save = (name: string, value: unknown) =>
    writeFileSync(join(pilot, name), JSON.stringify(value));
  try {
    const none = run("./measure-genre-replay.ts");
    assert.equal(none.status, 1);
    assert.match(none.output, /No sample\.json/);

    const copy = { lib: 0, credit: "Paper Lanterns", album: "Low Tide", duration_ms: 200_000 };
    save("all.json", [
      { ...copy, vid: "aaaaaaaaaaa", title: "Harbor Lights", year: 2015, genre: "" },
      { ...copy, vid: null, title: "North Pier", year: null, genre: "Folk" },
    ]);
    save("dzall.json", {
      song: { aaaaaaaaaaa: ["Paper Lanterns", 5, "Paper Lanterns", 0] },
      artist: { "Paper Lanterns": [5, "Paper Lanterns"] },
    });
    save("wdall.json", {
      A: { 5: ["folk music"] },
      W: { 5: [[["North Pier"], ["folk music"]]] },
    });
    save("today.json", { aaaaaaaaaaa: ["genre", "Rock"] });
    save("apgaps.json", {});
    const imported = run("./import-genre-replay.ts", pilot);
    assert.equal(imported.status, 0);
    assert.match(imported.output, /2 songs, 1 reference artists, 2 answers/);
    const again = run("./import-genre-replay.ts", pilot);
    assert.equal(again.status, 1);
    assert.match(again.output, /already frozen/);

    const { status, output } = run("./measure-genre-replay.ts");
    assert.equal(status, 0);
    assert.match(
      output,
      /Requests with no recorded answer, with Deezer's genres: query\.wikidata\.org 1, itunes\.apple\.com \d+/,
    );
    assert.match(output, /All songs, with Deezer's genres: 2 songs/);
    assert.match(output, /All songs, without Deezer's genres: 2 songs/);
    assert.match(output, /Any genre +1 \(50\.0%\) +2 \(100\.0%\)/);
    assert.match(output, /supported \(plain\) +1 \(50\.0%\) +1 \(50\.0%\)/);
    const dir = join(pilot, "genre-replay");
    const report = readFileSync(join(dir, "report.json"), "utf8");
    assert.deepEqual(JSON.parse(report).withDeezerGenres.all.today.fit, {
      exact: 1,
      related: 0,
      contradicts: 0,
    });
    assert.doesNotMatch(report, /Harbor|Lanterns|North Pier/);

    const tuning = run("./measure-genre-replay.ts", "--tuning");
    assert.match(tuning.output, /Tuning half/);
    assert.doesNotMatch(tuning.output, /Held-out|All songs/);
    const saved = JSON.parse(readFileSync(join(dir, "report.json"), "utf8")).withDeezerGenres;
    assert.deepEqual([saved.heldOut, saved.all], [undefined, undefined]);

    // A parse error quotes the text it stopped at.
    writeFileSync(join(dir, "answers-recorded.jsonl"), "Harbor Lights\n");
    assert.equal(run("./measure-genre-replay.ts").status, 1);
  } finally {
    rmSync(pilot, { recursive: true, force: true });
  }
});
