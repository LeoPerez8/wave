/**
 * Playing a ranked song known only from its plays (#2472; docs/spec.md, Track
 * identity): a song with no Library file and no known video, which rankings
 * show as a YT Music song by its song (Core's `snapshotSongVideoId`). Tapping
 * it searches YouTube Music for its credit with the playing priority in the
 * shared search allowance; the same recording (Core's `snapshotSongFind`)
 * plays and its video is stored on the song (`linkSongVideo`), so the next tap
 * needs no search. With no match, a notice says so and nothing plays. A
 * snapshot song never plays as part of a list it wasn't tapped in, and has no
 * menu, swipe or check, until its video is found.
 */
import {
  readSnapshotSongVideoId,
  snapshotSongFind,
  snapshotSongNotice,
  snapshotSongSearch,
  type MixedSong,
  type QueueContext,
  type SnapshotSong,
  type YtAlbumSong,
  type YtSong,
} from "@wave/core";

import type { SongRow } from "@wave/client";
import { publishLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { showToast } from "@/overlay/toast";
import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";

import { playPlaylist, type PlayOptions } from "./actions";

/** A ranking's song: a Library song or a YT Music one, a snapshot song among them. */
type RankedSong = MixedSong<YtAlbumSong, SongRow>;

/** How many found songs this session keeps; the rankings read the rest by the video stored. */
const FOUND_KEPT = 32;

/** The songs taps found this session, by song: a tap again plays it before the rankings read it. */
const found = new Map<number, YtAlbumSong>();

const keepFound = (songId: number, song: YtAlbumSong): void => {
  found.delete(songId);
  found.set(songId, song);
  for (const oldest of found.keys()) {
    if (found.size <= FOUND_KEPT) break;
    found.delete(oldest);
  }
};

/** The song [row] stands for when it's a snapshot song, else null. */
const snapshotSongIdOf = (row: MixedSong<YtSong, unknown>): number | null =>
  row.source === "stream" ? readSnapshotSongVideoId(row.song.videoId) : null;

/** Whether [row] is a snapshot song, which has no menu, swipe or check until its video is found. */
export const isSnapshotSong = (row: MixedSong<YtSong, unknown>): boolean =>
  snapshotSongIdOf(row) !== null;

/** A snapshot song's row as the search reads it: one credit, as its song keeps it. */
const creditOf = (song: YtSong): SnapshotSong => ({
  title: song.title,
  artist: song.artists.join(", "),
  album: song.album,
  durationMs: song.durationMs,
});

/**
 * The YT Music song the snapshot song [songId] ([song]) is: found this session,
 * else searched for in its turn (Core's `snapshotSongFind`) and its video stored
 * on the song. Null when nothing was found, once a notice said why.
 */
const findSnapshotSong = async (
  songId: number,
  song: SnapshotSong,
): Promise<YtAlbumSong | null> => {
  const known = found.get(songId);
  if (known !== undefined) return known;
  const search = snapshotSongSearch(song);
  const answer = (await searchRecordingInTurn(
    "playing",
    search,
    undefined,
    search.durationMs === null,
  )) ?? { ok: false, reason: "failed" };
  const result = snapshotSongFind(song, answer);
  if (result.kind !== "found") {
    void showToast(snapshotSongNotice(result, song.title, currentLocalisation().strings));
    return null;
  }
  keepFound(songId, result.song);
  try {
    await appRuntime.runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      LibraryStore.use((store) => store.linkSongVideo(songId, result.song.videoId)),
    );
    publishLibraryChange({ kind: "plays" });
  } catch {
    // It plays all the same: this session remembers it, and its plays link it by the video.
  }
  return result.song;
};

/**
 * Plays [rows], a ranking, from [place] (or its top, or shuffled) as a list plays (`playPlaylist`). A
 * snapshot song tapped is found first (`findSnapshotSong`) and plays as that
 * YT Music song, and with no match nothing plays. The other snapshot songs
 * play as found this session, else are left out.
 */
export const playRankedSongs = async (
  rows: readonly RankedSong[],
  place: number | undefined,
  context: QueueContext,
  options: PlayOptions = {},
): Promise<void> => {
  const tapped = place === undefined ? undefined : rows[place];
  const tappedSong = tapped === undefined ? null : snapshotSongIdOf(tapped);
  if (tapped?.source === "stream" && tappedSong !== null) {
    const song = await findSnapshotSong(tappedSong, creditOf(tapped.song));
    if (song === null) return;
  }
  const playing: RankedSong[] = [];
  let start: number | undefined;
  rows.forEach((row, index) => {
    const songId = snapshotSongIdOf(row);
    const song = songId === null ? undefined : found.get(songId);
    if (songId !== null && song === undefined) return;
    if (index === place) start = playing.length;
    playing.push(song === undefined ? row : { source: "stream", song });
  });
  await playPlaylist(playing, start, context, options);
};
