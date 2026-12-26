/// <reference types="node" />
/** #2876: what Song Details reads of a song, from this device alone. */
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import {
  genreProfile,
  type GenreDecision,
  type PlayEvent,
  type PreciseGenre,
  type SongDetailGenre,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";

import {
  keepGenreClassification,
  keepTaggedTrackDecision,
  trackGenreCopy,
  videoGenreCopy,
} from "./db/genreClassifications.ts";
import { listGenres } from "./db/libraryQueries.ts";
import { recordPlay } from "./db/playHistory.ts";
import { removePlays } from "./db/playRemovals.ts";
import { linkFileSongs } from "./db/songs.ts";
import { songPlayTotals } from "./db/stats.ts";
import { keepStreamedGenre } from "./db/streamedGenres.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./db/testDatabase.ts";
import { deleteTracksById } from "./db/tracks.ts";
import { lastFmOf } from "./genreClassifier.ts";
import { selectLikelyGenres, selectSongDetails, type DetailedSong } from "./songDetails.ts";

const NOW = 1_000_000;
let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

const amber: YtAlbumSong = {
  videoId: "v-amber",
  title: "Amber",
  artists: ["Night Ferry"],
  album: "Harbour",
  albumId: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
};
const { videoId: _video, ...unsearchedAmber } = amber;

/** Adds a song as a scan does: its genre under the key the Library looks it up by. */
const add = (track: Parameters<typeof addTrack>[1]): number => {
  const id = addTrack(db, track);
  db.run(sql`UPDATE genres SET key = lower(name)`);
  return id;
};
/** Amber in the Library, linked to its song as a scan does. */
const library = (track: Partial<Parameters<typeof addTrack>[1]> = {}): number => {
  const id = add({
    title: "Amber",
    artist: "Night Ferry",
    album: "Harbour",
    durationMs: 180_000,
    ...track,
  });
  linkFileSongs(db, [id]);
  return id;
};

const play = (trackId: number | string, startedAt: number, counted = true): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 170_000,
  durationMs: 180_000,
  endReason: counted ? "completed" : "skipped",
  counted,
  source: "phone",
});
const stream = (startedAt: number, song = amber) =>
  recordPlay(db, play(`yt:${song.videoId}`, startedAt), false, song);

const read = (song: DetailedSong) => selectSongDetails(db, song, NOW);
const playsOf = (song: DetailedSong) => {
  const { plays, lastPlayedAt } = read(song);
  return [plays, lastPlayedAt];
};
const pageOf = (name: string) => listGenres(db).find((genre) => genre.name === name)?.id;
/** Each genre as "Rock", with "?" when it's probable and "›" when it has a page. */
const said = (genres: readonly SongDetailGenre[]) =>
  genres.map(({ name, probable, genreId }) => {
    assert.equal(genreId, pageOf(name) ?? null, `${name}'s page is the Library's`);
    return `${name}${probable ? "?" : ""}${genreId === null ? "" : " ›"}`;
  });
const genresOf = (song: DetailedSong) => said(read(song).genres);

const beside = (genre: string, confirmed = false): PreciseGenre => ({
  genre,
  confirmed,
  origin: "wikidata",
});
const decision = (outcome: "confirmed" | "provisional", ...genres: string[]) =>
  ({
    outcome,
    genres,
    evidence: [],
    reason: "catalogue",
    local: false,
  }) as unknown as GenreDecision;

describe("a song's plays", () => {
  test("its file's and its stream's count together, with the latest day of the two, as Stats counts them", () => {
    const trackId = library();
    recordPlay(db, play(trackId, 300), false);
    stream(500);
    stream(400);
    recordPlay(db, play(trackId, 600, false), false);
    assert.deepEqual(playsOf({ trackId }), [3, 500]);
    assert.deepEqual(playsOf({ song: amber }), [3, 500]);
    const [stats] = songPlayTotals(db, { from: null, to: NOW });
    assert.deepEqual([stats?.countedPlays, stats?.latestPlayAt], [3, 500]);
  });

  for (const album of [null, "Best Of"])
    test(`a stream heard ${album === null ? "without an album" : "on another album"} counts with the file it resolves to`, () => {
      const trackId = library();
      const elsewhere = { ...amber, album };
      for (const at of [400, 500, 600]) stream(at, elsewhere);
      assert.deepEqual(playsOf({ trackId, song: elsewhere }), [3, 600]);
      recordPlay(db, play(trackId, 700), false);
      assert.deepEqual(playsOf({ trackId, song: elsewhere }), [4, 700]);
      assert.equal(read({ trackId, song: elsewhere }).copy?.recording.album, "Harbour");
    });

  test("a file and a stream that are one song count its plays once", () => {
    const trackId = library();
    recordPlay(db, play(trackId, 300), false);
    stream(500);
    assert.deepEqual(playsOf({ trackId, song: amber }), [2, 500]);
  });

  test("a play removed from Listening History counts in neither", () => {
    const trackId = library();
    recordPlay(db, play(trackId, 300), false);
    const last = stream(500);
    removePlays(db, [last], NOW);
    assert.deepEqual(playsOf({ trackId }), [1, 300]);
  });

  test("a song never heard has none, and reading it writes nothing", () => {
    const trackId = library();
    const before = db.get(sql`SELECT total_changes() AS n`);
    assert.deepEqual(playsOf({ trackId }), [0, null]);
    assert.deepEqual(playsOf({ song: amber }), [0, null]);
    assert.deepEqual(playsOf({ song: { ...amber, title: "Bridge", videoId: "v-other" } }), [
      0,
      null,
    ]);
    selectLikelyGenres(db, read({ trackId }).copy!.recording, null, () => null);
    assert.deepEqual(db.get(sql`SELECT total_changes() AS n`), before);
  });

  test("an unsearched song has the plays of the recording it matches, and none without one", () => {
    stream(500);
    assert.deepEqual(playsOf({ song: unsearchedAmber }), [1, 500]);
    assert.deepEqual(playsOf({ song: { ...unsearchedAmber, title: "Bridge" } }), [0, null]);
  });

  test("a missing song keeps its plays and has no file", () => {
    const trackId = library();
    recordPlay(db, play(trackId, 300), false);
    db.run(sql`UPDATE tracks SET path = NULL WHERE id = ${trackId}`);
    assert.deepEqual(playsOf({ trackId }), [1, 300]);
    assert.equal(read({ trackId }).file, null);
  });

  test("a song deleted meanwhile has nothing to say", () => {
    const trackId = library();
    deleteTracksById(db, [trackId]);
    const { genres, file, copy } = read({ trackId });
    assert.deepEqual([genres, file, copy], [[], null, null]);
  });
});

