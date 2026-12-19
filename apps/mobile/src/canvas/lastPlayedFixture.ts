import type { FavoriteRow } from "@wave/client";
import { saveImportedPlays } from "@wave/client/db/blackPlayer";
import { recordPlay } from "@wave/client/db/playHistory";
import { deleteTracksById } from "@wave/client/db/tracks";
import { ytFavoriteWithoutFile, type NewFavoriteWithoutFile, type PlayEvent } from "@wave/core";

import { setFavoritesWithoutFile } from "@/library/favorites";
import { playHistoryChanged } from "@/playback/PlayHistory";

import { canvasDatabase } from "./canvasDatabase";
import { readLibrary as read } from "./libraryRead";

/**
 * The listening history a Favorites by Last played scenario gives the snapshot's favorites
 * (`favorites-last-played-<history>`):
 * - `played`: the first two never played, the rest from a year ago to minutes ago;
 * - `never`: no counted play at all;
 * - `imported`: BlackPlayer's estimated plays, years back;
 * - `files`: `played`, plus two favorites without a file: a song streamed from YT Music, found by
 *   its video, and one whose file left the Library, found by its recording key.
 */
export type LastPlayedHistory = "played" | "never" | "imported" | "files";

const DAY = 24 * 60 * 60 * 1000;

/** How many days ago each played favorite last played, from the third favorite on. */
const PLAYED_DAYS = [380, 190, 61, 15, 1, 0.1];
const IMPORTED_DAYS = [1500, 1200, 910, 750, 521, 410];

/** A counted play of [trackId] (`yt:<video>` for a stream) that started [days] ago. */
const counted = (trackId: string, days: number): PlayEvent => ({
  trackId,
  context: null,
  startedAt: Date.now() - days * DAY,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});

/** The snapshot's starred Library songs, newest star first. */
const starredSongs = async (): Promise<FavoriteRow[]> =>
  (await read((store) => store.listFavoriteEntries)).flatMap((entry) =>
    entry.source === "library" ? [entry.track] : [],
  );

/** The [nth] song of the snapshot nobody starred, by id: a targeted read, not the whole Library. */
const unstarredSong = (
  nth: number,
): { readonly id: number; readonly title: string; readonly durationMs: number } | undefined => {
  const found = canvasDatabase().row(
    `SELECT id, title, duration_ms AS durationMs FROM tracks
     WHERE id NOT IN (SELECT track_id FROM favorites WHERE deleted = 0)
     ORDER BY id LIMIT 1 OFFSET ?`,
    [nth],
  );
  return found === undefined
    ? undefined
    : { id: Number(found.id), title: String(found.title), durationMs: Number(found.durationMs) };
};

/**
 * A song of the snapshot nobody starred, played [days] ago and starred as a favorite without a
 * file: streamed under a made-up video when [byVideo], else played from its file, which then left
 * the Library (its star kept under its recording key). No song is invented: the titles are the
 * snapshot's.
 */
const withoutFile = (
  song: { readonly id: number; readonly title: string; readonly durationMs: number },
  days: number,
  byVideo: boolean,
): NewFavoriteWithoutFile => {
  const { db, row } = canvasDatabase();
  const credit = row(
    `SELECT al.title AS album, ar.name AS albumArtist, t.recording_key AS recordingKey
     FROM tracks t JOIN albums al ON al.id = t.album_id JOIN artists ar ON ar.id = al.album_artist_id
     WHERE t.id = ?`,
    [song.id],
  );
  const album = String(credit?.album ?? "");
  const artists = [String(credit?.albumArtist ?? "")];
  const listed = {
    title: song.title,
    artists,
    album,
    durationMs: song.durationMs,
    artworkUrl: null,
  };
  if (byVideo) {
    const videoId = `canvas-left-${song.id}`;
    const streamed = { ...listed, videoId, albumId: null, explicit: false };
    recordPlay(db, counted(`yt:${videoId}`, days), false, streamed);
    return ytFavoriteWithoutFile(streamed);
  }
  recordPlay(db, counted(String(song.id), days));
  deleteTracksById(db, [song.id]);
  return {
    id: String(credit?.recordingKey ?? `canvas-left-${song.id}`),
    song: { source: "unsearched", song: listed },
  };
};

/**
 * Replaces the canvas's listening history (in memory; the snapshot file never changes) with
 * [history], before Favorites reads it under Last played. The canvas is signed out, so nothing
 * goes to a Wave account.
 */
export const lastPlayedFixture = async (history: LastPlayedHistory): Promise<void> => {
  const { db, exec } = canvasDatabase();
  exec("DELETE FROM play_events");
  const played = (await starredSongs()).slice(2);
  if (history === "played" || history === "files")
    played.forEach((song, at) => recordPlay(db, counted(String(song.id), PLAYED_DAYS[at] ?? 3)));
  if (history === "imported")
    saveImportedPlays(
      db,
      played.map((song, at) => ({
        trackId: song.id,
        startedAt: Date.now() - (IMPORTED_DAYS[at] ?? 3) * DAY,
      })),
    );
  if (history === "files") {
    const [viaVideo, viaKey] = [unstarredSong(0), unstarredSong(1)];
    const left = [
      ...(viaVideo === undefined ? [] : [withoutFile(viaVideo, 620, true)]),
      ...(viaKey === undefined ? [] : [withoutFile(viaKey, 510, false)]),
    ];
    await setFavoritesWithoutFile(left, true);
  }
  await read((store) => store.playsWrittenElsewhere);
  playHistoryChanged();
};

/**
 * The song Favorites lists longest since played (Last played's first under Played) plays now, as
 * the player records a counted play: the open list keeps it in place and says "just now".
 */
export const playOldestNow = async (): Promise<void> => {
  const [oldest] = (await starredSongs()).slice(2);
  if (oldest === undefined) return;
  recordPlay(canvasDatabase().db, counted(String(oldest.id), 0));
  await read((store) => store.playsWrittenElsewhere);
  playHistoryChanged([oldest.id]);
};
