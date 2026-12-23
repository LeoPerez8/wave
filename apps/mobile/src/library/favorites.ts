import {
  favoriteStar,
  starWriteSettled,
  starWriteStarted,
  favoriteWithoutFileVideo,
  ytSongStarred,
  type FavoriteStar,
  type NewFavoriteWithoutFile,
} from "@wave/core";
import { Effect } from "effect";
import { useEffect, useSyncExternalStore } from "react";

import type { UnstarredSong } from "@wave/client/db/stars";
import { makeExternalStore, subscribeAll } from "@wave/client/externalStore";
import { useSightedStore } from "@/lib/screenSight";

import { dislikesRemovedByStars } from "./dislikes";
import {
  onSavedStars,
  publishLibraryChange,
  publishStarred,
  publishMarksRestored,
  publishUnstarred,
} from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";

import { appRuntime } from "./runtime";

/**
 * Favorites (starred tracks), held in memory so every star (track rows, the
 * long-press menu, Now Playing) flips at once and stays in sync. Writes go to
 * the store behind the scenes; should they fail, the star goes back to what the
 * store holds (Core's `FavoriteStar`).
 */
interface FavoritesState {
  readonly ids: ReadonlySet<number>;
  readonly loaded: boolean;
  /** Bumped when a star is toggled, and when its write settles. */
  readonly edits: number;
  /** Bumped once a toggle is saved; sync follows it (`onFavoritesSaved`). */
  readonly saved: number;
}

const favorites = makeExternalStore<FavoritesState>({
  ids: new Set(),
  loaded: false,
  edits: 0,
  saved: 0,
});

let loading: Promise<void> | null = null;

/** Reads the stars once; resolves when they're read, or the read failed. */
const loadFavorites = (): Promise<void> => {
  if (favorites.get().loaded) return Promise.resolve();
  if (loading !== null) return loading;
  const edits = favorites.get().edits;
  loading = appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.favoriteTrackIds))
    .then((ids) => {
      loading = null;
      // A star toggled while loading may not be in the result; read again.
      if (favorites.get().edits !== edits) return loadFavorites();
      favorites.update((state) => ({ ...state, ids: new Set(ids), loaded: true }));
    })
    .catch(() => {
      loading = null;
    });
  return loading;
};

/** Stars with writes in flight; a star with none shows what `favorites` holds. */
const writing = new Map<number, FavoriteStar>();
/** Individually known stars do not mark the whole favorites list loaded. */
const knownStars = new Map<number, boolean>();
const knownWithoutFile = new Map<string, boolean>();

/** Records the stars' new states and shows them, in one update however many there are. */
const showStars = (stars: ReadonlyMap<number, FavoriteStar>, saved: boolean): void => {
  for (const [trackId, star] of stars) {
    knownStars.set(trackId, star.shown);
    if (star.pending === 0) writing.delete(trackId);
    else writing.set(trackId, star);
  }
  favorites.update((state) => {
    let ids: Set<number> | undefined;
    for (const [trackId, star] of stars) {
      if (state.ids.has(trackId) === star.shown) continue;
      ids ??= new Set(state.ids);
      if (star.shown) ids.add(trackId);
      else ids.delete(trackId);
    }
    return {
      ...state,
      ids: ids ?? state.ids,
      edits: state.edits + 1,
      saved: saved ? state.saved + 1 : state.saved,
    };
  });
  if (saved) publishLibraryChange({ kind: "favorites", ids: [...stars.keys()] });
};

/**
 * Stars or unstars tracks (a selection's, say) with one write. Accepts queue
 * track ids (strings) as well. A favorite isn't disliked: the store removes a
 * starred song's dislike with the star, and the disliked set follows
 * (`dislikesRemovedByStars`). Resolves to the stars an unstar took off, for Undo
 * (`restoreStars`); none when the write failed.
 */
export const setFavorites = (
  trackIds: readonly (number | string)[],
  on: boolean,
): Promise<readonly UnstarredSong[]> => {
  const ids = [...new Set(trackIds.map(Number))];
  if (ids.length === 0) return Promise.resolve([]);
  const current = favorites.get().ids;
  if (on) publishStarred(ids.filter((id) => !current.has(id)));
  else publishUnstarred(ids.filter((id) => current.has(id)).map(String));
  showStars(
    new Map(
      ids.map((id) => [id, starWriteStarted(writing.get(id) ?? favoriteStar(current.has(id)), on)]),
    ),
    false,
  );
  const settle = (saved: boolean | null) => () => {
    const settled = new Map<number, FavoriteStar>();
    for (const id of ids) {
      const star = writing.get(id);
      if (star !== undefined) settled.set(id, starWriteSettled(star, saved));
    }
    showStars(settled, saved !== null);
  };
  return (
    appRuntime
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      .runPromise(LibraryStore.use((store) => store.setFavorites(ids, on)))
      .then(
        ({ undisliked, unstarred }) => {
          settle(on)();
          dislikesRemovedByStars(undisliked);
          return unstarred;
        },
        () => {
          settle(null)();
          return [];
        },
      )
  );
};