describe("a song's genres", () => {
  test("its own comes first, then the one beside it with its certainty, each with its page", () => {
    const trackId = library({ genre: "Rock" });
    assert.deepEqual(genresOf({ trackId }), ["Rock ›"]);
    const decide = (genre: PreciseGenre) =>
      keepTaggedTrackDecision(db, trackId, { recording: "r", rules: "1", beside: genre });
    decide(beside("Nu Metal"));
    assert.deepEqual(genresOf({ trackId }), ["Rock ›", "Nu Metal? ›"]);
    decide(beside("Nu Metal", true));
    assert.deepEqual(genresOf({ trackId }), ["Rock ›", "Nu Metal ›"]);
  });

  test("every value of its tag is there, one without a page too", () => {
    const trackId = library({ genre: "Rock" });
    db.run(sql`UPDATE tracks SET genres = '["Rock","Shoegaze"]' WHERE id = ${trackId}`);
    assert.deepEqual(genresOf({ trackId }), ["Rock ›", "Shoegaze"]);
  });

  test("an untagged song has the probable one kept for it", () => {
    const trackId = library();
    keepGenreClassification(
      db,
      "r",
      [trackGenreCopy(trackId)],
      decision("provisional", "Trap"),
      "1",
      1,
      beside("Trap"),
    );
    assert.deepEqual(genresOf({ trackId }), ["Trap? ›"]);
  });

  test("a song the Library lists as Brazilian funk says so, probable when only its artist tells", () => {
    add({ title: "Baile", artist: "MC Ferry", genre: "Funk Carioca" });
    const trackId = add({ title: "Onda", artist: "MC Ferry", genre: "Soul & Funk" });
    assert.deepEqual(genresOf({ trackId }), ["Brazilian Funk? ›"]);
  });

  test("a stream has its stored classification, confirmed or probable", () => {
    const keep = (kept: GenreDecision) =>
      keepGenreClassification(db, "r", [videoGenreCopy(amber.videoId)], kept, "1", 1);
    keep(decision("provisional", "Trap", "Pop"));
    assert.deepEqual(genresOf({ song: amber }), ["Trap?"]);
    keep(decision("confirmed", "Trap"));
    add({ title: "Other", genre: "Trap" });
    assert.deepEqual(genresOf({ song: amber }), ["Trap ›"]);
  });

  test("a stream the Library has takes the Library song's genres", () => {
    library({ genre: "Rock" });
    keepStreamedGenre(db, amber.videoId, "Pop");
    assert.deepEqual(genresOf({ song: amber }), ["Rock ›"]);
  });

  test("a stream's Soul & Funk is Brazilian funk when the Library knows its artist by it", () => {
    keepStreamedGenre(db, amber.videoId, "Soul & Funk");
    assert.deepEqual(genresOf({ song: amber }), ["Soul & Funk"]);
    add({ title: "Baile", artist: "Night Ferry", genre: "Funk Carioca" });
    assert.deepEqual(genresOf({ song: amber }), ["Brazilian Funk?"]);
  });
});

describe("a genre for a song with none stored", () => {
  const song = (title: string, credit: string) => ({
    title,
    credit,
    album: null,
    durationMs: 0,
  });
  const likely = async (
    title: string,
    credit: string,
    profileOf = (_: string) => null as never,
  ) => {
    const recording = song(title, credit);
    return said(selectLikelyGenres(db, recording, await lastFmOf(recording, null), profileOf));
  };

  test("is the one the genre decision takes from the Last.fm labels Wave ships", async (t) => {
    t.mock.method(globalThis, "fetch", () => assert.fail("nothing is asked online"));
    assert.deepEqual(await likely("Selfish", "*NSYNC"), ["Pop"]);
    // A precise label no other source supports yet is only probable.
    assert.deepEqual(await likely("Chop Suey!", "System of a Down"), ["Nu Metal?"]);
  });

  test("falls back on the artist's strongest family, always probable", async () => {
    const profile = genreProfile([{ genre: "Trap" }, { genre: "Rap" }, { genre: "Pop" }]);
    assert.deepEqual(await likely("Nobody Knows This", "Unheard Band", () => profile as never), [
      "Hip-Hop?",
    ]);
    add({ title: "Amber", artist: "Unheard Band", genre: "Grunge" });
    add({ title: "Rock", artist: "Else", genre: "Rock" });
    assert.deepEqual(await likely("Nobody Knows This", "Unheard Band"), ["Rock? ›"]);
    assert.deepEqual(await likely("Nobody Knows This", "Nobody"), []);
    const [standIn] = selectLikelyGenres(
      db,
      song("Nobody Knows This", "Unheard Band"),
      null,
      () => null,
    );
    assert.equal(standIn?.standIn, true);
  });
});
