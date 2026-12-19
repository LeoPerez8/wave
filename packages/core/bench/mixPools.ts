/**
 * Times a mix build's familiar shares with 20,000 known streamed songs (#1586):
 * ten artist mixes through `rankedDiscoverMixes`, and five genre mixes through
 * `faithfulGenreMixesSteps`, on a Library shaped like the fast-again fixture
 * (`packages/client/src/db/fastAgainFixture.ts` at 12,000 songs: 480 artists,
 * 1,200 albums, credits "Artist N"). "kept index" passes the index a mix-inputs
 * read keeps (`mixPoolIndexSteps`), as a rerank gets it; it is skipped where
 * Core has none, so the same file times the code before the index.
 *
 * Run from packages/core with plain Node (no dependencies):
 *
 *   node bench/mixPools.ts
 *
 * Desktop numbers (Node's V8, not Hermes): compare before and after on one machine.
 */
import * as core from "../src/index.ts";
import type {
  CatalogSong,
  DiscoverLibrarySong,
  DiscoverMixSeed,
  YtAlbumSong,
} from "../src/index.ts";

const RUNS = Number(process.env.RUNS ?? 9);
const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const time = (label: string, run: () => unknown): void => {
  run();
  const runs: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    run();
    runs.push(performance.now() - start);
  }
  const least = Math.min(...runs)
    .toFixed(1)
    .padStart(8);
  console.log(
    `${label.padEnd(44)} median ${median(runs).toFixed(1).padStart(8)} ms, min ${least} ms`,
  );
};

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

const SIZE = 12_000;
const ARTISTS = SIZE / 25;
const ALBUMS = SIZE / 10;
const GENRES = ["Rock", "Jazz", "Pop", "Metal", "Blues"];
const songs: DiscoverLibrarySong[] = Array.from({ length: SIZE }, (_, x) => {
  const album = x % ALBUMS;
  return {
    id: x + 1,
    title: title(x),
    artist: `Artist ${album % ARTISTS}`,
    artistIds: [(album % ARTISTS) + 1],
    durationMs: 200_000,
    addedAt: 1_000_000 + x * 1000,
    genre: x % 3 === 0 ? GENRES[x % GENRES.length]! : null,
  };
});
const yt = (x: number, prefix = "v"): YtAlbumSong => ({
  videoId: `${prefix}${x}`,
  title: `Streamed ${prefix}${x}`,
  artists: [credit(x, ARTISTS * 2)],
  album: null,
  albumId: null,
  durationMs: 210_000,
  artworkUrl: null,
  explicit: false,
});
const streamedPlays = Array.from({ length: 20_000 }, (_, x) => ({
  recordingKey: null,
  song: yt(x),
  plays: 1 + (x % 7),
  firstPlayedAt: x,
}));
const plays = songs.map((song) => ({ id: song.id, countedPlays: song.id % 13 }));
const library = {
  artists: Array.from({ length: ARTISTS }, (_, x) => ({ id: x + 1, name: `Artist ${x}` })),
  songs,
  plays,
};
const known = core.mixKnownSongs({
  library: songs,
  playedRecordingKeys: [],
  streamedPlays,
  playlisted: [],
});
console.log(`known non-D songs: ${known.nonD.length}`);

const seedOf = (n: number): DiscoverMixSeed => ({
  kind: "artist",
  id: `artist:artist ${n}`,
  name: `Artist ${n}`,
  from: "plays",
});
// Ten seeds, half of them artists the Library doesn't have (few known songs).
const reads = [1, 2, 3, 4, 5, 500, 610, 720, 830, 940].map((n) => ({
  seed: seedOf(n),
  pages: [
    {
      id: `artist:Artist ${n}`,
      artists: [`Artist ${n}`],
      songs: Array.from({ length: 50 }, (_, x) => ({
        ...yt(n * 100 + x, "radio"),
        video: false,
      })),
    },
  ],
}));
const sliders = core.DEFAULT_MIX_SLIDERS;
const indexOf = (core as Record<string, unknown>)["mixPoolIndexSteps"] as
  ((...args: unknown[]) => Generator<void, unknown>) | undefined;
const kept = indexOf === undefined ? undefined : core.finishSteps(indexOf(library, known.nonD));

time("Artist mixes: 10 seeds, build", () =>
  core.rankedDiscoverMixes(reads, { known, library }, sliders),
);
if (kept !== undefined)
  time("Artist mixes: 10 seeds, kept index (rerank)", () =>
    core.rankedDiscoverMixes(
      reads,
      { known, library: { ...library, pool: { index: kept } } as never },
      sliders,
    ),
  );

const catalog: CatalogSong[] = Array.from({ length: 3_000 }, (_, x) => ({
  song: yt(x, "c"),
  firstSeenAt: 1,
  lastSeenAt: 1,
  radios: [],
}));
const genreOf = (videoId: string): string | null => {
  const x = Number(videoId.replace(/^\D+/, ""));
  return x % 4 === 0 ? null : GENRES[x % GENRES.length]!;
};
const genreSeeds: DiscoverMixSeed[] = GENRES.map((name) => ({
  kind: "genre",
  id: `genre:${name.toLowerCase()}`,
  name,
  genre: name,
  from: "library",
}));
const genreBuild = (lib: object) =>
  core.finishSteps(
    core.faithfulGenreMixesSteps(
      genreSeeds,
      { catalog, genreOf, known, library: lib as never, taste: null } as never,
      sliders,
    ) as Generator<void, unknown>,
  );
time("Genre mixes: 5 seeds, build", () => genreBuild(library));
if (kept !== undefined)
  time("Genre mixes: 5 seeds, kept index (rerank)", () =>
    genreBuild({ ...library, pool: { index: kept } }),
  );
