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

test("a song's lyrics come from LRCLIB and its year and number from Deezer, whose genre is only probable", async () => {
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

test("Health searches a shorter credit but checks the original guests, edition and length", async () => {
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
  for (const candidate of [
    hit,
    { ...hit, artistName: "Elis Regina" },
    { ...hit, trackName: song.title + " (Live)" },
    { ...hit, duration: 215 },
    { ...hit, duration: 0 },
  ]) {
    const io = answering({ "lrclib.net/api/search": [candidate] });
    const found = await createLookups(io.fetch).findLyrics(original, signal, "fallback");
    assert.equal(found?.text ?? null, candidate === hit ? "Words" : null);
    const url = new URL(io.asked[0]!);
    assert.equal(url.searchParams.get("track_name"), song.title);
    assert.equal(url.searchParams.get("artist_name"), song.artist);
  }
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
    assert.equal(found?.genre ?? null, remix === "North" ? "MPB" : null);
    assert.equal(found?.coverUrl, undefined);
    assert.equal(found?.year ?? null, null);
    assert.equal(found?.trackNumber ?? null, null);
    assert.ok(!decodeURIComponent(io.asked[0]!).includes("Official Video"));
  }
});

test("Health keeps single-letter guests and rejects the wrong video edition", async () => {
  const signal = new AbortController().signal;
  const io = answering({
    "lrclib.net/api/search": [
      { trackName: song.title, artistName: song.artist, duration: 212, plainLyrics: "Wrong" },
    ],
  });
  assert.equal(
    await createLookups(io.fetch).findLyrics(
      { ...song, title: song.title + " (feat. X)" },
      signal,
      "fallback",
    ),
    null,
  );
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
test("Health can use a verified credit variant for genre alone", async () => {
  const has = {
    hasLyrics: true,
    genre: null,
    trackNumber: null,
    year: null,
    explicit: "unknown",
  } as const;
  for (const [artist, credit, title, trackTitle, album, release, ok] of [
    [
      "Korn",
      "Ko\u042fn",
      "Freak on a Leash",
      "Freak On a Leash",
      "Follow the Leader",
      "Follow the Leader",
      true,
    ],
    ["WannaOne", "WANNA ONE", "Boomerang", "BOOMERANG", "Record", "Record", true],
    [
      "NCT",
      "NCT U",
      "Baby Dont Stop",
      "Baby Don\u2019t Stop",
      "NCT 2018 EMPATHY",
      "NCT 2018 EMPATHY",
      true,
    ],
    [
      "NCT",
      "NCT 2018",
      "Black on Black",
      "Black on Black",
      "NCT 2018 EMPATHY",
      "NCT 2018 EMPATHY",
      true,
    ],
    ["NCT", "NCT U", "Baby Dont Stop", "Baby Don\u2019t Stop", "Other", "NCT 2018 EMPATHY", false],
    ["Korn", "Ko\u042fn", "Freak on a Leash", "Freak on a Leash (Live)", "Album", "Album", false],
    ["Billie Eilish", "Chase & Status", "Blind Faith", "Blind Faith", "Album", "Album", false],
    ["Tame Impala", "Tame Impala", "Dracula", "Dracula (with JENNIE)", "Dracula", "Dracula", false],
    [
      "The Chainsmokers",
      "The Chainsmokers",
      "Closer",
      "Closer (R3hab Remix)",
      "Closer",
      "Closer",
      false,
    ],
  ] as const) {
    const io = pages([
      {
        ...deezerTrack(8, trackTitle, 80),
        artist: { name: credit },
        album: { id: 80, title: release, cover_xl: "wrong" },
      },
    ]);
    const found = await createLookups(io.fetch).findDeezerTags(
      { ...song, title, artist, album },
      has,
      new AbortController().signal,
      "fallback",
    );
    assert.equal(found?.genre ?? null, ok ? "MPB" : null, title);
    assert.equal(found?.coverUrl, undefined);
    assert.equal(found?.explicit ?? "unknown", "unknown");
  }
});
test("Health asks for the track credits before taking a collaboration's genre", async () => {
  const has = {
    hasLyrics: true,
    genre: null,
    trackNumber: 1,
    year: 2000,
    explicit: "clean",
  } as const;
  for (const guest of ["Halsey", "Someone Else"]) {
    const track = {
      ...deezerTrack(8, "Closer", 80),
      artist: { name: "The Chainsmokers" },
      duration: 249,
    };
    const io = answering({
      "api.deezer.com/search/track": { data: [track] },
      "api.deezer.com/track/8": { ...track, contributors: [track.artist, { name: guest }] },
      "api.deezer.com/album/80": { id: 80, genres: { data: [{ name: "Dance" }] } },
    });
    const found = await createLookups(io.fetch).findDeezerTags(
      { artist: "The Chainsmokers & Halsey", title: "Closer", durationMs: 249000, album: "Closer" },
      has,
      new AbortController().signal,
      "fallback",
    );
    assert.equal(found?.genre ?? null, guest === "Halsey" ? "Dance" : null);
    assert.equal(io.asked.length, guest === "Halsey" ? 3 : 2);
  }
});

test("a second release can supply only genre and its failure preserves the first match", async () => {
  for (const online of [true, false]) {
    const io = answering({
      "api.deezer.com/search/track": {
        data: [
          deezerTrack(1, song.title, 80),
          { ...deezerTrack(2, song.title, 81), album: { id: 81, title: "Compilation" } },
        ],
      },
      "api.deezer.com/album/80": { id: 80, release_date: "1974-01-01" },
      ...(online
        ? {
            "api.deezer.com/album/81": {
              id: 81,
              release_date: "2024-01-01",
              genres: { data: [{ name: "MPB" }] },
            },
          }
        : {}),
    });
    const found = await createLookups(io.fetch).findDeezerTags(
      song,
      { hasLyrics: true, genre: null, year: null, trackNumber: 1, explicit: "clean" },
      new AbortController().signal,
      "fallback",
    );
    assert.equal(found?.genre, online ? "MPB" : null);
    assert.equal(found?.year, 1974);
  }
});

test("Health skips geographic labels before writing a genre", async () => {
  const io = answering({
    "api.deezer.com/search/track": { data: [deezerTrack(1, song.title, 80)] },
    "api.deezer.com/album/80": {
      id: 80,
      genres: { data: [{ name: "M\u00fasica asi\u00e1tica" }, { name: "K-Pop" }, { name: "Pop" }] },
    },
  });
  const found = await createLookups(io.fetch).findDeezerTags(
    song,
    { hasLyrics: true, genre: null, year: 2000, trackNumber: 1, explicit: "clean" },
    new AbortController().signal,
    "health",
  );
  assert.equal(found?.genre, "K-Pop");
});
