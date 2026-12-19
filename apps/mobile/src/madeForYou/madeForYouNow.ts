import type { SongRow } from "@wave/client";
import {
  forgottenFavoritesBefore,
  justArrivedFrom,
  madeForYouPlaylists,
  madeForYouSongsToRead,
  madeForYouToday,
  type MadeForYouPlaylist,
  type MadeForYouSong,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { currentDislikedSongs } from "@/library/dislikes";
import { LibraryStore } from "@/library/LibraryStore";

import { smartPlaylistsShown } from "./smartPlaylistsShown";

/**
 * Every smart playlist at this moment, in Home's order (Core's
 * `madeForYouPlaylists`), read once from the Library: what Android Auto asks
 * when it opens or plays one (spec #2420, "the car evaluates on opening").
 * The same reads as Home's `useMadeForYou`, without screens or shared
 * queries; a playlist that joins Made for you joins here with its inputs, and
 * the car lists it with no change of its own.
 */
export const madeForYouNow = Effect.gen(function* () {
  const store = yield* LibraryStore;
  const now = Date.now();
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
  const playlists: readonly MadeForYouPlaylist<SongRow>[] = madeForYouPlaylists<SongRow>({
    now,
    arrived,
    listening,
    throwbacks,
    shown,
    rows: new Map(rows.map((row) => [row.id, row])),
    disliked,
  });
  return playlists;
});
