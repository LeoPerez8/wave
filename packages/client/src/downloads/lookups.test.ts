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

test("a song's lyrics come from LRCLIB and its genre, year and number from Deezer", async () => {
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
  assert.equal(found?.genre, "MPB");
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

test("Deezer's genres come only from the same recording, and keep every album genre", async () => {
  const has = {
    hasLyrics: true,
    genre: null,
    trackNumber: 1,
    year: 2000,
    explicit: "clean",
  } as const;
  const signal = new AbortController().signal;
  const live = pages([deezerTrack(8, "Águas de Março (Ao Vivo)", 80)]);
  assert.equal(await createLookups(live.fetch).findDeezerTags(song, has, signal), null);
  const studio = pages([deezerTrack(8, "Águas de Março", 80)]);
  const found = await createLookups(studio.fetch).findDeezerTags(song, has, signal);
  assert.equal(found?.genre, "MPB");
  assert.deepEqual(found?.genres, ["MPB", "Jazz"]);
});

test("a video without an album can get the same genre as the next run without taking the album", async () => {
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
  assert.equal(second?.genre, "MPB");
  assert.deepEqual(first, second);
  assert.equal(first?.album, undefined);
  assert.equal(asked.length, 3);
});
