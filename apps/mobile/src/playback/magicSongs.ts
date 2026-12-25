import {
  libraryTrackIds,
  magicLibrarySongs,
  parseTrackId,
  type MagicSong,
  type MagicSignalKind,
  type StreamGenres,
} from "@wave/core";
import * as Effect from "effect/Effect";

import { LibraryStore } from "@/library/LibraryStore";

import { magicStreamedSong } from "./magicQueueRadio";
import { queueTracks, queuedYtSong } from "./queueTracks";
import { magicSignalSongs } from "./magicSignalSongs";

/** Signals retain recording metadata so a liked Library song can be searched after restart. */
export const magicSignalsOf = (kind: MagicSignalKind, trackIds: readonly string[]) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const known = queueTracks.get();
    return yield* magicSignalSongs(kind, trackIds, {
      songs: (ids) => Effect.flatMap(store.songsWithIds(ids), store.withBesideGenres),
      artists: store.artistsByIds,
      videos: (ids) =>
        store.videoIds(ids).pipe(Effect.orElseSucceed(() => new Map<number, string>())),
      streamed: (id) => {
        const track = known.get(id);
        return track === undefined ? null : queuedYtSong(track);
      },
      weighStreamed: (id, artists) => magicStreamedSong({ id, artists }),
    });
  });

/**
 * The songs [trackIds] are, as the Magic Queue and the taste profile weigh
 * them (Core's `MagicSong`): the Library's that can play, by their artists
 * and genre family, and the YouTube Music songs the queue knows, by their
 * artists and the genre the device knows of them (`magicStreamedSong`). Those
 * it can't tell are left out.
 */
export const magicSongsOf = (trackIds: readonly string[]) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const ids = libraryTrackIds(trackIds);
    const library =
      ids.length === 0 ? [] : yield* Effect.flatMap(store.songsByIds(ids), store.withBesideGenres);
    const toMagicSong = magicLibrarySongs(
      library.length === 0
        ? []
        : yield* store.artistsByIds([...new Set(library.flatMap((song) => song.artistIds))]),
    );
    const known = queueTracks.get();
    const tracks = trackIds.flatMap((id) => {
      const track = known.get(id);
      const ref = parseTrackId(id);
      return track === undefined || ref?.kind !== "yt"
        ? []
        : [{ id, videoId: ref.videoId, artists: track.artists ?? [track.artist] }];
    });
    const genres =
      tracks.length === 0
        ? new Map<string, StreamGenres>()
        : yield* store
            .streamGenres(tracks.map((track) => track.videoId))
            .pipe(Effect.orElseSucceed((): ReadonlyMap<string, StreamGenres> => new Map()));
    const streamed = tracks.map(({ id, videoId, artists }) =>
      magicStreamedSong({ id, artists }, genres.get(videoId)),
    );
    return [...library.map(toMagicSong), ...streamed] satisfies MagicSong[];
  });
