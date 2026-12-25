import type { SongRow } from "@wave/client";
import { takenOutSongId, type TakenOutSong, type TakeOutId } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo } from "react";

import { useLastDefined } from "@/home/useLocalDay";
import { LibraryStore } from "@/library/LibraryStore";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";

import { takenOutSettings } from "./takenOut";

const NO_KEYS: ReadonlyMap<number, string> = new Map();

/**
 * The recording keys of the songs [ids] (a smart playlist's page's rows), by id, those keyed:
 * a song taken out leaves the page that shows it at once (Core's `isTakenOutOf`). None while
 * first read.
 */
export const useRecordingKeys = (ids: readonly number[]): ReadonlyMap<number, string> => {
  const query = useMemo(
    () =>
      ids.length === 0
        ? null
        : libraryQuery(
            `smart:keys:${ids.join(",")}`,
            { tracks: ids },
            Effect.flatMap(LibraryStore, (store) => store.recordingKeys(ids)),
          ),
    [ids],
  );
  return useLibraryQuery(query, NO_KEYS);
};

/** A song of a smart playlist's list of songs taken out: the Library's song, and when. */
export interface TakenOutRow extends TakenOutSong {
  readonly song: SongRow;
}

/** The Library's song of each key [keys] (a recording key, or `#<id>` before it had one), by key. */
const songsOfKeys = (keys: readonly string[]) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const keyed = keys.filter((key) => takenOutSongId(key) === null);
    const found: ReadonlyMap<string, { readonly id: number }> =
      keyed.length === 0 ? new Map() : yield* store.recordingTracks(keyed);
    const ids = new Map<string, number>([...found].map(([key, { id }]) => [key, id]));
    for (const key of keys) {
      const id = takenOutSongId(key);
      if (id !== null) ids.set(key, id);
    }
    const rows = ids.size === 0 ? [] : yield* store.madeForYouRows([...new Set(ids.values())]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return new Map(
      [...ids].flatMap(([key, id]): [string, SongRow][] => {
        const row = byId.get(id);
        return row === undefined ? [] : [[key, row]];
      }),
    );
  });

/**
 * The songs taken out of the smart playlist [id] that the Library has, newest first: what its
 * Removed from This Playlist list shows. Undefined while first read; Restore and Empty List
 * take a song away at once. Kept for a quick return once opened (#1352).
 */
export const useTakenOutSongs = (id: TakeOutId): readonly TakenOutRow[] | undefined => {
  const list = takenOutSettings[id].useValue();
  const keys = useMemo(() => list.map((song) => song.key).sort(), [list]);
  const query = useMemo(
    () =>
      libraryQuery(
        `smart-taken-out:${id}:${keys.join("\u001e")}`,
        { tracks: true },
        songsOfKeys(keys),
      ),
    [id, keys],
  );
  useEffect(() => keepRecentlyOpened(query), [query]);
  // A restore reads the rest again: the songs read before stand meanwhile, the list narrowing them.
  const songs = useLastDefined(
    useLibraryQuery<ReadonlyMap<string, SongRow> | undefined>(query, undefined),
  );
  return useMemo(
    () =>
      songs === undefined
        ? undefined
        : list.flatMap((taken) => {
            const song = songs.get(taken.key);
            return song === undefined ? [] : [{ ...taken, song }];
          }),
    [songs, list],
  );
};
