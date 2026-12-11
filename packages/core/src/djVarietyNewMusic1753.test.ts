import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_DJ_SETTINGS,
  artistGraph,
  completeMagicRadioBatch,
  djAlbumTile,
  djArtistTile,
  djVarietyCandidates,
  magicArtistKey,
  startDjQueue,
  ytTrackId,
  type DjSettings,
  type DjTile,
  type MagicSession,
  type RankedRadioSong,
} from "./index.ts";

const pickedGraph = artistGraph({
  catalog: [],
  pages: [{ name: "Picked", similar: [{ name: "Near", browseId: "UCNear", audience: null }] }],
  plays: [],
});

let songNumber = 0;
const candidate = (artist: string, source: "library" | "stream"): RankedRadioSong => {
  const videoId = `new-music-${songNumber++}`;
  return {
    trackId: ytTrackId(videoId),
    artists: [magicArtistKey(artist)],
    genre: null,
    style: null,
    source,
    song:
      source === "stream"
        ? {
            videoId,
            title: `Song ${videoId}`,
            artists: [artist],
            album: "Album",
            albumId: null,
            durationMs: 200_000,
            artworkUrl: null,
            explicit: false,
          }
        : null,
    radio: { id: `artist:${artist.toLowerCase()}`, position: songNumber },
    score: 1,
  };
};

const djSession = (tile: DjTile, settings: DjSettings) =>
  startDjQueue([tile], { id: `dj-${songNumber}`, settings })!;

const chooseBatch = (session: MagicSession, songs: readonly RankedRadioSong[]) => {
  const pools = djVarietyCandidates(session, pickedGraph, { seed: songs, liked: [] }, 10);
  return completeMagicRadioBatch(session, pools.seed, pools.liked);
};

test("a DJ queue at 0% keeps known songs and uses new songs only to fill", () => {
  const settings: DjSettings = { ...DEFAULT_DJ_SETTINGS, variety: "low", newMusic: 0 };
  const started = djSession(djArtistTile("Picked")!, settings);
  const full = chooseBatch(started, [
    ...Array.from({ length: 12 }, () => candidate("Picked", "library")),
    ...Array.from({ length: 12 }, () => candidate("Picked", "stream")),
    ...Array.from({ length: 12 }, () => candidate("Near", "stream")),
  ]);
  assert.equal(full.songs.length, 10);
  assert.ok(full.songs.every((song) => song.source === "library"));

  const short = chooseBatch(started, [
    ...Array.from({ length: 4 }, () => candidate("Picked", "library")),
    ...Array.from({ length: 12 }, () => candidate("Picked", "stream")),
  ]);
  assert.equal(short.songs.length, 10);
  assert.equal(short.songs.filter((song) => song.source === "library").length, 4);
  assert.equal(short.songs.filter((song) => song.source === "stream").length, 6);
});

test("0% DJ queues can play a never-heard selected artist or selected album artist", () => {
  const settings: DjSettings = { ...DEFAULT_DJ_SETTINGS, variety: "low", newMusic: 0 };
  const artistSession = djSession(djArtistTile("Never Heard")!, settings);
  const artistBatch = chooseBatch(
    artistSession,
    Array.from({ length: 10 }, () => candidate("Never Heard", "stream")),
  );
  assert.equal(artistBatch.songs.length, 10);
  assert.ok(artistBatch.songs.every((song) => song.song?.artists.includes("Never Heard")));

  const albumTile = djAlbumTile({ title: "Unknown album", artist: "Album Artist" })!;
  const albumSession = djSession(albumTile, settings);
  const albumBatch = chooseBatch(
    albumSession,
    Array.from({ length: 10 }, () => candidate("Album Artist", "stream")),
  );
  assert.equal(albumBatch.songs.length, 10);
  assert.ok(albumBatch.songs.every((song) => song.song?.artists.includes("Album Artist")));
});

test("Artist variety step 1 keeps three batches to the selected artist and at most one other", () => {
  const session = djSession(djArtistTile("Picked")!, {
    ...DEFAULT_DJ_SETTINGS,
    variety: "low",
    newMusic: 5,
  });
  const candidates = [
    ...Array.from({ length: 32 }, () => candidate("Picked", "stream")),
    ...Array.from({ length: 20 }, () => candidate("Near", "stream")),
  ];
  let current = session;
  const firstThree: string[] = [];
  for (let batch = 0; batch < 3; batch++) {
    const result = chooseBatch(current, candidates);
    const artists = result.songs.map((song) => song.song!.artists[0]!);
    // The first and third batch hold Same artists' most, two; the second its least, one.
    assert.equal(new Set(artists).size, batch === 1 ? 1 : 2, `batch ${batch}`);
    firstThree.push(...artists);
    current = result.session;
  }
  assert.equal(firstThree.length, 30);
  assert.equal(firstThree.filter((artist) => artist === "Near").length, 2);
});
