import type { SongRow } from "@wave/client";
import type { DislikedSongRow } from "@wave/core";

import { showToast } from "@/overlay/toast";
import { playPlaylist } from "@/playback/actions";
import { mixedSongEntry } from "@/songs/mixedSongs";
import { SINGLE_KIND_SONG_CARD, type SongListEntry } from "@/songs/songListSources";

/** A disliked song played from its list plays alone, as one tapped in Search does. */
export const DISLIKED_CONTEXT = { kind: "search", id: null } as const;

/**
 * A disliked song's row: the Library's song, or the YT Music song with its saved cover, dimmed
 * and still while it can't play, as in Favorites.
 */
export const dislikedSongEntry = ({ song }: DislikedSongRow<SongRow>): SongListEntry =>
  song.source === "unsearched"
    ? {
        source: { kind: "unsearched", song: song.song },
        state: SINGLE_KIND_SONG_CARD,
        facts: { streamed: true, unsearched: true, artistNames: song.song.artists },
      }
    : mixedSongEntry(song, SINGLE_KIND_SONG_CARD, true);

/**
 * Plays a disliked song alone and leaves its dislike: choosing it is the owner's pick. One the
 * phone has no file for downloads, and one that can't play says why, as in a playlist.
 */
export const playDislikedSong = async ({ song }: DislikedSongRow<SongRow>): Promise<void> => {
  const notice = await playPlaylist([song], 0, DISLIKED_CONTEXT);
  if (notice !== null) void showToast(notice);
};
