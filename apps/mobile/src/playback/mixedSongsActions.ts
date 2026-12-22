import type { MixedSong } from "@wave/core";
import type { SongRow } from "@wave/client";

import { openAddToPlaylist } from "@/library/PlaylistSheets";
import type { NativeYtSong } from "@/native/waveYtMusic";

import { queueDiscoverSongs } from "./actions";
import { startMagicQueue } from "./MagicQueue";
import { runMagicQueueStart } from "./magicQueueStart";

type Songs = readonly MixedSong<NativeYtSong, SongRow>[];

/** Opens Add to Playlist for [songs], the Library's files and the rest streamed, under [title]. */
export const addMixedSongsToPlaylist = (title: string, songs: Songs): void =>
  openAddToPlaylist({
    title,
    songs: () =>
      Promise.resolve(
        songs.map((song) =>
          song.source === "library"
            ? { source: "library" as const, trackId: song.track.id }
            : { source: "stream" as const, song: song.song },
        ),
      ),
  });

/** What a YouTube Music album's, artist's and playlist's menu entries do to its songs alike. */
export type MixedSongsAction = "playNext" | "addToQueue" | "magicQueue" | "addToPlaylist";

/** The page the songs play from: its id and title, and Magic Queue's seed. */
export interface MixedSongsSource {
  readonly kind: "album" | "artist" | "list";
  readonly id: string;
  readonly title: string;
}

/** Runs [action] on [songs], the songs [from] plays. */
export const runMixedSongsAction = (
  action: MixedSongsAction,
  from: MixedSongsSource,
  songs: Songs,
): void => {
  switch (action) {
    case "playNext":
    case "addToQueue":
      return void queueDiscoverSongs(songs, action);
    case "magicQueue":
      return runMagicQueueStart(
        startMagicQueue(
          from,
          songs.flatMap((song) => (song.source === "library" ? [song.track] : [])),
          songs.flatMap((song) => (song.source === "stream" ? [song.song] : [])),
          undefined,
          { startedFrom: "menu" },
        ),
      );
    case "addToPlaylist":
      return addMixedSongsToPlaylist(from.title, songs);
  }
};
