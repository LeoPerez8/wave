import type { SongRow } from "@wave/client";
import {
  forgottenFavoritesBefore,
  justArrivedFrom,
  madeForYouPlaylists,
  madeForYouSongsToRead,
  madeForYouToday,
  ytTrackId,
  type MadeForYouSong,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { currentDislikedSongs } from "@/library/dislikes";
import { LibraryStore } from "@/library/LibraryStore";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { ytMusicEnabled } from "@/settings/ytMusic";

import {
  keptGlobalChart,
  NO_CHART_COPIES,
  readChartCopies,
  readGlobalChartIfDue,
} from "./globalChart";
import { libraryAlbumIds, releasesInput, type SmartPlaylist } from "./madeForYou";
import { keptReleasesForYouNow } from "./releasesForYou";
import { smartPlaylistsShown } from "./smartPlaylistsShown";

/**
 * Every smart playlist at this moment, in Home's order (Core's
 * `madeForYouPlaylists`), read once from the Library: what Android Auto asks
 * when it opens or plays one (spec #2420, "the car evaluates on opening").
 * The same reads as Home's `useMadeForYou`, without screens or shared
 * queries; a playlist that joins Made for you joins here with its inputs, and
 * the car lists it with no change of its own. New releases for you uses the
 * kept lookup and starts none. Global top draws the kept chart
 * (`home.ytGlobalChart`) with its Library copies while YT Music is on, and,
 * as Home does, asks for a new chart when one is due and the phone is online
 * (`readGlobalChartIfDue`), off the car's path: the next opening has it.
 */
export const madeForYouNow = Effect.gen(function* () {
  const store = yield* LibraryStore;
  const now = Date.now();
  const ytMusic = ytMusicEnabled();
  if (ytMusic) readGlobalChartIfDue();
  const chart = ytMusic ? keptGlobalChart() : null;
  const dislikedSongs = yield* Effect.promise(currentDislikedSongs);
  const disliked = (song: MadeForYouSong) => dislikedSongs.has(String(song.id));
  const arrived = yield* store.songsAddedSince(justArrivedFrom(now));
  const listening = yield* store.madeForYouListening(
    madeForYouToday(now),
    forgottenFavoritesBefore(now),
  );
  const throwbacks = yield* store.madeForYouThrowbacks(now);
  // A Throwbacks step shown in Playlists stays below 5 songs.
  const shown = smartPlaylistsShown.get();
  const picked = madeForYouSongsToRead({ now, listening, throwbacks, shown, disliked });
  const rows = picked.length === 0 ? [] : yield* store.madeForYouRows(picked);
  const chartCopies =
    chart === null
      ? NO_CHART_COPIES
      : yield* readChartCopies(chart.entries.map((entry) => entry.song)).pipe(
          Effect.provideService(LibraryStore, store),
        );
  const kept = keptReleasesForYouNow();
  const albumIds = libraryAlbumIds(kept?.releases ?? []);
  const albums = albumIds.length === 0 ? new Map() : yield* store.albumsSongs(albumIds);
  const playlists: readonly SmartPlaylist[] = madeForYouPlaylists<SongRow, NativeYtSong>({
    now,
    arrived,
    listening,
    throwbacks,
    shown,
    rows: new Map(rows.map((row) => [row.id, row])),
    disliked,
    dislikedStream: (song) => dislikedSongs.has(ytTrackId(song.videoId)),
    ytMusic,
    releases: releasesInput(kept, albums),
    chart: chart?.entries ?? null,
    chartCopies,
  });
  return playlists;
});
