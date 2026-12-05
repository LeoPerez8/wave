import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  completeMagicRadioBatch,
  DEFAULT_DJ_SETTINGS,
  djArtistTile,
  djRoundTurns,
  DJ_ROUND_NEIGHBOURS,
  magicArtistKey,
  magicBatchRadios,
  magicDjFirstSong,
  parseMagicSession,
  startDjQueue,
  ytTrackId,
  type DjVariety,
  type MagicSession,
  type RankedRadioSong,
} from "./index.ts";

/** A source of numbers that walks a fixed list, for draws a test can follow. */
const walk = (...values: number[]): (() => number) => {
  let at = 0;
  return () => values[at++ % values.length]!;
};

const names = (count: number): string[] => Array.from({ length: count }, (_, at) => `Artist ${at}`);

const keys = (list: readonly string[]): string[] => list.map(magicArtistKey);

const session = (artists: readonly string[], variety: DjVariety = "medium"): MagicSession =>
  startDjQueue(
    artists.map((name) => djArtistTile(name)!),
    { id: "dj1", settings: { ...DEFAULT_DJ_SETTINGS, variety } },
  )!;

const song = (videoId: string, artist: string): RankedRadioSong => ({
  trackId: ytTrackId(videoId),
  artists: [magicArtistKey(artist)],
  genre: null,
  style: null,
  source: "stream",
  song: {
    videoId,
    title: `Song ${videoId}`,
    artists: [artist],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  },
  radio: { id: `artist:${magicArtistKey(artist)}`, position: 0 },
  score: 10,
});

/** Ranked candidates: five songs by each of [artists], the radio's order mixing them. */
const candidates = (artists: readonly string[], batch: number): RankedRadioSong[] =>
  Array.from({ length: 5 }, (_, round) =>
    artists.map((artist, at) => song(`b${batch}-${at}-${round}`, artist)),
  ).flat();

/** Who each song of [songs] is by, as the test's names. */
const by = (songs: readonly RankedRadioSong[], artists: readonly string[]): string[] =>
  songs.map(
    (each) => artists.find((name) => magicArtistKey(name) === each.artists[0]) ?? "neighbour",
  );

/** Plays [count] batches and reports the turn songs separately from the batch fillers. */
const play = (
  started: MagicSession,
  count: number,
  pool: readonly string[],
  random: () => number = walk(0.3, 0.7, 0.1, 0.9, 0.5),
): { readonly played: string[]; readonly turnPlayed: string[]; readonly session: MagicSession } => {
  let current = started;
  const played: string[] = [];
  const turnPlayed: string[] = [];
  for (let batch = 0; batch < count; batch++) {
    const drawn = magicBatchRadios(current, random);
    const done = completeMagicRadioBatch(drawn.session, candidates(pool, batch), []);
    played.push(...by(done.songs, pool));
    turnPlayed.push(...by(done.songs.slice(0, drawn.session.djTurns!.turns.length), pool));
    current = done.session;
  }
  return { played, turnPlayed, session: current };
};

describe("the DJ's rounds", () => {
  test("Close and Wide add fractional neighbour turns between adjacent steps", () => {
    assert.ok(DJ_ROUND_NEIGHBOURS.close > DJ_ROUND_NEIGHBOURS.low);
    assert.ok(DJ_ROUND_NEIGHBOURS.close < DJ_ROUND_NEIGHBOURS.medium);
    assert.ok(DJ_ROUND_NEIGHBOURS.wide > DJ_ROUND_NEIGHBOURS.medium);
    assert.ok(DJ_ROUND_NEIGHBOURS.wide < DJ_ROUND_NEIGHBOURS.high);
    const one = "picked";
    assert.deepEqual(djRoundTurns([one], null, "close", 6, walk(0.5)).turns, [
      one,
      one,
      null,
      one,
      one,
      null,
    ]);
    assert.deepEqual(djRoundTurns([one], null, "wide", 5, walk(0.5)).turns, [
      one,
      null,
      one,
      null,
      null,
    ]);
  });

  test("each round turns to every selected artist once, in a shuffled order", () => {
    const selected = keys(names(4));
    const first = djRoundTurns(selected, null, "low", 4, walk(0.9, 0.9, 0.9));
    const again = djRoundTurns(selected, null, "low", 4, walk(0, 0, 0));
    for (const plan of [first, again])
      assert.deepEqual([...plan.turns].sort(), [...selected].sort());
    assert.notDeepEqual(first.turns, again.turns);
  });

  test("Artist variety adds neighbours between rounds: Low none, Medium one, High two", () => {
    const selected = keys(names(3));
    const plan = (variety: DjVariety) =>
      djRoundTurns(selected, null, variety, 8, walk(0.5)).turns.map((turn) =>
        turn === null ? "n" : "a",
      );
    assert.deepEqual(plan("low"), ["a", "a", "a", "a", "a", "a", "a", "a"]);
    assert.deepEqual(plan("medium"), ["a", "a", "a", "n", "a", "a", "a", "n"]);
    assert.deepEqual(plan("high"), ["a", "a", "a", "n", "n", "a", "a", "a"]);
  });

  test("a round picks up where the last batch left it", () => {
    const selected = keys(names(5));
    const first = djRoundTurns(selected, null, "medium", 3, walk(0.4, 0.2, 0.8));
    const next = djRoundTurns(selected, first.round, "medium", 3, walk(0.4, 0.2, 0.8));
    assert.deepEqual([...first.turns, ...next.turns.slice(0, 2)].sort(), [...selected].sort());
    assert.equal(next.turns[2], null);
  });

  test("a new round doesn't start with the artist the last one ended with", () => {
    const selected = keys(names(2));
    for (const value of [0, 0.3, 0.6, 0.99]) {
      const turns = djRoundTurns(selected, null, "low", 10, walk(value)).turns;
      for (let at = 1; at < turns.length; at++) assert.notEqual(turns[at], turns[at - 1]);
    }
  });

  test("a single selected artist plays every turn but the neighbours'", () => {
    const [only] = keys(names(1));
    assert.deepEqual(djRoundTurns([only!], null, "high", 6, walk(0.5)).turns, [
      only,
      null,
      null,
      only,
      null,
      null,
    ]);
  });
});

