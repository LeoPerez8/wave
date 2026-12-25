import assert from "node:assert/strict";
import { test } from "node:test";
import { createLookups } from "./lookups.ts";

const song = {
  title: "Águas de Março",
  artist: "Elis Regina",
  album: "Elis & Tom",
  durationMs: 212_000,
};

const answering = (pages: Record<string, unknown>) => {
  const asked: string[] = [];
  const fetch = (async (url: string) => {
    asked.push(url);
    const host = new URL(url).hostname;
    const path = new URL(url).pathname;
    const body = pages[`${host}${path}`];
    return body === undefined
      ? new Response("no", { status: 500 })
      : new Response(JSON.stringify(body), { status: 200 });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
};

test("a song's lyrics come from LRCLIB and its year and number from Deezer, whose genre is never taken", async () => {
  const { fetch } = answering({
    "lrclib.net/api/search": [
      {
        trackName: "Águas de Março",
        artistName: "Elis Regina",
        albumName: "Elis & Tom",
        duration: 212,
        syncedLyrics: "[00:01.00] É pau",
      },
    ],
    "api.deezer.com/search/track": {
      data: [
        {
          id: 7,
          title: "Águas de Março",
          duration: 212,
          explicit_lyrics: false,
          artist: { name: "Elis Regina" },
          album: { id: 70, title: "Elis & Tom" },
        },
      ],
    },
    "api.deezer.com/album/70": {
      id: 70,
      genres: { data: [{ name: "MPB" }] },
      release_date: "1974-01-01",
    },
    "api.deezer.com/album/70/tracks": { data: [{ id: 7, track_position: 1, disk_number: 1 }] },
  });
  const found = await createLookups(fetch).lookUp(song);
  assert.equal(found?.lyrics?.text, "[00:01.00] É pau");
  assert.equal(found?.lyrics?.synced, true);
  assert.equal(found?.genre, null);
  assert.equal(found?.year, 1974);
  assert.equal(found?.trackNumber, 1);
  assert.equal(found?.explicit, "clean");
});

test("a song that has everything asks nothing, and no service answering is null", async () => {
  const { fetch, asked } = answering({});
  const lookups = createLookups(fetch);
  const has = {
    hasLyrics: true,
    genre: "MPB",
    trackNumber: 1,
    year: 1974,
    explicit: "clean" as const,
  };
  assert.equal((await lookups.lookUp(song, has))?.lyrics ?? null, null);
  assert.deepEqual(asked, []);
  assert.equal(await lookups.lookUp(song), null);
});

test("a music video downloaded as a song takes the album of the track it's the video of", async () => {
  const { fetch } = answering({
    "api.deezer.com/search/track": {
      data: [
        {
          id: 1,
          title: "Jumpsuit",
          duration: 238,
          explicit_lyrics: false,
          artist: { name: "Twenty One Pilots" },
          album: { id: 10, title: "Jumpsuit", cover_xl: "https://e/single.jpg" },
        },
        {
          id: 2,
          title: "Jumpsuit",
          duration: 238,
          explicit_lyrics: false,
          artist: { name: "Twenty One Pilots" },
          album: { id: 20, title: "Trench", cover_xl: "https://e/trench.jpg" },
        },
      ],
    },
    "api.deezer.com/album/20": {
      id: 20,
      genres: { data: [{ name: "Alternative" }] },
      release_date: "2018-10-05",
    },
    "api.deezer.com/album/20/tracks": { data: [{ id: 2, track_position: 1, disk_number: 1 }] },
  });
  const video = {
    title: "Jumpsuit",
    artist: "Twenty One Pilots",
    album: "Unknown Album",
    durationMs: 298_000,
  };
  const has = {
    hasLyrics: true,
    genre: null,
    trackNumber: null,
    year: null,
    explicit: "unknown" as const,
    albumless: "video" as const,
  };
  const found = await createLookups(fetch).lookUp(video, has);
  assert.equal(found?.album, "Trench");
  assert.equal(found?.year, 2018);
  assert.equal(found?.trackNumber, 1);
  assert.equal(found?.deezerAnswered, true);
});

const deezerTrack = (id: number, title: string, albumId: number) => ({
  id,
  title,
  duration: 212,
  explicit_lyrics: false,
  artist: { name: "Elis Regina" },
  album: { id: albumId, title: "Elis & Tom" },
});
const pages = (tracks: unknown[]) =>
  answering({
    "api.deezer.com/search/track": { data: tracks },
    "api.deezer.com/album/80": { id: 80, genres: { data: [{ name: "MPB" }, { name: "Jazz" }] } },
  });

test("a video without an album gets what the next run would, without taking the album", async () => {
  const { fetch, asked } = pages([deezerTrack(8, song.title + " (feat. X)", 80)]);
  const lookup = createLookups(fetch);
  const input = { ...song, album: null };
  const has = {
    hasLyrics: true,
    genre: null,
    trackNumber: null,
    year: null,
    explicit: "clean",
  } as const;
  const find = (albumless: "video" | "song") =>
    lookup.findDeezerTags(input, { ...has, albumless }, new AbortController().signal);
  const first = await find("video");
  const second = await find("song");
  assert.equal(second?.explicit, "clean");
  assert.deepEqual(first, second);
  assert.equal(first?.album, undefined);
  assert.equal(asked.length, 2);
});

test("Health searches LRCLIB by the bare title and first artist but checks the edition and length", async () => {
  const original = {
    ...song,
    title: song.title + " (feat. Tom Jobim) [Official Video]",
    artist: "Elis Regina - Topic",
  };
  const hit = {
    trackName: song.title,
    artistName: "Elis Regina & Tom Jobim",
    duration: 212,
    plainLyrics: "Words",
  };
  const signal = new AbortController().signal;
  // LRCLIB entries often leave a guest out: the words are the same.
  const alone = { ...hit, artistName: "Elis Regina", plainLyrics: "Alone" };
  for (const candidate of [
    hit,
    alone,
    { ...hit, trackName: song.title + " (Live)" },
    { ...hit, duration: 215 },
    { ...hit, duration: 0 },
  ]) {
    const io = answering({ "lrclib.net/api/search": [candidate] });
    const found = await createLookups(io.fetch).findHealthLyrics(original, signal, "fallback");
    const words = candidate === hit ? "Words" : candidate === alone ? "Alone" : null;
    assert.deepEqual(found, words === null ? null : { synced: false, text: words });
    assert.equal(new URL(io.asked[0]!).searchParams.get("q"), `${song.title} ${song.artist}`);
  }
  const both = answering({ "lrclib.net/api/search": [alone, hit] });
  const best = await createLookups(both.fetch).findHealthLyrics(original, signal, "fallback");
  assert.deepEqual(best, { synced: false, text: "Words" }, "the whole credit comes first");
});

test("a broader Deezer search cannot borrow a different release or pick a different remix", async () => {
  const input = { ...song, title: song.title + " (North Remix) [Official Video]" };
  const has = {
    hasLyrics: true,
    genre: null,
    trackNumber: null,
    year: null,
    explicit: "clean",
  } as const;
  for (const remix of ["North", "South"]) {
    const track = deezerTrack(8, song.title + " (" + remix + " Remix)", 80);
    const io = pages([{ ...track, album: { id: 80, title: "Other", cover_xl: "wrong" } }]);
    const found = await createLookups(io.fetch).findDeezerTags(
      input,
      has,
      new AbortController().signal,
      "fallback",
    );
    assert.equal(found !== null, remix === "North");
    assert.equal(found?.coverUrl, undefined);
    assert.equal(found?.year ?? null, null);
    assert.equal(found?.trackNumber ?? null, null);
    assert.ok(!decodeURIComponent(io.asked[0]!).includes("Official Video"));
  }
});

test("Health finds lyrics under the title's other script, and says when a song has no words", async () => {
  const signal = new AbortController().signal;
  const find = (entry: Record<string, unknown>, search: "health" | "fallback") =>
    createLookups(
      answering({ "lrclib.net/api/search": [{ duration: 200, ...entry }] }).fetch,
    ).findHealthLyrics(
      { title: "겨울바다 Winter Sea", artist: "Lumen (루멘)", album: "Tide", durationMs: 200_000 },
      signal,
      search,
    );
  const named = { trackName: "Winter Sea", artistName: "루멘" };
  assert.deepEqual(await find({ ...named, plainLyrics: "Waves" }, "health"), {
    synced: false,
    text: "Waves",
  });
  const wordless = { ...named, instrumental: true };
  assert.equal(await find(wordless, "health"), null, "a broader search may still find words");
  assert.equal(await find(wordless, "fallback"), "instrumental");
  assert.equal(await find({ ...wordless, duration: 150 }, "fallback"), null, "another cut");
});

test("Health finds a song on its own album when the track search ranks other releases", async () => {
  const signal = new AbortController().signal;
  const has = {
    hasLyrics: true,
    genre: null,
    trackNumber: null,
    year: null,
    explicit: "unknown",
  } as const;
  const track = (id: number, title: string, duration: number, artist = "Nova Maré") => ({
    id,
    title,
    duration,
    explicit_lyrics: true,
    artist: { name: artist },
    track_position: id,
    disk_number: 1,
  });
  const find = async (tracks: unknown[], album = "÷") => {
    const io = answering({
      "api.deezer.com/search/album": {
        data: [
          { id: 1, title: "Other" },
          { id: 2, title: "÷ (Deluxe)", cover_xl: "https://e/deluxe.jpg" },
        ],
      },
      "api.deezer.com/album/2": { id: 2, release_date: "2017-03-03" },
      "api.deezer.com/album/2/tracks": { data: tracks },
    });
    const found = await createLookups(io.fetch).findDeezerTags(
      { title: "Farol", artist: "Nova Maré", album, durationMs: 228_000 },
      has,
      signal,
      "album",
    );
    return { found, asked: io.asked };
  };
  // The audio of a music video runs longer than its album cut.
  const { found } = await find([track(3, "Farol (Live)", 228), track(4, "Farol", 212)]);
  assert.equal(found?.trackNumber, 4);
  assert.equal(found?.year, null, "Deezer may date the reissue");
  assert.equal(found?.editionYear, undefined, "another edition's");
  assert.equal(found?.coverUrl, "https://e/deluxe.jpg");
  assert.equal(found?.explicit, "unknown", "another cut's flag isn't this file's");
  assert.equal((await find([track(4, "Farol", 228)])).found?.explicit, "explicit");
  assert.equal((await find([track(4, "Farol", 400)])).found, null, "too long to be the song");
  const parts = [track(8, "Farol (Reprise)", 212), track(9, "Farol (Interlude)", 212)];
  assert.equal((await find(parts)).found, null, "an album's short pieces");
  const twice = [track(4, "Farol", 212), track(9, "Farol", 215)];
  assert.equal((await find(twice)).found, null, "two cuts its length can't tell apart");
  assert.equal((await find([...twice, track(12, "Farol", 229)])).found?.trackNumber, 12);
  assert.equal((await find([track(4, "Farol", 212, "Someone Else")])).found, null);
  const elsewhere = await find([track(4, "Farol", 212)], "×");
  assert.equal(elsewhere.found, null, "another album named by a symbol");
  assert.equal(elsewhere.asked.length, 1);
});

test("Health gives no number when releases disagree, and a tracklist that fails is no miss", async () => {
  const signal = new AbortController().signal;
  const at = (track_position: number) => ({
    data: [{ id: 1, title: "Farol", duration: 212, artist: { name: "Nova Maré" }, track_position }],
  });
  const find = (first: unknown, second: unknown, name = "Farol") =>
    createLookups(
      answering({
        "api.deezer.com/search/album": {
          data: [
            { id: 1, title: "Farol" },
            { id: 2, title: name },
          ],
        },
        "api.deezer.com/album/1": { id: 1, release_date: "2019-01-01" },
        "api.deezer.com/album/2": { id: 2, release_date: "2016-01-01" },
        "api.deezer.com/album/1/tracks": first,
        "api.deezer.com/album/2/tracks": second,
      }).fetch,
    ).findDeezerTags(
      { title: "Farol", artist: "Nova Maré", album: "Farol", durationMs: 228_000 },
      {
        hasLyrics: true,
        genre: null,
        trackNumber: null,
        year: null,
        explicit: "unknown",
      },
      signal,
      "album",
    );
  assert.equal(await find(at(1), at(4)), null, "a single named like its album");
  const agreed = await find(at(4), at(4));
  assert.equal(agreed?.trackNumber, 4);
  assert.equal(agreed?.editionYear, 2016, "the earliest");
  assert.equal(agreed?.year, null, "only an edition's year");
  assert.equal((await find(at(4), at(9), "Farol (Deluxe)"))?.trackNumber, 4, "the exact edition");
  const quota = { error: { code: 4 } };
  await assert.rejects(find(quota, at(9), "Farol (Deluxe)"));
});

test("Health rejects the wrong video edition", async () => {
  const signal = new AbortController().signal;
  const video = pages([deezerTrack(8, song.title, 80)]);
  const has = {
    albumless: "video",
    hasLyrics: true,
    genre: null,
    trackNumber: 1,
    year: 2000,
    explicit: "clean",
  } as const;
  assert.equal(
    await createLookups(video.fetch).findDeezerTags(
      { ...song, album: null, durationMs: 240000 },
      has,
      signal,
      "health",
    ),
    null,
  );
});
