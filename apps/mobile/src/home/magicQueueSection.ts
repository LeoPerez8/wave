import { currentLocalisation } from "@/localisation/localisation";
/**
 * Home opens on the Magic Queue row's three pages the last start drew for it,
 * from the Library's playable songs and the playlists' YT Music entries
 * together, by Discover's New music and Popularity and the owner's taste (Core's
 * `magicQueuePages`); with neither, nine streamed songs of the Artist mixes (Core's `magicQueueRow`).
 */
import { namedWork } from "@/lib/stepped";
import { equalToDepth } from "@/lib/storeSelector";
import { asBackgroundReads } from "@/library/backgroundReads";
import {
  homeSnapshotList,
  homeSnapshotRecord,
  magicQueueMixPicks,
  magicQueueRow,
  magicQueueSeedId,
  magicQueueShown,
  withoutDisliked,
  type DiscoverMixesSection,
  type MagicQueueMixPicks,
  type MagicQueuePagesPlan,
  type MagicQueueSeed,
  type MagicQueueShown as CoreMagicQueueShown,
  type MagicStartedFrom,
  type TasteProfile,
  type YtAlbumSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useCallback, useEffect, useMemo, useState } from "react";

import { freeTurnEffect, settledTurnEffect } from "@/lib/backgroundWork";
import { discoverLevel, discoverSliders } from "@/lib/discoverSettings";
import { persistedSetting } from "@/lib/persistedSetting";
import { recommendationTurnEffect } from "@/lib/recommendationWork";
import { currentDislikedSongs, useDislikedSongs } from "@/library/dislikes";
import { onLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { type PlayableSongRow } from "@wave/client";
import { libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import { showToast } from "@/overlay/toast";
import { startMagicQueue } from "@/playback/MagicQueue";
import { runMagicQueueStart, startMagicQueueFromStream } from "@/playback/magicQueueStart";
import { latestTasteProfile, tasteProfile } from "@/playback/TasteProfile";
import { appRuntime } from "@/library/runtime";

import { magicQueuePagesRead, type MagicQueuePagesLevels } from "./magicQueuePagesRead";
import { magicQueuePopularity } from "./magicQueuePopularity";
import { createPlaylistSeedIdsRead, readPlaylistSeedIds } from "./playlistSeedIds";
import { homeRecommendationSnapshot } from "./recommendationSnapshot";
import { homeTurnOf } from "./homeWork";
import { startFromLibraryMatch } from "./streamedMagicQueueStart";

/** What the row draws (Core's `magicQueueShown`), its mixes' songs picked. */
export type MagicQueueShown = CoreMagicQueueShown<PlayableSongRow>;

export interface MagicQueueSection {
  readonly shown: MagicQueueShown;
  readonly undoPage?: number | undefined;
  /**
   * Draws the page at [index] again, or all of them (the mixes' songs, with an
   * empty pool), with a "New songs" toast and Undo, or without them when
   * [toast] is false (Home pulled down).
   */
  readonly refresh: (index: number | "all", toast?: boolean) => void;
}

/** The row's playlist entries, in one read on a free turn, for a draw Popularity weighs. */
const seedIds = createPlaylistSeedIdsRead(
  Effect.andThen(
    homeTurnOf(freeTurnEffect),
    Effect.flatMap(LibraryStore, (store) => readPlaylistSeedIds(store)),
  ).pipe(namedWork("Home Magic Queue seeds"), asBackgroundReads),
);
onLibraryChange(seedIds.change);

const videoIdsOf = (songs: readonly YtAlbumSong[]): string[] => songs.map((song) => song.videoId);

/** A seed of the row: a Library song, or a playlist's YT Music entry. */
type Seed = MagicQueueSeed<PlayableSongRow>;

// Page → seed → song → artists. A refresh reads every page back as fresh
// objects. Keep each untouched grid without masking metadata or cover edits.
const samePage = equalToDepth(4);

type Pages = readonly (readonly Seed[])[] | null;

const visiblePages = (
  drawn: Pages,
  disliked: ReturnType<typeof useDislikedSongs>,
  previous: Pages,
): Pages => {
  if (drawn === null || (previous === null && disliked.size === 0)) return drawn;
  const pages = drawn.map((page, index) => {
    const before = previous?.[index];
    const next =
      disliked.size === 0
        ? page
        : withoutDisliked(page, disliked, (seed) =>
            seed.source === "library" ? { id: seed.song.id } : { videoId: seed.song.videoId },
          );
    return before !== undefined && samePage(before, next) ? before : next;
  });
  return previous?.length === pages.length && pages.every((page, i) => page === previous[i])
    ? previous
    : pages;
};

/** How much of a hit each song of the pool is, kept per snapshot Library and catalog. */
const popularity = magicQueuePopularity({
  library: homeRecommendationSnapshot.library,
  catalog: homeRecommendationSnapshot.catalog,
  between: homeTurnOf(recommendationTurnEffect),
});

const levelsNow = (): MagicQueuePagesLevels => ({
  level: discoverLevel.get(),
  popularity: discoverSliders.get().popularity,
});

/**
 * The last profile Home had ready, for a draw while a scan, a download or an
 * unstar has cleared it.
 */
let lastTaste: TasteProfile | null = null;

/** What each draw reads beside the store, Discover's levels as they are at that draw. */
const sources = {
  entryVideoIds: seedIds.get.pipe(Effect.orDie),
  disliked: Effect.promise(currentDislikedSongs),
  popularity,
  taste: Effect.sync(() => latestTasteProfile() ?? lastTaste),
  levels: levelsNow,
};

/** Pages drawn for the next start of the app, and the levels they were drawn by. */
interface NextPages extends MagicQueuePagesLevels {
  readonly pages: readonly (readonly Seed[])[];
}

// not UI text: field kinds the stored pages' check expects
const isSeeds = homeSnapshotList<readonly Seed[]>({ source: "string", song: "object" });
const isNextPages = (value: unknown): value is NextPages =>
  homeSnapshotRecord<NextPages>({ level: "number", popularity: "number", pages: "object" })(
    value,
  ) &&
  Array.isArray(value.pages) &&
  value.pages.every(isSeeds);

/**
 * The next start's pages, as tiles, so its first frame can draw them. Pages
 * that can't be read back are none.
 */
const nextPages = persistedSetting<NextPages | null>({
  key: "home.magicQueueNext",
  read: (stored) => {
    try {
      const value: unknown = JSON.parse(stored ?? "null");
      return isNextPages(value) ? value : null;
    } catch {
      return null;
    }
  },
  write: (next) => JSON.stringify(next),
  asyncWrite: true,
});

/** Takes the songs just [disliked] off the stored pages, for a start before `prepareNext`'s. */
const dropFromNext = (disliked: ReturnType<typeof useDislikedSongs>): void => {
  const next = nextPages.get();
  if (next === null) return;
  const pages = visiblePages(next.pages, disliked, next.pages);
  if (pages !== null && pages !== next.pages) nextPages.set({ ...next, pages });
};

const planKeeping = (pages: Pages): MagicQueuePagesPlan =>
  pages === null
    ? { kind: "fresh" }
    : { kind: "keep", pages: pages.map((page) => page.map(magicQueueSeedId)) };

let asks = 0;

/**
 * Once Home has settled: derives the taste profile when there's none, then
 * draws new pages by it for the next start. A later ask takes over from one
 * still under way.
 */
const prepareNext = (): void => {
  const ask = ++asks;
  const settled = homeTurnOf(settledTurnEffect);
  void appRuntime.runFork(
    Effect.gen(function* () {
      yield* settled;
      lastTaste = (yield* tasteProfile) ?? lastTaste;
      yield* settled;
      if (ask !== asks) return;
      const levels = levelsNow();
      const read = magicQueuePagesRead(Math.random, { kind: "fresh" });
      const pages = yield* read.read(yield* LibraryStore, { ...sources, levels: () => levels });
      if (ask === asks) nextPages.set({ ...levels, pages });
    }).pipe(namedWork("Home Magic Queue next pages"), asBackgroundReads, Effect.ignore),
  );
};

/**
 * The pages the row last showed this session: Home mounting again finds
 * them. Null with nothing to show yet.
 */
let keptPages: Pages = null;

/**
 * What Home opens on: this session's pages, else the stored ones, unless New
 * music or Popularity has moved since they were drawn. They stay stored until
 * the next are saved: a start that ends before Home settles shows them again
 * the next time.
 */
const openingPages = (): Pages => {
  if (keptPages === null) {
    const next = nextPages.get();
    const { level, popularity } = levelsNow();
    if (next?.level === level && next.popularity === popularity) keptPages = next.pages;
  }
  return keptPages;
};

/**
 * The row's pages (Core's `magicQueuePages`) through Home's local-query path:
 * the taste profile only as it stands. Only the owner's refresh draws again:
 * re-renders, Now Playing covering the screen, and leaving Home for another
 * screen and coming back keep the pages (#1251). Home's first frame draws the
 * pages it opens on (`openingPages`), which the first read keeps in their
 * places; with none, null until that read draws them. Home then has the next
 * start's ready.
 */
const usePoolPages = (enabled: boolean) => {
  const [read, setRead] = useState(() =>
    magicQueuePagesRead(Math.random, planKeeping(openingPages())),
  );
  const query = useMemo(
    () =>
      libraryQuery(
        read.key,
        read.reads,
        Effect.flatMap(LibraryStore, (store) => read.read(store, sources)).pipe(
          namedWork("Magic Queue pages"),
          asBackgroundReads,
        ),
      ),
    [read],
  );
  const answer = useLibraryQuery<readonly (readonly Seed[])[] | null>(enabled ? query : null, null);
  useEffect(() => {
    if (answer !== null) keptPages = answer;
  }, [answer]);
  const drawnOnce = answer !== null;
  // A seed disliked while the row shows leaves it at once; the next draw fills its place.
  const disliked = useDislikedSongs(enabled);
  useEffect(() => {
    dropFromNext(disliked);
    if (drawnOnce) prepareNext();
  }, [drawnOnce, disliked]);
  useEffect(() => {
    if (!drawnOnce) return;
    const stopLevel = discoverLevel.subscribe(prepareNext);
    const stopSliders = discoverSliders.subscribe(prepareNext);
    return () => {
      stopLevel();
      stopSliders();
    };
  }, [drawnOnce]);
  const [shown, setShown] = useState(() => {
    const drawn = answer ?? openingPages();
    return { drawn, disliked, pages: visiblePages(drawn, disliked, null) };
  });
  const drawn = answer ?? shown.drawn;
  let pages = shown.pages;
  if (drawn !== shown.drawn || disliked !== shown.disliked) {
    pages = visiblePages(drawn, disliked, shown.pages);
    setShown({ drawn, disliked, pages });
  }
  return { pages, setRead };
};

/**
 * The row's songs and their refresh: three pages of nine of the Library's
 * songs with a file and the playlists' YT Music entries when there are any,
 * else nine of [artistMixes]' streamed songs (what the Artist mixes row
 * shows), drawn once when Home first opens and kept in their places while
 * the mixes rebuild or re-rank. Hidden while [ytMusic] is off.
 */
export const useMagicQueueSection = (
  ytMusic: boolean,
  artistMixes: DiscoverMixesSection,
): MagicQueueSection => {
  const { pages, setRead } = usePoolPages(ytMusic);
  const [undoPage, setUndoPage] = useState<number>();
  // Null until the mixes are first drawn from.
  const [mixPicks, setMixPicks] = useState<MagicQueueMixPicks | null>(null);
  // Memoized, as the section it returns: Discover renders often, and its rows take it (#1423).
  const fallback = pages?.some((page) => page.length > 0) ? undefined : artistMixes;
  const row = useMemo(
    () =>
      magicQueueRow({ ytMusic, pages, artistMixes: fallback ?? { kind: "hidden", failed: false } }),
    [ytMusic, pages, fallback],
  );
  const { shown, picks } = useMemo(
    () => magicQueueShown(row, mixPicks, Math.random),
    [row, mixPicks],
  );
  // Kept for the next render: the same mixes keep these songs.
  if (picks !== mixPicks) setMixPicks(picks);
  const refresh = useCallback(
    (index: number | "all", toast = true) => {
      const { strings } = currentLocalisation();
      setUndoPage(undefined);
      if (row.kind === "mixes") {
        const { mixes } = row;
        const previous = videoIdsOf(picks?.songs ?? []);
        const next: MagicQueueMixPicks = { mixes, songs: magicQueueMixPicks(mixes, Math.random) };
        setMixPicks(next);
        if (!toast) return;
        void showToast(strings.discover.newSongs, {
          label: strings.discover.undo,
          run: () => {
            setUndoPage(0);
            setMixPicks((current) =>
              current === next
                ? { mixes, songs: magicQueueMixPicks(mixes, Math.random, previous) }
                : current,
            );
          },
        });
        return;
      }
      const previous = (pages ?? []).map((page) => page.map(magicQueueSeedId));
      const plan: MagicQueuePagesPlan = { kind: "redraw", pages: previous, index };
      const next = magicQueuePagesRead(Math.random, plan);
      setRead(next);
      prepareNext();
      if (!toast) return;
      void showToast(strings.discover.newSongs, {
        label: strings.discover.undo,
        run: () => {
          setUndoPage(index === "all" ? undefined : index);
          setRead((current) =>
            current === next
              ? magicQueuePagesRead(Math.random, { kind: "keep", pages: previous })
              : current,
          );
        },
      });
    },
    [row, picks, pages, setRead],
  );
  return useMemo(() => ({ shown, refresh, undoPage }), [shown, refresh, undoPage]);
};

/** The Home sections whose songs start a Magic Queue at a tap. */
type HomeStart = Extract<MagicStartedFrom, "home" | "in-your-orbit">;

/** Starts the same seeded Magic Queue as the song's long-press menu, including queue Undo. */
export const startMagicQueueFrom = (song: PlayableSongRow, startedFrom: HomeStart): void =>
  runMagicQueueStart(
    startMagicQueue(
      { kind: "track", id: String(song.id), title: song.title },
      [song],
      [],
      undefined,
      { startedFrom },
    ),
  );

/** Starts a Magic Queue from a streamed [song] (a mix's or a playlist's), as its long-press menu's Magic Queue does. */
export const startStreamedMagicQueueFrom = (song: YtAlbumSong, startedFrom: HomeStart): void =>
  void startFromLibraryMatch(
    appRuntime.runPromise(Effect.flatMap(LibraryStore, (store) => store.matchingSong(song))),
    (found) => startMagicQueueFromStream(song, found, startedFrom),
  );
