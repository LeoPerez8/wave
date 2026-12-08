import { videoAlbumsLine, type SongTagOutcome } from "@wave/core";
import * as Effect from "effect/Effect";

import { appLog } from "@/log/appLog";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";

import { LibraryStore } from "./LibraryStore";
import { fixEachSong } from "./lyricsAndGenre";

/**
 * Fix Song, quietly, on the music videos downloaded as songs that the duplicate check left
 * without their album (docs/spec.md, "Lyrics and genre" › Fix Song, #1952): those Deezer wasn't
 * asked about yet or failed to answer (Core's `IndexedTags.albumless`). It gives each the album
 * of the track it's the video of, with its year, place and cover (Core's `pickDeezerVideoAlbum`),
 * and notes the ones Deezer doesn't have. No notification and no toast: one line in the app log.
 * Nothing runs while "Fix songs online" is off.
 */
export const fixVideoAlbums = Effect.gen(function* () {
  if (!lyricsAndGenreLookupsEnabled()) return;
  const songs = (yield* (yield* LibraryStore).listLibraryLookupSongs).filter(
    (song) => song.albumless === "video",
  );
  if (songs.length === 0) return;
  const outcomes: SongTagOutcome[] = [];
  const end = yield* fixEachSong(songs, (_, outcome) => {
    outcomes.push(outcome);
  });
  appLog("info", "WaveLookup", videoAlbumsLine(outcomes, end));
}).pipe(
  // Settings turned lookups off meanwhile: the songs are asked at the next check.
  Effect.catchTag("LookupsOff", () => Effect.void),
);
