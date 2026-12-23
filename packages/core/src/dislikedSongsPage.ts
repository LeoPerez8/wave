/**
 * Settings › Disliked songs (docs/spec.md, Dislike): every disliked song, the
 * newest first, each with a way to remove its dislike. The app reads the
 * dislikes it keeps and draws these rows.
 */

import type { DislikedSong, DislikedSongs } from "./dislikes.ts";
import type { QueueSong } from "./playlistEntries.ts";
import { joinArtists, parseTrackId, type YtSong } from "./ytMusic.ts";

/** What tells whether a Library song has artwork of its own. */
interface Covered {
  readonly artworkPath?: string | null;
  readonly thumbPath?: string | null;
}

/** A dislike as the page reads it: with its Library song, and its cover when it has none. */
export interface ListedDislike<L> extends DislikedSong {
  /** The Library's song it is about, one missing its file too; null when the Library has none. */
  readonly track: L | null;
  /** The song's saved online cover, for one with no artwork in the Library; null when none is known. */
  readonly artworkUrl: string | null;
}

/** A disliked song as the page lists it. */
export interface DislikedSongRow<L = unknown> {
  /** Its `dislikeKey`: what removing its dislike forgets. */
  readonly key: string;
  readonly title: string;
  /** Its artists as one credit; empty when it was listed with none. */
  readonly artist: string;
  /** What its row shows the cover of and a tap plays. */
  readonly song: QueueSong<YtSong & { readonly albumId: string | null }, L>;
}

/**
 * The song a dislike is about: the Library's while it has it, else the YT Music song it was kept
 * by, else (a Library song since deleted) one a play searches for, as a playlist's. A Library song
 * with no artwork takes the saved online cover.
 */
const listedSong = <L extends Covered>({
  key,
  title,
  artists,
  durationMs,
  track,
  artworkUrl,
}: ListedDislike<L>): DislikedSongRow<L>["song"] => {
  if (track !== null) {
    const bare = !track.artworkPath && !track.thumbPath;
    return {
      source: "library",
      track: bare && artworkUrl !== null ? { ...track, artworkPath: artworkUrl } : track,
    };
  }
  const song = { title, artists, album: null, durationMs, artworkUrl };
  const ref = parseTrackId(key);
  return ref?.kind === "yt"
    ? {
        source: "stream",
        song: { ...song, videoId: ref.videoId, explicit: false, albumId: null },
      }
    : { source: "unsearched", song };
};

/**
 * The page's rows: [songs] (the dislikes as they were read) that [disliked]
 * still holds, the newest first, a Library song and a YT Music song alike. A
 * song whose dislike was removed since the read leaves at once; songs disliked
 * at the same moment keep the order they were read in.
 */
export const dislikedSongRows = <L extends Covered>(
  songs: readonly ListedDislike<L>[],
  disliked: DislikedSongs,
): DislikedSongRow<L>[] =>
  songs
    .filter((song) => disliked.has(song.key))
    .map((song, index) => ({ song, index }))
    .sort((a, b) => b.song.dislikedAt - a.song.dislikedAt || a.index - b.index)
    .map(({ song }) => ({
      key: song.key,
      title: song.title,
      artist: joinArtists(song.artists),
      song: listedSong(song),
    }));
