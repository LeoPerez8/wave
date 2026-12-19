/**
 * Times Core's passes over many songs that split credits and fold names
 * (#1578): the Library finder over 20,000 keys, an artist-mix build on a
 * Library shaped like the fast-again fixture (`packages/client/src/db/fastAgainFixture.ts`
 * at 12,000 songs: 480 artists, 1,200 albums, credits "Artist N") with 3,000
 * songs streamed, and the artist graph build over a 5,000-song catalog.
 *
 * Run from packages/core with plain Node (no dependencies):
 *
 *   node bench/creditPasses.ts
 *
 * These are desktop numbers (Node's V8, not Hermes on the phone): use them
 * to compare before and after on the same machine, not as phone timings.
 */
import {
  createArtistGraphBuild,
  discoverMixFamiliarPool,
  finishSteps,
  libraryFinderSteps,
  mixKnownSongs,
  type ArtistGraphCatalogEntry,
  type ArtistGraphPlay,
  type DiscoverLibrarySong,
  type LibrarySongKey,
  type YtAlbumSong,
} from "../src/index.ts";

const RUNS = Number(process.env.RUNS ?? 9);

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

const time = (label: string, run: () => unknown): void => {
  run(); // warm the JIT
  const runs: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    run();
    runs.push(performance.now() - start);
  }
  console.log(`${label.padEnd(44)} median ${median(runs).toFixed(1).padStart(8)} ms`);
};

/** A credit as tags write them: most a lone artist, some collaborations. */
const credit = (x: number, artists: number): string => {
  const a = `Artist ${x % artists}`;
  const b = `Artist ${(x * 7 + 3) % artists}`;
  switch (x % 10) {
    case 7:
      return `${a} feat. ${b}`;
    case 8:
      return `${a} & ${b}`;
    case 9:
      return `${a}, ${b}`;
    default:
      return a;
  }
};

const title = (x: number): string => `${String.fromCharCode(65 + ((x * 31) % 26))}ong ${x}`;

// The Library finder over 20,000 keys, and 5,000 YT Music songs looked up in it.
const keys: LibrarySongKey[] = Array.from({ length: 20_000 }, (_, x) => ({
  title: title(x),
  artist: credit(x, 800),
  durationMs: 180_000 + (x % 90) * 1000,
}));
const lookups = Array.from({ length: 5_000 }, (_, x) => ({
  title: title(x * 4),
  artists: [credit(x * 4, 800)],
  durationMs: 180_000 + ((x * 4) % 90) * 1000,
}));
time("Library finder: build over 20,000 keys", () => finishSteps(libraryFinderSteps(keys)));
time("Library finder: build + 5,000 lookups", () => {
  const find = finishSteps(libraryFinderSteps(keys));
  for (const song of lookups) find(song);
});

// An artist-mix build on the fast-again fixture's Library (12,000 songs).
const SIZE = 12_000;
const ARTISTS = SIZE / 25;
const ALBUMS = SIZE / 10;
const songs: DiscoverLibrarySong[] = Array.from({ length: SIZE }, (_, x) => {
  const album = x % ALBUMS;
  return {
    id: x + 1,
    title: title(x),
    artist: `Artist ${album % ARTISTS}`,
    artistIds: [(album % ARTISTS) + 1],
    durationMs: 200_000,
    addedAt: 1_000_000 + x * 1000,
    genre: x % 3 === 0 ? "Library genre" : null,
  };
});
const yt = (x: number): YtAlbumSong => ({
  videoId: `v${x}`,
  title: `Streamed ${x}`,
  artists: [credit(x, ARTISTS)],
  album: null,
  albumId: null,
  durationMs: 210_000,
  artworkUrl: null,
  explicit: false,
});
const streamedPlays = Array.from({ length: 3_000 }, (_, x) => ({
  recordingKey: null,
  song: yt(x),
  plays: 1 + (x % 7),
  firstPlayedAt: x,
}));
const library = {
  artists: Array.from({ length: ARTISTS }, (_, x) => ({ id: x + 1, name: `Artist ${x}` })),
  songs,
  plays: songs.map((song) => ({ id: song.id, countedPlays: song.id % 13 })),
};
const radio = Array.from({ length: 50 }, (_, x) => ({
  ...yt(10_000 + x),
  title: title(x * 3),
  artists: [`Artist ${x % ARTISTS}`],
  video: false,
}));
time("Artist mix: known songs + familiar pool", () => {
  const known = mixKnownSongs({
    library: songs,
    playedRecordingKeys: [],
    streamedPlays,
    playlisted: [],
  });
  discoverMixFamiliarPool(
    { kind: "artist", id: "artist:artist 1", name: "Artist 1", from: "plays" },
    { radio, known, library, taken: { tracks: new Set(), videos: new Set() }, length: 50 },
  );
});

// The artist graph over a 5,000-song catalog and 20,000 plays.
const catalog: ArtistGraphCatalogEntry[] = Array.from({ length: 5_000 }, (_, x) => ({
  song: { artists: [`Artist ${x % ARTISTS}`, `Artist ${(x * 7) % ARTISTS}`] },
  radios: [0, 1, 2].map((r) => {
    const seedName = `Artist ${(x + r * 11) % ARTISTS}`;
    return { seed: seedName.toLowerCase(), seedName, lastSeenAt: x };
  }),
}));
const plays: ArtistGraphPlay[] = Array.from({ length: 20_000 }, (_, x) => ({
  artists: [`Artist ${(x * 13) % ARTISTS}`],
  startedAt: x * 240_000,
  listenedMs: 200_000,
  endReason: "completed",
}));
time("Artist graph: catalog + plays + finish", () => {
  const build = createArtistGraphBuild();
  finishSteps(build.catalog(catalog));
  finishSteps(build.plays(plays));
  finishSteps(build.finish());
});
