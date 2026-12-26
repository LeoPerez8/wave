import type { PlayEvent, YtAlbumSong } from "@wave/core";

/**
 * Records a counted play of [song] on the phone, heard whole from [startedAt] but for what [as]
 * says otherwise, and answers its id.
 */
export type RecordMadeUpPlay = (
  song: YtAlbumSong,
  startedAt: number,
  listenedMs: number,
  as?: Partial<Pick<PlayEvent, "context" | "durationMs" | "endReason" | "counted">>,
) => number;

/**
 * Replaces the canvas's listening history (in memory; the snapshot file never changes) with the
 * plays [fill] records, each of them over. The canvas is signed out, so nothing goes to a Wave account. Lookups go
 * off first: genre classification searches Deezer and Apple for every counted stream, and made-up
 * songs don't exist.
 */
export const replacePlays = async <A>(fill: (record: RecordMadeUpPlay) => A): Promise<A> => {
  const { setLyricsAndGenreLookupsEnabled } = await import("@/settings/lyricsAndGenre");
  setLyricsAndGenreLookupsEnabled(false);
  const { recordPlay } = await import("@wave/client/db/playHistory");
  const { canvasDatabase } = await import("./canvasDatabase");
  const { readLibrary } = await import("./libraryRead");
  const { playHistoryChanged } = await import("@/playback/PlayHistory");
  const { db, exec } = canvasDatabase();
  exec("DELETE FROM play_events");
  const filled = fill((song, startedAt, listenedMs, as) =>
    recordPlay(
      db,
      {
        trackId: `yt:${song.videoId}`,
        context: null,
        startedAt,
        listenedMs,
        durationMs: listenedMs,
        endReason: "completed",
        counted: true,
        source: "phone",
        ...as,
      },
      false,
      song,
    ),
  );
  exec("UPDATE play_events SET ongoing = 0");
  await readLibrary((store) => store.playsWrittenElsewhere);
  playHistoryChanged();
  return filled;
};