/**
 * Undo of an unstar: the songs [unstarred] show starred again, since when they were, once the
 * store has them. The taste profile takes its stars from the store again.
 */
export const restoreStars = async (unstarred: readonly UnstarredSong[]): Promise<void> => {
  if (unstarred.length === 0) return;
  const { trackIds, videoIds } = await appRuntime.runPromise(
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.restoreStars(unstarred)),
  );
  showWithoutFile(videoIds, true);
  showStars(
    new Map(
      trackIds.map((id) => [id, { ...(writing.get(id) ?? favoriteStar(true)), saved: true }]),
    ),
    true,
  );
  // The favorites without a file too, which have no id to say.
  publishLibraryChange({ kind: "favorites" });
  publishMarksRestored();
};

/**
 * Tracks [trackIds] left the Library (Delete, Remove from Library): the
 * store kept their stars as favorites without a file, or on another Track of
 * the song, since only Remove from Favorites unstars. Their ids leave the
 * stars at once, and both kinds of star are read again. Resolves once the
 * favorites without a file are read, or the read failed.
 */
export const starsLeftLibrary = (trackIds: readonly number[]): Promise<void> => {
  const gone = new Set(trackIds);
  for (const id of trackIds) {
    writing.delete(id);
    knownStars.set(id, false);
  }
  favorites.update((state) => ({
    ...state,
    ids: new Set([...state.ids].filter((id) => !gone.has(id))),
    edits: state.edits + 1,
    saved: state.saved + 1,
  }));
  publishLibraryChange({ kind: "favorites", ids: trackIds });
  reloadFavorites();
  return readFavoritesWithoutFile();
};

/**
 * The ids of every starred track as the store holds them now, unfollowed: for
 * what a row works out as it renders or as a swipe runs, without every row
 * following the stars (`useFavoriteIds` follows them).
 */
export const favoriteIdsNow = (): ReadonlySet<number> => favorites.get().ids;

const useLoadedFavorites = (active: boolean): void => {
  useEffect(() => {
    if (active) void loadFavorites();
  }, [active]);
};

/**
 * The ids of every starred track (for marking rows in a list). A screen out of
 * sight doesn't follow them; it catches up when it comes back (`useSightedStore`).
 */
export const useFavoriteIds = (active = true): ReadonlySet<number> => {
  useLoadedFavorites(active);
  return useSightedStore(favorites.subscribe, favoriteIdsNow);
};

/** `useFavoriteIds` followed whether or not a screen is in sight: for menus and Now Playing. */
export const useLiveFavoriteIds = (active = true): ReadonlySet<number> => {
  useLoadedFavorites(active);
  return useSyncExternalStore(favorites.subscribe, favoriteIdsNow);
};

/**
 * The starred tracks as the store holds them now, read afresh, with the stars
 * whose writes are still in flight showing what was asked.
 */
export const currentFavoriteIds = (): Promise<ReadonlySet<number>> =>
  appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.favoriteTrackIds))
    .then((ids) => {
      const shown = new Set(ids);
      for (const [id, star] of writing) {
        if (star.shown) shown.add(id);
        else shown.delete(id);
      }
      return shown;
    });

/** A video or recording key can resolve to a local file. Refresh rows before notifying lists. */
const refreshTrackStars = async (): Promise<void> => {
  const shown = await currentFavoriteIds();
  favorites.update((state) => ({
    ...state,
    ids: shown,
    loaded: true,
    edits: state.edits + 1,
    saved: state.saved + 1,
  }));
};

const withoutFileStarsSaved = async (): Promise<void> => {
  // A cold gesture must not load the whole Library. An outstanding first read retries on edits.
  if (favorites.get().loaded) await refreshTrackStars().catch(() => {});
  else if (loading !== null) favorites.update((state) => ({ ...state, edits: state.edits + 1 }));
  publishLibraryChange({ kind: "favorites" });
};

/**
 * Reads the stars and the favorites without a file again after they changed
 * outside this phone's own toggles (the Wave account sent some, songs left
 * the Library keeping theirs): stars with a write in flight keep showing
 * what was asked, and lists over favorites re-run.
 */
export const reloadFavorites = (): void => {
  void readFavoritesWithoutFile();
  void refreshTrackStars()
    .then(() => publishLibraryChange({ kind: "favorites" }))
    .catch(() => {});
  // The account may have sent favorites without a file too.
  if (favoritesWithoutFile.get().loaded) void readFavoritesWithoutFile();
};

