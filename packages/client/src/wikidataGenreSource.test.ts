/// <reference types="node" />
/** #2809: Wikidata's genres through the shared classifier, over a fake network. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { WIKIDATA_GENRE_SOURCE, genreRecordingKey, type GenreRecording } from "@wave/core";
import { sql } from "drizzle-orm";
import {
  appleGenreSource,
  createGenreClassifier,
  createGenreHostQueues,
  deezerGenreSource,
  startGenrePass,
  wikidataGenreSource,
  type GenreSource,
} from "./genreClassifier.ts";
import {
  genreClassification,
  pendingGenreCopies,
  pendingGenreTracks,
  trackGenreCopy,
} from "./db/genreClassifications.ts";
import {
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  reopenTestDatabase,
  type TestDatabase,
} from "./db/testDatabase.ts";

const recording = (title: string, credit = "Linkin Park"): GenreRecording => ({
  title,
  credit,
  album: null,
  durationMs: 200_000,
});

interface Track {
  readonly title: string;
  readonly artist: string;
  readonly artistId: number;
}

interface FakeArtist {
  readonly genres?: readonly string[];
  readonly songs?: Readonly<Record<string, readonly string[]>>;
}

const LINKIN_PARK: FakeArtist = {
  genres: ["nu metal", "alternative rock", "jazz"],
  songs: { Numb: ["nu metal"], "In the End": ["rap rock"] },
};

/** Deezer, Apple and Wikidata, faked: [wikidata] answers by "P2722 <id>" (Deezer) or "P2850 <id>" (Apple). */
const network = (options: {
  deezer?: readonly Track[];
  apple?: readonly Track[];
  wikidata?: Readonly<Record<string, FakeArtist>>;
  status?: () => number;
}) => {
  const asked: { id: string; agent: string | null; url: string }[] = [];
  const entity = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.host === "query.wikidata.org") {
      const [, property, value] = /wdt:(P2722|P2850) "(\d+)"/.exec(url.searchParams.get("query")!)!;
      const id = `${property} ${value}`;
      asked.push({ id, agent: new Headers(init?.headers).get("user-agent"), url: url.href });
      const artist = options.wikidata?.[id];
      const row = (genres: readonly string[], titles: string, song?: string) => ({
        item: entity("Q1"),
        ...(song === undefined ? {} : { song: entity(song) }),
        genres: { value: genres.join("\n") },
        titles: { value: titles },
        performers: { value: song === undefined ? "0" : "1" },
      });
      const bindings =
        artist === undefined
          ? []
          : [
              row(artist.genres ?? [], ""),
              ...Object.entries(artist.songs ?? {}).map(([title, genres], at) =>
                row(genres, title, `Q${at + 2}`),
              ),
            ];
      return json({ results: { bindings } }, options.status?.() ?? 200);
    }
    const term = `${url.searchParams.get("q") ?? ""}${url.searchParams.get("term") ?? ""}`;
    if (url.host === "itunes.apple.com")
      return json({
        results: (options.apple ?? [])
          .filter((track) => term.includes(track.title))
          .map((track, at) => ({
            wrapperType: "track",
            kind: "song",
            trackId: at + 1,
            trackName: track.title,
            artistName: track.artist,
            artistId: track.artistId,
            trackTimeMillis: 200_000,
          })),
      });
    if (url.pathname.startsWith("/album/")) return json({ id: 3, genres: { data: [] } });
    return json({
      data: (options.deezer ?? [])
        .filter((track) => url.pathname === "/search/track" && term.includes(track.title))
        .map((track, at) => ({
          id: at + 1,
          title: track.title,
          duration: 200,
          artist: { id: track.artistId, name: track.artist },
          album: { id: 3, title: "Album" },
        })),
    });
  }) as typeof globalThis.fetch;
  const sources: GenreSource[] = [
    deezerGenreSource(fetch),
    wikidataGenreSource(fetch),
    appleGenreSource(fetch),
  ];
  return { sources, asked, ids: () => asked.map(({ id }) => id) };
};

