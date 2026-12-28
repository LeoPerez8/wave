import type { PlaySource } from "@wave/core";

import { setCanvasOnline } from "./canvasConnectivity";
import { madeUpSongsChanged, saveMadeUpSongs } from "./madeUpSongs";

/** A whole play of a made-up song, by its place among them. */
export interface SongPlay {
  readonly song: number;
  readonly startedAt: number;
  readonly listenedMs?: number;
  readonly source?: PlaySource;
}

/**
 * Saves [songs] as files in [folder] and replaces the canvas's listening history with [plays] of
 * them (in memory; the snapshot file never changes). The phone goes offline first: these artists
 * don't exist, and their rows and genres would be looked up.
 */
export const replaceWithSongPlays = async (
  folder: string,
  songs: Parameters<typeof saveMadeUpSongs>[1],
  plays: readonly SongPlay[],
): Promise<void> => {
  setCanvasOnline(false);
  // A scan finishing after the fixture is saved starts photo downloads independently
  // of the phone's connectivity. Stop any in-flight scan's lookup too.
  const { setArtistPhotosEnabled } = await import("@/settings/artistPhotos");
  const { stopArtistPhotoDownloads } = await import("@/library/runtime");
  setArtistPhotosEnabled(false);
  stopArtistPhotoDownloads();
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  await saveMadeUpSongs(folder, songs);
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const { canvasDatabase } = await import("./canvasDatabase");
  const { readLibrary } = await import("./libraryRead");
  const { playHistoryChanged } = await import("@/playback/PlayHistory");
  const { db, exec, row } = canvasDatabase();
  exec("DELETE FROM play_events");
  const saved = row(
    "SELECT json_group_object(path, id) AS ids FROM tracks WHERE path LIKE '%/' || ? || '/%'",
    [folder],
  );
  const ids = JSON.parse(String(saved?.ids)) as Record<string, number>;
  for (const { song, startedAt, listenedMs = 180_000, source = "phone" } of plays)
    recordPlay(db, {
      trackId: String(ids[`/storage/emulated/0/Music/${folder}/${song}.m4a`]),
      context: null,
      startedAt,
      listenedMs,
      durationMs: listenedMs,
      endReason: "completed",
      counted: true,
      source,
    });
  exec("UPDATE play_events SET ongoing = 0");
  await readLibrary((store) => store.playsWrittenElsewhere);
  await madeUpSongsChanged();
  playHistoryChanged();
};
