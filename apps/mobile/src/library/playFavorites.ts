import {
  favoriteLastPlayed,
  sortFavoriteEntries,
  type FavoriteEntry,
  type FavoritePlays,
} from "@wave/core";
import { songHasFile, type FavoriteRow } from "@wave/client";

import { showToast } from "@/overlay/toast";
import { playPlaylist } from "@/playback/actions";

import { favoriteEntriesQuery, favoritePlaysQuery } from "./hooks";
import { libraryQueryResult } from "./sharedQueries";
import { settingSongSortNow } from "./songSort";
import { explainUnavailable } from "./UnavailableEntry";

type Entry = FavoriteEntry<FavoriteRow>;

/** Tapping a favorite plays the Favorites list from it. */
export const FAVORITES_CONTEXT = { kind: "favorites", id: null } as const;

/** [plays] read for each favorite (Core's `favoriteLastPlayed`); none when there are none. */
export const lastPlayedFrom =
  (plays: FavoritePlays | undefined) =>
  (entry: Entry): number | undefined =>
    plays === undefined ? undefined : favoriteLastPlayed(entry, plays);

/** Nothing here has a file or streams: missing songs download when tapped, and never play. */
const allMissing = (entries: readonly Entry[]): boolean =>
  entries.every((entry) => entry.source === "library" && !songHasFile(entry.track));

/**
 * Plays Favorites from [startIndex] (or from the top, or shuffled) as a
 * playlist plays (`playPlaylist`): the Library's files, the rest streamed;
 * an unavailable song tapped says why it doesn't play. Resolves to whether
 * anything was there to play.
 */
export const playFavorites = async (
  entries: readonly Entry[],
  startIndex: number | undefined,
  shuffle = false,
): Promise<boolean> => {
  const tapped = startIndex === undefined ? undefined : entries[startIndex];
  if (tapped?.source === "unavailable") {
    explainUnavailable(tapped.song);
    return false;
  }
  const notice = await playPlaylist(entries, startIndex, FAVORITES_CONTEXT, { shuffle });
  if (notice !== null) void showToast(notice);
  return notice === null && !allMissing(entries);
};

/**
 * Favorites' Shuffle without its page: the same songs in the page's order, so turning shuffle
 * off leaves the list the page shows. Resolves to whether anything was there to play.
 */
export const shuffleAllFavorites = async (): Promise<boolean> => {
  const sort = settingSongSortNow("favorites");
  const [starred, plays] = await Promise.all([
    libraryQueryResult(favoriteEntriesQuery),
    sort.key === "lastPlayed" ? libraryQueryResult(favoritePlaysQuery) : undefined,
  ]);
  const entries = sortFavoriteEntries(starred ?? [], sort, lastPlayedFrom(plays));
  return playFavorites(entries, undefined, true);
};
