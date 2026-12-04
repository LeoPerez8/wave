import { canvasDatabase } from "./canvasDatabase";
import { lyricsSearchIndex } from "@wave/client/db/schema";

/** Lyrics already indexed on the desktop; the snapshot contains no audio files or sidecars. */
export const snapshotLyrics = (): Map<number, string> => {
  const rows = canvasDatabase().db.select().from(lyricsSearchIndex).all();
  return new Map(
    rows.filter((row) => row.lyrics.trim() !== "").map((row) => [row.trackId, row.lyrics]),
  );
};