/**
 * Favorites without a file (docs/spec.md, Language): starred songs this
 * phone's Library has no file of, by video, held in memory so their stars
 * flip at once everywhere (Now Playing, menus, the selection bar). The store
 * keeps them as stars on songs (`song_stars`, synced with the Wave account);
 * the save that brings a song in files it under the same starred song.
 */
interface FavoritesWithoutFileState {
  readonly videos: ReadonlySet<string>;
  readonly loaded: boolean;
  /** Bumped when stars are set, so a read that raced them reads again. */
  readonly edits: number;
}

const favoritesWithoutFile = makeExternalStore<FavoritesWithoutFileState>({
  videos: new Set(),
  loaded: false,
  edits: 0,
});

let readingWithoutFile: Promise<void> | null = null;

/** The videos [kept] favorites without a file stream (an unsearched song has none). */
const videosOf = (kept: readonly Parameters<typeof favoriteWithoutFileVideo>[0][]): Set<string> =>
  new Set(kept.flatMap((favorite) => favoriteWithoutFileVideo(favorite) ?? []));

/**
 * Reads the favorites without a file from the store: at first use, and after a save moved some.
 * Resolves when they're read, or the read failed.
 */
const readFavoritesWithoutFile = (): Promise<void> => {
  if (readingWithoutFile !== null) return readingWithoutFile;
  const edits = favoritesWithoutFile.get().edits;
  readingWithoutFile = appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.listFavoritesWithoutFile))
    .then((kept) => {
      readingWithoutFile = null;
      // A star set while reading may not be in the result; read again.
      if (favoritesWithoutFile.get().edits !== edits) return readFavoritesWithoutFile();
      favoritesWithoutFile.update((state) => ({
        ...state,
        videos: videosOf(kept),
        loaded: true,
      }));
    })
    .catch(() => {
      readingWithoutFile = null;
    });
  return readingWithoutFile;
};

const loadFavoritesWithoutFile = (): Promise<void> =>
  favoritesWithoutFile.get().loaded ? Promise.resolve() : readFavoritesWithoutFile();

/**
 * Reads the stars and favorites without a file, outside any screen (the notification's star, a song's
 * menu about to open); once read, a call changes nothing, and after a failed read it tries
 * again. Resolves when both are read, or a read failed.
 */
export const loadStars = (): Promise<void> =>
  Promise.all([loadFavorites(), loadFavoritesWithoutFile()]).then(() => undefined);

/** Whether the stars and the favorites without a file have been read: a song's menu plans from them. */
export const starsReadNow = (): boolean =>
  favorites.get().loaded && favoritesWithoutFile.get().loaded;

/** Shows the videos [videoIds] as favorites without a file ([on]), or not. */
const showWithoutFile = (videoIds: readonly string[], on: boolean): void => {
  for (const id of videoIds) knownWithoutFile.set(id, on);
  favoritesWithoutFile.update((state) => {
    const videos = new Set(state.videos);
    for (const id of videoIds) {
      if (on) videos.add(id);
      else videos.delete(id);
    }
    return { ...state, videos, edits: state.edits + 1 };
  });
};

/**
 * Stars ([on]) [starred] as favorites without a file (Core's
 * `ytFavoriteWithoutFile` for a YT Music song), or unstars them: their stars
 * flip at once, and the store keeps them, synced with the Wave account, until
 * their songs come into the Library. Should the write fail, the stars go back
 * to what the store holds. Their downloads are `starSongs`'s. Resolves to the stars an unstar
 * took off, as `setFavorites` does.
 */
export const setFavoritesWithoutFile = async (
  starred: readonly NewFavoriteWithoutFile[],
  on: boolean,
): Promise<readonly UnstarredSong[]> => {
  if (starred.length === 0) return [];
  showWithoutFile([...videosOf(starred)], on);
  try {
    const unstarred = await appRuntime.runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      LibraryStore.use((store) =>
        on
          ? Effect.as(store.addFavoritesWithoutFile(starred), [])
          : store.removeFavoritesWithoutFile(starred.map((favorite) => favorite.id)),
      ),
    );
    // Lists over favorites (Library › Favorites) read what the store now holds.
    await withoutFileStarsSaved();
    return unstarred;
  } catch {
    // The store holds what was asked; on failure, its stars as they are show again.
    await readFavoritesWithoutFile();
    return [];
  }
};

/**
 * Unstars the favorites without a file [ids] that stream no video (an
 * unsearched or unavailable song, which `setFavoritesWithoutFile` doesn't
 * take): the store keeps each as a tombstone for the Wave account, and lists
 * over favorites read again. Resolves to the stars it took off.
 */
