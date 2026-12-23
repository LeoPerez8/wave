import {
  PLAYLIST_SORTS,
  choosePlaylistSort,
  showPlaylists,
  type PlaylistOrder,
  type PlaylistSort,
  type ShownPlaylists,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useMemo } from "react";

import { currentLocalisation } from "@/localisation/localisation";
import type { ChoiceSetting } from "@/settings/ChoiceRow";

import { usePlaylists } from "./hooks";
import { LibraryStore } from "./LibraryStore";
import { type PlaylistRow } from "@wave/client";
import { NEVER_PLAYED, pinnedPlaylists, playlistOrder } from "./playlistOrder";
import { knownPlaylists } from "./playlists";
import { appRuntime } from "./runtime";
import { libraryQuery, useLibraryQuery } from "./sharedQueries";

/** How the Playlists list is sorted (by name until changed); re-renders when it changes. */
export const usePlaylistSort = (): PlaylistSort => playlistOrder.useValue().sort;

/**
 * Re-read after plays, which move playlists under Recently Played, and playlist edits;
 * `readyScreens.ts` keeps it from startup.
 */
export const playlistsLastPlayedQuery = libraryQuery(
  "playlistsLastPlayed",
  { playlists: true, plays: true },
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    return yield* store.playlistsLastPlayed;
  }),
);

const NO_PINS: readonly number[] = [];

/** Every playlist in the order the owner picked, those of [pinned] on top. */
const usePlaylistsShownWith = (pinned: readonly number[]): ShownPlaylists<PlaylistRow> => {
  const playlists = usePlaylists();
  const { sort, order } = playlistOrder.useValue();
  const lastPlayed = useLibraryQuery(
    sort === "played" ? playlistsLastPlayedQuery : null,
    NEVER_PLAYED,
  );
  return useMemo(
    () => showPlaylists(playlists, { sort, order, lastPlayed }, pinned),
    [playlists, sort, order, lastPlayed, pinned],
  );
};

/**
 * Every playlist as both Playlists lists show them: the pinned ones, then the rest, each in
 * the order the owner picked. Worked out again at once when the sort, the custom order or the
 * pins change, and after plays under Recently Played.
 */
export const useShownPlaylists = (): ShownPlaylists<PlaylistRow> =>
  usePlaylistsShownWith(pinnedPlaylists.useValue());

/** Every playlist in the order the owner picked, pins aside (Export to YT Music's list). */
export const useSortedPlaylists = (): readonly PlaylistRow[] =>
  usePlaylistsShownWith(NO_PINS).playlists;

/**
 * The order once the owner picks [sort] (Core's `choosePlaylistSort`): read
 * from the playlists as the current sort orders them, whether or not a
 * Playlists list is showing.
 */
const choosing = (sort: PlaylistSort) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const playlists = knownPlaylists() ?? (yield* store.listPlaylists);
    const current = playlistOrder.get();
    const lastPlayed = current.sort === "played" ? yield* store.playlistsLastPlayed : NEVER_PLAYED;
    return choosePlaylistSort({ ...current, lastPlayed }, sort, playlists);
  });

/** Counts picks, so only the latest one lands. */
let picks = 0;

/**
 * Sorts the Playlists list by [sort]: everywhere at once, kept across
 * restarts. Custom brings back the order arranged before, or starts from the
 * order the sort showed.
 */
const pickPlaylistSort = (sort: PlaylistSort): void => {
  const pick = ++picks;
  const land = (chosen: PlaylistOrder) => {
    if (pick === picks) playlistOrder.set(chosen);
  };
  // Unread, the playlists the list already holds stand in.
  const unread = () =>
    land(
      choosePlaylistSort(
        { ...playlistOrder.get(), lastPlayed: NEVER_PLAYED },
        sort,
        knownPlaylists() ?? [],
      ),
    );
  void appRuntime.runPromise(choosing(sort)).then(land, unread);
};

/**
 * The sorts under Sort by, offered by the Playlists title's long press (under
 * the layouts) and by Settings › Layout › Playlists alike. Picking one runs
 * `pickPlaylistSort`.
 */
export const playlistSortChoice: ChoiceSetting<PlaylistSort> = {
  // Read when shown, so they're in the language Wave reads in.
  get label() {
    return currentLocalisation().strings.playlists.sortBy;
  },
  get choices() {
    const { sorts } = currentLocalisation().strings.playlists;
    return PLAYLIST_SORTS.map(({ sort }) => ({ value: sort, label: sorts[sort] }));
  },
  setting: {
    get: () => playlistOrder.get().sort,
    set: pickPlaylistSort,
    useValue: usePlaylistSort,
  },
};
