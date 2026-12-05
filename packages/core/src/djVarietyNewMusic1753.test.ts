import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_DJ_SETTINGS,
  DISCOVER_MIX_LEVELS,
  DJ_VARIETIES,
  artistGraph,
  catalogueOf,
  completeMagicRadioBatch,
  djAdjustGroups,
  djAdjustSliders,
  djAlbumTile,
  djArtistTile,
  djVarietyCandidates,
  djNewMusicShare,
  djSettingsSummary,
  magicArtistKey,
  parseDjSettings,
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

test("New music exposes 0% and keeps saved percentages", () => {
  assert.deepEqual(
    DISCOVER_MIX_LEVELS.map(({ level, share }) => [level, share]),
    [
      [0, "0% new"],
      [1, "20% new"],
      [2, "40% new"],
      [3, "60% new"],
      [4, "80% new"],
      [5, "100% new"],
    ],
  );
  assert.equal(djNewMusicShare({ ...DEFAULT_DJ_SETTINGS, newMusic: 0 }), 0);
  assert.equal(parseDjSettings({ newMusic: 4 }).newMusic, 4);
  assert.equal(parseDjSettings({ newMusic: 5 }).newMusic, 5);
});

test("saved DJ variety levels migrate to the five-step scale", () => {
  assert.deepEqual(DJ_VARIETIES, ["low", "close", "medium", "wide", "high"]);
  assert.deepEqual(
    ["low", "medium", "high"].map((variety) => parseDjSettings({ variety }).variety),
    ["low", "medium", "high"],
  );
});

test("DJ controls and recommendations card share the new localized names", () => {
  const en = catalogueOf("en");
  const pt = catalogueOf("pt-BR");
  assert.equal(en.discover.levels[0], "All familiar");
  assert.equal(pt.discover.levels[0], "Só conhecidas");
  assert.deepEqual(
    djAdjustGroups(DEFAULT_DJ_SETTINGS, en).map((group) => group.options.map((o) => o.label)),
    [["Same artists", "Close", "Balanced", "Wide", "Wander"]],
  );
  assert.deepEqual(
    djAdjustSliders(DEFAULT_DJ_SETTINGS, pt).map((slider) => slider.key),
    ["newMusic", "popularity"],
  );
  assert.equal(djSettingsSummary(DEFAULT_DJ_SETTINGS), "Default");
  assert.equal(djSettingsSummary(DEFAULT_DJ_SETTINGS, pt), "Padrão");
  const changed: DjSettings = { ...DEFAULT_DJ_SETTINGS, variety: "low", newMusic: 0 };
  assert.equal(djAdjustSliders(changed, pt)[0]!.label(0), "Só conhecidas · 0% novas");
});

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

test("Artist variety step 1 reads a large selected catalogue across three batches first", () => {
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
    firstThree.push(...result.songs.map((song) => song.song!.artists[0]!));
    current = result.session;
  }
  assert.equal(firstThree.length, 30);
  assert.ok(firstThree.every((artist) => artist === "Picked"));
});