const track = (title: string, artistId = 92, artist = "Linkin Park"): Track => ({
  title,
  artist,
  artistId,
});

/** Classifies the Library song [title] of [db], added when it isn't there. */
const classifying = (
  db: TestDatabase,
  sources: readonly GenreSource[],
  options: { enabled?: () => boolean; now?: () => number } = {},
) => {
  const queues = createGenreHostQueues({ sleep: async () => {}, now: options.now ?? (() => 0) });
  const classifier = createGenreClassifier({ db, sources, queues, ...options });
  return {
    queues,
    classify: (title: string, credit?: string) => {
      const song = recording(title, credit);
      const id =
        db.get<{ id: number }>(sql`SELECT id FROM tracks WHERE title = ${title}`)?.id ??
        addTrack(db, { title, artist: song.credit, album: "" });
      return classifier.classify({
        copy: trackGenreCopy(id),
        recording: song,
        // After the Last.fm index: only the network confirms.
        year: 2021,
      });
    },
  };
};

describe("Wikidata's genres", () => {
  test("one request serves every song by the artist, and is kept across restarts", async () => {
    const net = network({
      deezer: ["Numb", "In the End", "Faint"].map((title) => track(title)),
      wikidata: { "P2722 92": LINKIN_PARK },
    });
    let db = await openTestDatabase();
    const numb = await classifying(db, net.sources).classify("Numb");
    assert.equal(numb.outcome, "confirmed");
    assert.deepEqual(numb.genres, ["Nu Metal"]);
    db = await reopenTestDatabase(db);
    const { classify } = classifying(db, net.sources);
    assert.deepEqual((await classify("In the End")).genres, ["Rap Rock"]);
    // No genre stated on this one: the artist's style, as the index of their songs supports it.
    const faint = await classify("Faint");
    assert.equal(faint.outcome, "provisional");
    assert.equal(faint.genres[0], "Nu Metal");
    assert.ok(!faint.genres.includes("Jazz"));
    assert.deepEqual(net.ids(), ["P2722 92"]);
  });

  test("the request names no song, artist or listener", async () => {
    const net = network({ deezer: [track("Numb")], wikidata: { "P2722 92": LINKIN_PARK } });
    await classifying(await openTestDatabase(), net.sources).classify("Numb");
    assert.equal(net.asked[0]?.agent, "Wave/1.0 (music player)");
    assert.doesNotMatch(decodeURIComponent(net.asked[0]!.url), /Numb|Linkin/);
  });

  test("an artist known by name alone is never asked about", async () => {
    const net = network({ wikidata: { "P2722 92": LINKIN_PARK } });
    const decision = await classifying(await openTestDatabase(), net.sources).classify("Numb");
    assert.equal(decision.outcome, "unknown");
    assert.deepEqual(net.asked, []);
  });

  test("another song's match tells the artist, unless two homonyms are matched", async () => {
    const wikidata = { "P2722 92": LINKIN_PARK, "P2722 7": { genres: ["jazz"] } };
    const one = network({ deezer: [track("Faint")], wikidata });
    const db = await openTestDatabase();
    const { classify } = classifying(db, one.sources);
    await classify("Faint");
    assert.deepEqual((await classify("Numb")).genres, ["Nu Metal"]);

    const two = network({ deezer: [track("Faint"), track("Blue Room", 7)], wikidata });
    const homonyms = classifying(await openTestDatabase(), two.sources);
    await homonyms.classify("Faint");
    await homonyms.classify("Blue Room");
    assert.equal((await homonyms.classify("Numb")).outcome, "unknown");
  });

  test("a song classified before its artist was proven is decided again", async () => {
    const net = network({ deezer: [track("Faint")], wikidata: { "P2722 92": LINKIN_PARK } });
    const db = await openTestDatabase();
    const { classify } = classifying(db, net.sources);
    assert.equal((await classify("Numb")).outcome, "unknown");
    const key = genreRecordingKey(recording("Numb"))!;
    const { rules } = genreClassification(db, key)!;
    const pending = () =>
      pendingGenreCopies(
        db,
        rules,
        pendingGenreTracks(db, rules).map(({ trackId }) => trackId),
      ).map((copy) => copy.recording.title);
    assert.deepEqual(pending(), []);
    await classify("Faint");
    assert.deepEqual(pending(), ["Numb"]);
  });

  test("Apple's id is asked when Deezer has none, or Wikidata has nobody by it", async () => {
    const wikidata = { "P2850 148": LINKIN_PARK };
    const apple = [track("Numb", 148)];
    const onlyApple = network({ apple, wikidata });
    const first = await classifying(await openTestDatabase(), onlyApple.sources).classify("Numb");
    assert.deepEqual(first.genres, ["Nu Metal"]);
    assert.deepEqual(onlyApple.ids(), ["P2850 148"]);
    const both = network({ deezer: [track("Numb")], apple, wikidata });
    const second = await classifying(await openTestDatabase(), both.sources).classify("Numb");
    assert.deepEqual(second.genres, ["Nu Metal"]);
    assert.deepEqual(both.ids(), ["P2722 92", "P2850 148"]);
  });

  test("a 403 or 429 pauses the requests, and the artist is asked again later", async () => {
    for (const refusal of [403, 429]) {
      let status = refusal;
      let now = 0;
      const net = network({
        deezer: [track("Numb"), track("Faint")],
        wikidata: { "P2722 92": LINKIN_PARK },
        status: () => status,
      });
      const { classify } = classifying(await openTestDatabase(), net.sources, { now: () => now });
      assert.equal((await classify("Numb")).outcome, "unknown");
      status = 200;
      await classify("Faint");
      assert.equal(net.asked.length, 1, "nothing is sent while paused");
      now += 60 * 60_000;
      assert.equal((await classify("Numb")).outcome, "confirmed");
    }
  });

  test("Fix songs online off sends nothing, turned off midway too", async () => {
    const net = network({ deezer: [track("Numb")], wikidata: { "P2722 92": LINKIN_PARK } });
    const db = await openTestDatabase();
    addTrack(db, { title: "Numb", artist: "Linkin Park", album: "" });
    const queues = createGenreHostQueues({ sleep: async () => {} });
    const pass = startGenrePass({
      db,
      classifier: createGenreClassifier({ db, sources: net.sources, queues }),
      sources: net.sources.map((source) => source.source),
      streamedSongs: () => new Map(),
      enabled: () => false,
      idle: () => true,
      sleep: async () => {},
    });
    for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setImmediate(resolve));
    await pass.stop();
    assert.deepEqual(net.asked, []);

    let on = true;
    const [deezer, ...rest] = net.sources;
    const turnsOff: GenreSource = {
      ...deezer!,
      ask: async (...args) => {
        const answer = await deezer!.ask(...args);
        on = false;
        return answer;
      },
    };
    await classifying(db, [turnsOff, ...rest], { enabled: () => on }).classify("Numb");
    assert.deepEqual(net.asked, []);
  });

  test("an answer kept before the artist's id was is used, and asked again for the id", async () => {
    const db = await openTestDatabase({ through: "0105_song_list_revision" });
    const finding = { albumId: 3, albumGenres: ["Rock"], artistAlbumGenres: [] };
    const answer = { source: "deezer", version: "deezer/2", checkedAt: 1, finding };
    db.run(sql`INSERT INTO genre_source_answers (recording, source, version, answer, checked_at)
      VALUES (${genreRecordingKey(recording("Numb"))}, 'deezer', 'deezer/2',
        ${JSON.stringify(answer)}, 1)`);
    await migrateTestDatabase(db);
    const off = network({ deezer: [track("Numb")], wikidata: { "P2722 92": LINKIN_PARK } });
    const kept = await classifying(db, off.sources, { enabled: () => false }).classify("Numb");
    assert.deepEqual(kept.genres, ["Rock"]);
    const fresh = await classifying(db, off.sources).classify("Numb");
    assert.deepEqual(fresh.genres, ["Nu Metal"]);
    assert.deepEqual(fresh.evidence[0]?.version, WIKIDATA_GENRE_SOURCE.version);
  });
});
