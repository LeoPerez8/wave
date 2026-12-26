import type { PlayEvent, YtAlbumSong } from "@wave/core";

/**
 * Replaces the canvas's listening history (in memory; the snapshot file never changes) with the
 * streams [write] records, each over once written, and answers what it gives. The canvas is
 * signed out, so nothing goes to a Wave account. Lookups go off first: genre classification
 * searches Deezer and Apple for every counted stream, and made-up songs don't exist.
 */
export const madeUpHistory = async <A>(
  write: (record: (event: Omit<PlayEvent, "trackId">, song: YtAlbumSong) => number) => A,
): Promise<A> => {
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const { canvasDatabase } = await import("./canvasDatabase");
  const { readLibrary } = await import("./libraryRead");
  const { playHistoryChanged } = await import("@/playback/PlayHistory");
  const { db, exec } = canvasDatabase();
  exec("DELETE FROM play_events");
  const written = write((event, song) =>
    recordPlay(db, { ...event, trackId: `yt:${song.videoId}` }, false, song),
  );
  exec("UPDATE play_events SET ongoing = 0");
  await readLibrary((store) => store.playsWrittenElsewhere);
  playHistoryChanged();
  return written;
};