export const unstarFavoritesWithoutFile = (
  ids: readonly string[],
): Promise<readonly UnstarredSong[]> =>
  ids.length === 0
    ? Promise.resolve([])
    : appRuntime
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        .runPromise(LibraryStore.use((store) => store.removeFavoritesWithoutFile(ids)))
        .then((unstarred) => withoutFileStarsSaved().then(() => unstarred));

/** The videos of the favorites without a file as held now, unfollowed: none before they're read. */
export const withoutFileVideosNow = (): ReadonlySet<string> => favoritesWithoutFile.get().videos;

const useLoadedFavoritesWithoutFile = (active: boolean): void => {
  useEffect(() => {
    if (active) void loadFavoritesWithoutFile();
  }, [active]);
};

/**
 * The videos of every favorite without a file (for marking YT Music songs starred in
 * a list). A screen out of sight doesn't follow them (`useSightedStore`).
 */
export const useFavoriteWithoutFileVideos = (active = true): ReadonlySet<string> => {
  useLoadedFavoritesWithoutFile(active);
  return useSightedStore(favoritesWithoutFile.subscribe, withoutFileVideosNow);
};

/** `useFavoriteWithoutFileVideos` followed whether or not a screen is in sight: for menus and Now Playing. */
export const useLiveFavoriteWithoutFileVideos = (active = true): ReadonlySet<string> => {
  useLoadedFavoritesWithoutFile(active);
  return useSyncExternalStore(favoritesWithoutFile.subscribe, withoutFileVideosNow);
};

/**
 * The videos of the favorites without a file: as held in memory once read, else as the store holds them
 * now (for a star read outside any screen, the match notification's).
 */
export const currentFavoriteWithoutFileVideos = (): Promise<ReadonlySet<string>> =>
  favoritesWithoutFile.get().loaded
    ? Promise.resolve(withoutFileVideosNow())
    : appRuntime
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        .runPromise(LibraryStore.use((store) => store.listFavoritesWithoutFile))
        .then(videosOf);

/**
 * Whether YT Music song [videoId] shows starred (Core's `ytSongStarred`) as the stores hold it
 * now, unfollowed: its favorite without a file, or [track]'s star, the Library song it is by now.
 */
export const ytSongStarredNow = (videoId: string, track: { id: number } | null): boolean =>
  ytSongStarred(videoId, track, favorites.get().ids, favoritesWithoutFile.get().videos);

// A download or scan that brought in a favorite without a file moved its star as it saved the song.
onSavedStars(reloadFavorites);

/** Calls [listener] whenever a star has been saved; returns how to stop. */
export const onFavoritesSaved = (listener: () => void): (() => void) => {
  let saved = favorites.get().saved;
  return favorites.subscribe(() => {
    if (favorites.get().saved === saved) return;
    saved = favorites.get().saved;
    listener();
  });
};

/** The scoped Now Playing star follows optimistic edits without loading global lists. */
export const subscribeSongStars = subscribeAll(favorites, favoritesWithoutFile);
export const scopedSongStarredNow = (
  id: number | null,
  video: string | null,
  saved: { readonly favorite: boolean; readonly favoriteWithoutFile: boolean },
): boolean => {
  const favorite =
    id === null
      ? false
      : (writing.get(id)?.shown ??
        (favorites.get().loaded ? favorites.get().ids.has(id) : knownStars.get(id)) ??
        saved.favorite);
  const pending =
    video === null
      ? false
      : ((favoritesWithoutFile.get().loaded
          ? favoritesWithoutFile.get().videos.has(video)
          : knownWithoutFile.get(video)) ?? saved.favoriteWithoutFile);
  return favorite || pending;
};
export const useScopedSongStarred = (
  id: number | null,
  video: string | null,
  saved: { readonly favorite: boolean; readonly favoriteWithoutFile: boolean },
  active = true,
): boolean =>
  useSyncExternalStore(active ? subscribeSongStars : skipStars, () =>
    scopedSongStarredNow(id, video, saved),
  );

const skipStars = () => () => {};

/** Library track [id]'s star as this phone knows it now, or null before the stars are read. */
export const knownStarNow = (id: number): boolean | null =>
  writing.get(id)?.shown ??
  (favorites.get().loaded ? favorites.get().ids.has(id) : (knownStars.get(id) ?? null));

/** Seed just this track before a cold gesture, so a failed write restores its true star. */
export const rememberSongFavorite = (id: number, favorite: boolean): void => {
  if (favorites.get().loaded || knownStars.has(id) || writing.has(id)) return;
  const ids = new Set(favorites.get().ids);
  if (favorite) ids.add(id);
  else ids.delete(id);
  favorites.set({ ...favorites.get(), ids });
};