/** The turns the first batch of [started] holds, as `magicBatchRadios` draws them with `walk(0.5)`. */
const drawnTurns = (started: MagicSession) =>
  magicBatchRadios(started, walk(0.5)).session.djTurns!.turns;

const nameOf = (key: string): string =>
  names(30).find((name) => magicArtistKey(name) === key) ?? key;

describe("a DJ session's batches", () => {
  test("every selected artist plays, none twice before every one has", () => {
    const artists = names(12);
    const { turnPlayed } = play(session(artists, "low"), 8, artists);
    assert.equal(turnPlayed.length, 24);
    for (let round = 0; round < 2; round++)
      assert.deepEqual(turnPlayed.slice(round * 12, round * 12 + 12).sort(), [...artists].sort());
  });

  test("a neighbour plays after each round, as many as Artist variety says", () => {
    const artists = names(3);
    const pool = [...artists, "Near A", "Near B", "Near C"];
    const medium = play(session(artists, "medium"), 2, pool).turnPlayed;
    assert.deepEqual(
      medium.map((name) => (artists.includes(name) ? "a" : "n")),
      ["a", "a", "a", "n", "a", "a"],
    );
    const high = play(session(artists, "high"), 2, pool).turnPlayed;
    assert.deepEqual(
      high.map((name) => (artists.includes(name) ? "a" : "n")),
      ["a", "a", "a", "n", "n", "a"],
    );
    // Two neighbours in a row are two different artists.
    assert.notEqual(high[3], high[4]);
  });

  test("a neighbour never takes a selected artist's turn, even ranked first", () => {
    const artists = names(2);
    const ranked = [
      ...Array.from({ length: 10 }, (_, at) => song(`near${at}`, "Near")),
      ...candidates(artists, 0),
    ];
    const started = session(artists, "medium");
    const done = completeMagicRadioBatch(magicBatchRadios(started, walk(0.5)).session, ranked, []);
    assert.deepEqual(
      by(done.songs.slice(0, 3), artists).map((name) => (artists.includes(name) ? "a" : "n")),
      ["a", "a", "n"],
    );
  });

  test("an artist with no song left skips their turn, and the others keep theirs", () => {
    const artists = names(3);
    const ranked = candidates(artists.slice(0, 2), 0);
    const started = session(artists, "low");
    const done = completeMagicRadioBatch(magicBatchRadios(started, walk(0.5)).session, ranked, []);
    const played = by(done.songs, artists);
    assert.deepEqual(played.slice(0, 2), artists.slice(0, 2));
    // The third selected artist has no song for its turn; the others keep theirs.
    assert.equal(
      drawnTurns(started).filter((turn) => turn !== magicArtistKey("Artist 2")).length,
      2,
    );
  });

  test("each batch reads the radios of the artists whose turns it holds", () => {
    const artists = names(12);
    const drawn = magicBatchRadios(session(artists, "low"), walk(0.3, 0.6, 0.9));
    const turns = drawn.session.djTurns!.turns;
    assert.equal(turns.length, 3);
    assert.deepEqual(
      drawn.seeds.map((seed) => magicArtistKey(seed.title)),
      turns,
    );
    // Asked again for the same batch, the draw stands.
    assert.deepEqual(magicBatchRadios(drawn.session, walk(0.1)).seeds, drawn.seeds);
  });

  test("the song that started the session took its artist's turn", () => {
    const artists = names(4);
    const drawn = magicBatchRadios(session(artists, "low"), walk(0.2, 0.4, 0.6));
    const first = drawn.session.djTurns!.turns[2]!;
    const name = artists.find((each) => magicArtistKey(each) === first)!;
    const started = { ...magicDjFirstSong(drawn.session, [name]), used: ["42"] };
    const done = completeMagicRadioBatch(started, candidates(artists, 0), []);
    const played = [name, ...by(done.songs.slice(0, 2), artists)];
    assert.equal(done.songs.length, 9);
    assert.deepEqual(
      [...played].sort(),
      drawn.session.djTurns!.turns.map((turn) => nameOf(turn!)).sort(),
    );
  });

  test("its rounds survive a restart", () => {
    const artists = names(5);
    const { session: after } = play(session(artists, "medium"), 1, artists);
    const drawn = magicBatchRadios(after, walk(0.5)).session;
    assert.deepEqual(parseMagicSession(JSON.parse(JSON.stringify(drawn))), drawn);
  });

  test("Close's half a neighbour's turn survives a restart", () => {
    const drawn = magicBatchRadios(session(names(3), "close"), walk(0.5)).session;
    assert.equal(drawn.djRound?.neighbours, 0.5);
    assert.deepEqual(parseMagicSession(JSON.parse(JSON.stringify(drawn))), drawn);
  });
});
