import {
  DEFAULT_DISCOVER_MIX_LEVEL,
  DEFAULT_MIX_SLIDERS,
  MAGIC_QUEUE_SAMPLE,
  magicQueueDrawsEvenly,
  magicQueuePages,
  magicQueuePagesStand,
  magicQueueSampleAsks,
  magicQueueSeedId,
  magicQueueShortlist,
  NO_DISLIKES,
  type DiscoverMixLevel,
  type DislikedSongs,
  type LibraryReads,
  type MagicQueuePagesPlan,
  type MagicQueuePagesPool,
  type MagicQueueSeed,
  type MagicQueueSeedId,
  type MixSliderStep,
  type RandomSource,
  type TasteProfile,
  type YtAlbumSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import type { LibraryStore } from "../library/LibraryStore.ts";
import type { PlayableSongRow } from "@wave/client";

/** Discover's levels as a draw takes them (New music, Popularity). */
export interface MagicQueuePagesLevels {
  readonly level: DiscoverMixLevel;
  readonly popularity: MixSliderStep;
}

/** What a draw reads beside the store, each with a default for none. */
export interface MagicQueuePagesSources<E, R> {
  /**
   * The playlists' YT Music entries' video ids, none the Library has as a
   * file. Read only when Popularity weighs the songs: an even draw asks the
   * store for a sample of them.
   */
  readonly entryVideoIds: Effect.Effect<readonly string[], E, R>;
  /** The disliked songs: never drawn. */
  readonly disliked?: Effect.Effect<DislikedSongs, never, R>;
  /**
   * How much of a hit each song of the pool is, 0 to 1 (Core's
   * `MagicQueuePagesPool`). Read only when Popularity weighs the songs.
   */
  readonly popularity?: Effect.Effect<(id: MagicQueueSeedId) => number, never, R>;
  /** The taste profile as it is, null while it isn't ready: a draw never waits for it. */
  readonly taste?: Effect.Effect<TasteProfile | null, never, R>;
  /** Discover's levels now, read at each draw. */
  readonly levels?: () => MagicQueuePagesLevels;
  /** Now, for the plays read. */
  readonly now?: () => number;
}

const DEFAULT_LEVELS: MagicQueuePagesLevels = {
  level: DEFAULT_DISCOVER_MIX_LEVEL,
  popularity: DEFAULT_MIX_SLIDERS.popularity,
};

let nextRead = 0;

/** The Library songs' and the videos' ids among [ids]. */
const byKind = (ids: readonly MagicQueueSeedId[]) => ({
  files: ids.filter((id) => typeof id === "number"),
  videos: ids.filter((id) => typeof id === "string"),
});

/**
 * Home's Magic Queue pages (Core's `magicQueueShortlist`, `magicQueuePages`)
 * as a read of the phone's database: the pool's ids (the Library's files, the
 * playlists' YT Music entries), which of them were ever played, the artists of
 * the songs shortlisted, then the metadata of the songs drawn. Discover's
 * levels and the taste profile are read at the draw. At the middle Popularity,
 * which weighs every song the same (Core's `magicQueueDrawsEvenly`), the
 * playlists' videos come as a sample SQLite draws, with the played and shown
 * ones asked by id, and no popularity is read; otherwise every video and their
 * popularity (#1585). A video whose stored song can't be read isn't drawn.
 * After its first answer the read keeps its pages: a later run (the Library
 * changed) keeps the songs still in the pool in their places, and draws nothing
 * while every one is there.
 */
export const magicQueuePagesRead = (random: RandomSource, first: MagicQueuePagesPlan) => {
  let next = first;
  return {
    key: `magicQueuePages:${++nextRead}`,
    reads: { tracks: true, favorites: true, playlists: true } satisfies LibraryReads,
    read: <E, R>(store: LibraryStore["Service"], sources: MagicQueuePagesSources<E, R>) =>
      Effect.gen(function* () {
        const plan = next;
        const levels = sources.levels?.() ?? DEFAULT_LEVELS;
        const evenly = magicQueueDrawsEvenly(levels.popularity);
        const trackIds = yield* store.playableSongIds;
        const disliked = yield* sources.disliked ?? Effect.succeed(NO_DISLIKES);
        const totals = yield* store.songPlayTotals({
          from: null,
          to: sources.now?.() ?? Date.now(),
        });
        const played = new Set<MagicQueueSeedId>();
        for (const { song, countedPlays } of totals)
          if (countedPlays > 0) played.add(song.kind === "library" ? song.id : song.videoId);
        const { among, leftOut } = magicQueueSampleAsks({ played, disliked, plan });
        const listed = among.length === 0 ? Effect.succeed([]) : store.playlistSeedsAmong(among);
        const videoIds = yield* evenly ? listed : sources.entryVideoIds;
        const pool: MagicQueuePagesPool = { trackIds, videoIds, disliked, played };
        const entriesOf = (videos: readonly string[]) =>
          videos.length === 0 ? Effect.succeed([]) : store.playlistEntrySongs(videos);
        let picked: readonly (readonly MagicQueueSeedId[])[];
        let entries: readonly YtAlbumSong[];
        if (magicQueuePagesStand(pool, plan)) {
          picked = plan.pages;
          entries = yield* entriesOf(byKind(picked.flat()).videos);
        } else {
          const weighed = evenly
            ? { ...pool, videoSample: yield* store.playlistSeedDraw(MAGIC_QUEUE_SAMPLE, leftOut) }
            : { ...pool, popularityOf: yield* sources.popularity ?? Effect.succeed(() => 0) };
          const shortlist = magicQueueShortlist(weighed, { ...levels, random }, plan);
          const { files, videos } = byKind(shortlist.ids);
          entries = yield* entriesOf(videos);
          const artistsOf = new Map<MagicQueueSeedId, readonly string[]>([
            ...(yield* store.songArtists(files)),
            ...entries.map(({ videoId, artists }) => [videoId, artists] as const),
          ]);
          const taste = yield* sources.taste ?? Effect.succeed(null);
          picked = magicQueuePages(shortlist, artistsOf, taste);
        }
        const seeds = new Map<MagicQueueSeedId, MagicQueueSeed<PlayableSongRow>>();
        for (const song of yield* store.songsByIds(byKind(picked.flat()).files))
          seeds.set(song.id, { source: "library", song });
        for (const song of entries) seeds.set(song.videoId, { source: "stream", song });
        const pages = picked.map((page) => page.flatMap((id) => seeds.get(id) ?? []));
        next = { kind: "keep", pages: pages.map((page) => page.map(magicQueueSeedId)) };
        return pages;
      }),
  };
};
