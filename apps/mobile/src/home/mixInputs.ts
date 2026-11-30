/**
 * The daily mix input reader, shared by production and the desktop replay.
 * Each source is one read, whatever the Library's size (#1351); the JS work
 * on its rows runs in steps between [between]'s turns. A kept read
 * (`createKeptMixInputs`) reads again only what a write touched (#1553): a
 * play the song played, a playlist edit the playlist edited.
 */
import {
  libraryFinderSteps,
  mapSteps,
  mixInputsAfter,
  mixInputsJoined,
  mixInputsKept,
  mixKnownNonDSteps,
  mixKnownPlayedSteps,
  mixKnownSongsOf,
  mixKnownVideosSteps,
  mixPoolIndexSteps,
  rankEntityPlaysSteps,
  sortKey,
  sortSteps,
  streamedCredits,
  MIX_INPUTS_KEPT,
  MIX_INPUTS_STALE,
  type EntityPlayTotals,
  type KnownNonDSong,
  type LibraryChange,
  type MixInputsStale,
  type MixKnownLibrary,
  type MixKnownPlayed,
  type MixKnownVideos,
  type PlayedSeedArtist,
  type PlayTotals,
  type StreamedPlays,
  type StreamedSong,
  type YtAlbumSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import type { LibraryStore } from "../library/LibraryStore.ts";
import type { SongRow, ArtistRow } from "@wave/client";
import { binary, byTitleArtistPath } from "../library/binaryOrder.ts";
import { runSteps, type BackgroundWorkName, type Turn } from "../lib/stepped.ts";
import type { MixPlaylistedRow, MixPlayTotal, MixStreamedPlays } from "@wave/client/db/mixInputs";
import type { MixIndexes } from "./mixKnown.ts";

type MixSong = SongRow & { readonly genres?: readonly string[] };

/** The reads a mix build takes, from scratch or after writes. */
export type MixInputReads = Pick<
  LibraryStore["Service"],
  | "mixSongs"
  | "mixArtists"
  | "mixPlayTotals"
  | "mixPlayedRecordingKeys"
  | "mixCredits"
  | "mixStreamedPlays"
  | "mixCreditNames"
  | "mixStreamed"
  | "mixPlaylistedRowsOf"
  | "mixPlayTotalsOf"
  | "mixPlayedRecordingKeysOf"
  | "mixCreditsOf"
>;

type CreditRow = { readonly id: number; readonly credits: string };

/** A mix build's rows as read and what's made of them, kept for the next read. */
export interface KeptMixInputRead {
  readonly indexes: MixIndexes;
  // Rows as read.
  readonly songs: readonly MixSong[];
  readonly artists: readonly ArtistRow[];
  readonly songTotals: readonly MixPlayTotal[];
  readonly playedKeys: ReadonlySet<string>;
  readonly credits: readonly CreditRow[];
  readonly streamedPlays: readonly MixStreamedPlays[];
  readonly streamed: readonly StreamedSong[];
  readonly playlisted: readonly MixPlaylistedRow[];
  // Made of them, only again when their rows are read again.
  readonly byId: ReadonlyMap<number, MixSong>;
  readonly artistById: ReadonlyMap<number, ArtistRow>;
  /** [playlisted]'s entries, in its order. */
  readonly playlistedEntries: readonly MixPlaylistedRow["entry"][];
  /** The Library's credits as written, read when a streamed play needs them; null before. */
  readonly creditNames: readonly string[] | null;
  readonly inLibrary: MixKnownLibrary<SongRow>;
  readonly played: MixKnownPlayed;
  readonly videos: MixKnownVideos;
  readonly nonD: readonly KnownNonDSong[];
}

/**
 * [kept] without the rows [gone] names, merged with [fresh] (both ascending
 * by [key], [fresh] holding none of [kept]'s keys left): a step per row.
 */
function* mergedSteps<T>(
  kept: readonly T[],
  fresh: readonly T[],
  gone: (row: T) => boolean,
  key: (row: T) => number,
): Generator<void, T[]> {
  const out: T[] = [];
  let k = 0;
  let f = 0;
  while (k < kept.length || f < fresh.length) {
    const next = kept[k];
    if (next !== undefined && gone(next)) k++;
    else if (next !== undefined && (f >= fresh.length || key(next) < key(fresh[f]!))) {
      out.push(next);
      k++;
    } else out.push(fresh[f++]!);
    yield;
  }
  return out;
}

/** [rows] (ascending by [key]) with those of [ids] replaced by [fresh] (ascending too). */
const replacedSteps = <T>(
  rows: readonly T[],
  ids: readonly number[],
  fresh: readonly T[],
  key: (row: T) => number,
): Generator<void, T[]> => {
  const gone = new Set(ids);
  return mergedSteps(rows, fresh, (row) => gone.has(key(row)), key);
};

/** [keys] and [more], a step per key, or [keys] itself when [more] adds none. */
function* withKeysSteps(
  keys: ReadonlySet<string>,
  more: readonly string[],
): Generator<void, ReadonlySet<string>> {
  if (more.every((key) => keys.has(key))) return keys;
  const out = new Set<string>();
  for (const key of keys) {
    out.add(key);
    yield;
  }
  for (const key of more) out.add(key);
  return out;
}

/** The rows of a read: those [stale] names read again, [kept]'s for the rest (all read without it). */
const readRows = (
  store: MixInputReads,
  between: Turn,
  now: number,
  kept: KeptMixInputRead | null,
  stale: MixInputsStale,
) =>
  Effect.gen(function* () {
    const {
      tracks,
      plays,
      playlists,
      streamed: streamedStale,
    } = kept === null ? MIX_INPUTS_STALE : stale;
    let songs: readonly MixSong[] = kept?.songs ?? [];
    let artists: readonly ArtistRow[] = kept?.artists ?? [];
    if (tracks) {
      yield* between;
      const allSongs: MixSong[] = [...(yield* store.mixSongs)];
      // SQLite's order, restored in yielding JS steps.
      songs = yield* runSteps(sortSteps(allSongs, byTitleArtistPath), between);
      yield* between;
      const allArtists: ArtistRow[] = [...(yield* store.mixArtists)];
      artists = yield* runSteps(
        sortSteps(allArtists, (a, b) => binary(a.sort, b.sort) || a.id - b.id),
        between,
      );
    }
    let playedKeys: ReadonlySet<string> = kept?.playedKeys ?? new Set();
    let songTotals: readonly MixPlayTotal[] = kept?.songTotals ?? [];
    let credits: readonly CreditRow[] = kept?.credits ?? [];
    let streamedPlays: readonly MixStreamedPlays[] = kept?.streamedPlays ?? [];
    if (plays === true) {
      yield* between;
      playedKeys = new Set<string>(yield* store.mixPlayedRecordingKeys);
      // Each song's counted plays, summed by SQLite as the history walk summed them.
      yield* between;
      songTotals = yield* store.mixPlayTotals(now);
      yield* between;
      credits = yield* store.mixCredits;
      // Streamed plays, from their kept per-video totals.
      yield* between;
      streamedPlays = yield* store.mixStreamedPlays;
    } else if (plays !== false && plays.length > 0) {
      // A Library song's plays only add to its own rows; a streamed play names no song.
      yield* between;
      const keys = yield* store.mixPlayedRecordingKeysOf(plays);
      playedKeys = yield* runSteps(withKeysSteps(playedKeys, keys), between);
      yield* between;
      const totals = yield* store.mixPlayTotalsOf(now, plays);
      songTotals = yield* runSteps(
        replacedSteps(songTotals, plays, totals, (row) => row.trackId),
        between,
      );
      yield* between;
      const fresh = yield* store.mixCreditsOf(plays);
      credits = yield* runSteps(
        replacedSteps(credits, plays, fresh, (row) => row.id),
        between,
      );
    }
    let streamed: readonly StreamedSong[] = kept?.streamed ?? [];
    if (streamedStale) {
      yield* between;
      streamed = yield* store.mixStreamed;
    }
    let playlisted: readonly MixPlaylistedRow[] = kept?.playlisted ?? [];
    let playlistedEntries = kept?.playlistedEntries ?? [];
    if (playlists === true || (playlists !== false && playlists.length > 0)) {
      yield* between;
      if (playlists === true) playlisted = yield* store.mixPlaylistedRowsOf(null);
      else {
        const fresh = yield* store.mixPlaylistedRowsOf(playlists);
        const edited = new Set(playlists);
        playlisted = yield* runSteps(
          mergedSteps(
            playlisted,
            fresh,
            (row) => edited.has(row.playlistId),
            (row) => row.id,
          ),
          between,
        );
      }
      playlistedEntries = yield* runSteps(
        mapSteps(playlisted, (row) => row.entry),
        between,
      );
    }
    return {
      songs,
      artists,
      playedKeys,
      songTotals,
      credits,
      streamedPlays,
      streamed,
      playlisted,
      playlistedEntries,
    };
  });

/**
 * A mix build's inputs: read from scratch without [kept], else [kept] with
 * the sources [stale] names read again, and only what's made of them made again.
 */
export const readMixInputsAfter = (
  store: MixInputReads,
  between: Turn,
  now: number,
  kept: KeptMixInputRead | null,
  stale: MixInputsStale,
) =>
  Effect.gen(function* () {
    const from = kept === null ? MIX_INPUTS_STALE : stale;
    const rows = yield* readRows(store, between, now, kept, stale);
    const { songs, artists, songTotals } = rows;
    let byId = kept?.byId ?? new Map<number, MixSong>();
    let artistById = kept?.artistById ?? new Map<number, ArtistRow>();
    let inLibrary = kept?.inLibrary;
    if (from.tracks || inLibrary === undefined) {
      const songsById = new Map<number, MixSong>();
      yield* runSteps(
        mapSteps(songs, (song) => {
          songsById.set(song.id, song);
        }),
        between,
      );
      byId = songsById;
      const artistsById = new Map<number, ArtistRow>();
      yield* runSteps(
        mapSteps(artists, (artist) => {
          artistsById.set(artist.id, artist);
        }),
        between,
      );
      artistById = artistsById;
      inLibrary = yield* runSteps(libraryFinderSteps(songs), between);
    }
    const totals = new Map<number, PlayTotals>();
    const allTotals = new Map<number, PlayTotals>();
    yield* runSteps(
      (function* () {
        for (const row of songTotals) {
          const total = (sortKey: string): PlayTotals => ({
            id: row.trackId,
            sortKey,
            countedPlays: row.countedPlays,
            listenedMs: row.listenedMs,
            latestPlayAt: row.latestPlayAt,
          });
          allTotals.set(row.trackId, total(""));
          const song = byId.get(row.trackId);
          if (song !== undefined) totals.set(row.trackId, total(song.titleSort));
          yield;
        }
      })(),
      between,
    );
    const artistTotals = new Map<number, PlayTotals>();
    yield* runSteps(
      (function* () {
        for (const row of rows.credits) {
          const total = allTotals.get(row.id);
          for (const [id, key] of JSON.parse(row.credits) as [number, string][]) {
            if (total !== undefined) {
              const previous = artistTotals.get(id);
              artistTotals.set(id, {
                ...total,
                id,
                sortKey: key,
                countedPlays: (previous?.countedPlays ?? 0) + total.countedPlays,
                listenedMs: (previous?.listenedMs ?? 0) + total.listenedMs,
                latestPlayAt: Math.max(previous?.latestPlayAt ?? -Infinity, total.latestPlayAt),
              });
            }
            yield;
          }
          yield;
        }
      })(),
      between,
    );
    // Streamed plays, from their kept per-video totals: known by video and
    // recording key, and credited as Stats credits them (`playedEntityTotals`).
    const streamedPlays: StreamedPlays[] = [];
    const countedStreams: MixStreamedPlays[] = [];
    const playedKeys = new Set(rows.playedKeys);
    yield* runSteps(
      (function* () {
        for (const row of rows.streamedPlays) {
          if (row.song !== null)
            streamedPlays.push({
              song: row.song,
              recordingKey: row.recordingKey,
              plays: row.plays,
              firstPlayedAt: row.firstPlayedAt,
              inLibrary: row.trackId !== null,
            });
          else if (row.recordingKey !== null) playedKeys.add(row.recordingKey);
          if (row.countedPlays > 0) countedStreams.push(row);
          yield;
        }
      })(),
      between,
    );
    // An online artist (`artist:<name>`) keeps the name it was last credited by.
    type Credited = EntityPlayTotals & { readonly name?: string };
    const credited = new Map<number | string, Credited>(artistTotals);
    const credit = (
      id: number | string,
      key: string,
      row: MixStreamedPlays,
      name?: string,
    ): void => {
      const previous = credited.get(id);
      credited.set(id, {
        id,
        ...(name === undefined ? {} : { name }),
        sortKey: key,
        countedPlays: (previous?.countedPlays ?? 0) + row.countedPlays,
        listenedMs: (previous?.listenedMs ?? 0) + row.countedListenedMs,
        latestPlayAt: Math.max(previous?.latestPlayAt ?? 0, row.latestPlayAt),
      });
    };
    // Credits as the Library writes them, read only for songs it doesn't have.
    let creditNames = from.tracks ? null : (kept?.creditNames ?? null);
    let resolve: ((song: YtAlbumSong) => ReturnType<ReturnType<typeof streamedCredits>>) | null =
      null;
    if (countedStreams.some((row) => row.trackId === null && row.song !== null)) {
      if (creditNames === null) {
        yield* between;
        creditNames = yield* store.mixCreditNames;
      }
      yield* between;
      resolve = streamedCredits({ artists, albums: [], credits: creditNames });
    }
    yield* runSteps(
      (function* () {
        for (const row of countedStreams) {
          if (row.trackId !== null) {
            const song = byId.get(row.trackId);
            if (song !== undefined) {
              const previous = totals.get(row.trackId);
              totals.set(row.trackId, {
                id: row.trackId,
                sortKey: song.titleSort,
                countedPlays: (previous?.countedPlays ?? 0) + row.countedPlays,
                listenedMs: (previous?.listenedMs ?? 0) + row.countedListenedMs,
                latestPlayAt: Math.max(previous?.latestPlayAt ?? -Infinity, row.latestPlayAt),
              });
            }
            for (const [id, key] of row.credits) credit(id, key, row);
          } else if (row.song !== null && resolve !== null)
            for (const artist of resolve(row.song).artists)
              credit(artist.id, sortKey(artist.name), row, artist.name);
          yield;
        }
      })(),
      between,
    );
    const ranked = yield* runSteps(rankEntityPlaysSteps(credited.values(), 20), between);
    const topArtists = ranked.flatMap((total): PlayedSeedArtist[] => {
      if (typeof total.id === "string")
        return total.name === undefined
          ? []
          : [{ id: total.id, name: total.name, countedPlays: total.countedPlays }];
      const artist = artistById.get(total.id);
      return artist === undefined
        ? []
        : [{ id: artist.id, name: artist.name, countedPlays: total.countedPlays }];
    });
    const plays = yield* runSteps(
      sortSteps([...totals.values()], (a, b) => a.id - b.id),
      between,
    );
    // What the owner knows: each part made again only when its rows were read again.
    const played =
      kept !== null && from.plays === false
        ? kept.played
        : yield* runSteps(
            mixKnownPlayedSteps({ playedRecordingKeys: [...playedKeys], streamedPlays }),
            between,
          );
    const videosRead = from.plays === true || from.playlists !== false || from.streamed;
    const videos =
      kept !== null && !videosRead
        ? kept.videos
        : yield* runSteps(
            mixKnownVideosSteps({
              streamed: rows.streamed,
              streamedPlays,
              playlisted: rows.playlistedEntries,
            }),
            between,
          );
    const nonD =
      kept !== null && !videosRead && !from.tracks
        ? kept.nonD
        : yield* runSteps(mixKnownNonDSteps(inLibrary, videos), between);
    const known = mixKnownSongsOf({ inLibrary, played, videos, nonD });
    // The familiar shares' index by artist: each part again only when its rows were read again (#1586).
    const pool = yield* runSteps(
      mixPoolIndexSteps({ songs, artists, plays }, nonD, kept?.indexes.pool ?? null),
      between,
    );
    const read: KeptMixInputRead = {
      indexes: { songs, artists, plays, known, topArtists, pool },
      ...rows,
      byId,
      artistById,
      creditNames,
      inLibrary,
      played,
      videos,
      nonD,
    };
    return read;
  });

/** A mix build's inputs, read from scratch. */
export const readMixInputs = (store: MixInputReads, between: Turn, now: number) =>
  Effect.map(
    readMixInputsAfter(store, between, now, null, MIX_INPUTS_STALE),
    (read): MixIndexes => read.indexes,
  );

/**
 * A mix build's inputs kept between reads (#1553): [change] counts each
 * Library write, and [read] reads again only the sources written since the
 * last read, keeping the rest; with none written, it reads nothing. A read
 * that fails or is cancelled gives its writes back to the next one, which
 * waits for it to end: a cancelled read can end after a new one is asked for.
 */
export const createKeptMixInputs = () => {
  let kept: KeptMixInputRead | null = null;
  let stale: MixInputsStale = MIX_INPUTS_KEPT;
  const reading = Semaphore.makeUnsafe(1);
  return {
    change: (change: LibraryChange): void => {
      stale = mixInputsAfter(stale, change);
    },
    read: (
      store: MixInputReads,
      between: Turn,
      now: number,
    ): Effect.Effect<MixIndexes, unknown, BackgroundWorkName> =>
      Semaphore.withPermit(
        reading,
        Effect.suspend(() => {
          const from = kept;
          const taken = stale;
          if (from !== null && mixInputsKept(taken)) return Effect.succeed(from.indexes);
          stale = MIX_INPUTS_KEPT;
          return readMixInputsAfter(store, between, now, from, taken).pipe(
            Effect.onExit((exit) =>
              Effect.sync(() => {
                if (exit._tag === "Success") kept = exit.value;
                else stale = mixInputsJoined(stale, taken);
              }),
            ),
            Effect.map((read) => read.indexes),
          );
        }),
      ),
  };
};
