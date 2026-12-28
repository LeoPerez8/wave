import { useSyncExternalStore } from "react";
import { isDisliked } from "@wave/core";

import { dislikedSongsNow, onDislikesChanged } from "@/library/dislikes";
import { ytSongDislikedNow } from "@/library/dislikeSongs";
import { favoriteIdsNow, subscribeSongStars, ytSongStarredNow } from "@/library/favorites";
import { useLocalisation } from "@/localisation/localisation";
import { knownLibraryFinder } from "@/ytmusic/libraryFinder";
import type { TrackItem } from "./actionTargets";
import type { MenuMark } from "./menuOnce";

/** Read only this song's two marks. Leave every other action and its tap as opened. */
export function useMenuMarks<E extends MenuMark & { readonly action: string }>(
  opened: readonly E[],
  item: TrackItem | undefined,
): readonly E[] {
  const { labels } = useLocalisation().strings.itemActions;
  const starred = useSyncExternalStore(subscribeSongStars, () => {
    if (!item || "unsearched" in item) return false;
    if ("song" in item) return favoriteIdsNow().has(item.song.id);
    return ytSongStarredNow(item.ytSong.videoId, knownLibraryFinder()?.(item.ytSong) ?? null);
  });
  const disliked = useSyncExternalStore(onDislikesChanged, () => {
    if (!item || "unsearched" in item) return false;
    if ("song" in item) return isDisliked(dislikedSongsNow(), { id: item.song.id });
    return ytSongDislikedNow(item.ytSong.videoId, knownLibraryFinder()?.(item.ytSong) ?? null);
  });
  const star = starred ? "unfavorite" : "favorite";
  const dislike = disliked ? "removeDislike" : "dislike";
  return opened.map((entry) => {
    const reverse = entry.reverse;
    if (!reverse || (reverse.action !== star && reverse.action !== dislike)) return entry;
    return { ...entry, ...reverse, label: labels[reverse.action] };
  });
}
