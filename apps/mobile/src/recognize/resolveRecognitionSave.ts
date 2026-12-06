import { recognizePlaylistSong, type RecognizeResult } from "@wave/core";

import type { SongRow } from "@wave/client";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { currentLibraryFinder } from "@/ytmusic/libraryFinder";

/** Rechecks downloads at save time, for Add to Playlist on the card and the Genius result menu. */
export const resolveRecognitionSave = async (result: RecognizeResult<SongRow, NativeYtSong>) => {
  const track = result.kind === "stream" ? (await currentLibraryFinder())(result.song) : null;
  return track === null
    ? recognizePlaylistSong(result)
    : ({ source: "library", trackId: track.id } as const);
};
