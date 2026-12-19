import { nothingToShow, type ListeningSums } from "@wave/core";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useFollowCountRead } from "./follows";
import { readListeningSums, useLibraryCounts, useLibraryQuery } from "./hooks";

/**
 * Whether Home and the Library have nothing to show, so they show their empty
 * state (Core's `nothingToShow`): no song, playlist, play (streamed included),
 * favourite or followed artist, with YT Music off. False until each read answers.
 * Its own module, so `hooks.ts` stays clear of `follows.ts` and its runtime.
 */
export const useNothingToShow = (): boolean => {
  const counts = useLibraryCounts();
  const sums = useLibraryQuery<ListeningSums | undefined>(readListeningSums, undefined);
  const followedArtists = useFollowCountRead();
  const ytMusic = useYtMusicEnabled();
  return nothingToShow({
    songs: counts?.songs,
    playlists: counts?.playlists,
    favorites: counts?.favorites,
    followedArtists,
    played: sums === undefined ? undefined : sums.lastPlayedAt !== null,
    ytMusic,
  });
};
