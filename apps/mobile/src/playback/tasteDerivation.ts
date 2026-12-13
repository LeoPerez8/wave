import {
  magicLibraryMapperSteps,
  magicYtSong,
  parseTrackId,
  tasteProfileSteps,
  sortSteps,
  mapSteps,
  ytTrackId,
  type MagicSong,
  type StreamGenres,
  type TasteHistory,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { BackgroundWorkName, namedWork, runSteps, type Turn } from "../lib/stepped.ts";
import { byTitleArtistPath } from "../library/binaryOrder.ts";
import { withSyncLibraryReads } from "../library/syncLibraryReads.ts";
import type { LibraryStore, LibraryStoreError } from "../library/LibraryStore.ts";
import type { SongRow } from "@wave/client";

/** One input snapshot shared by the live profile and Home's due pick. Not an Artist graph. */
export interface TasteLibrary {
  readonly revision: string;
  readonly magic: readonly MagicSong[];
  readonly playable: readonly MagicSong[];
  readonly byId: ReadonlyMap<string, MagicSong>;
}

function* mapSongs(
  songs: readonly SongRow[],
  convert: (song: SongRow) => MagicSong,
  revision: string,
): Generator<void, TasteLibrary> {
  const magic: MagicSong[] = [];
  const playable: MagicSong[] = [];
  const byId = new Map<string, MagicSong>();
  for (const song of songs) {
    const mapped = convert(song);
    magic.push(mapped);
    byId.set(mapped.trackId, mapped);
    if (song.path !== null) playable.push(mapped);
    yield;
  }
  return { magic, playable, byId, revision };
}

/** Checked attempts before the last one, which walks its sources in a single task. */
const TASTE_SNAPSHOT_ATTEMPTS = 3;

/**
 * An effect run to its end in the current task: nothing else on this thread runs meanwhile.
 * Its Library reads stay on the JS thread for that (#1348).
 */
const inOneTask = <A, E>(
  effect: Effect.Effect<A, E, BackgroundWorkName>,
): Effect.Effect<A, E, BackgroundWorkName> =>
  Effect.gen(function* () {
    // The single task keeps the name of the work that runs it.
    const name = yield* BackgroundWorkName;
    return yield* Effect.runSyncExit(withSyncLibraryReads(effect.pipe(namedWork(name))));
  });

/**
 * Copies [walk]'s source rows as of one taste revision; the CPU work on the copy comes after,
 * on free turns, and can't mix versions. No transaction is held across turns: a checked
 * attempt walks on free turns and is discarded when a taste write landed meanwhile (the
 * revision counts only what the taste reads, so playback's own saves don't). After
 * TASTE_SNAPSHOT_ATTEMPTS discarded attempts the walk runs once in a single task, where no
 * write on this connection (the app's only one) can land: one long read, as ti's synchronous
 * read always was, instead of restarting for as long as the writes go on.
 */
const tasteSnapshot = <S>(
  store: LibraryStore["Service"],
  turn: Turn,
  walk: (revision: string, pace: Turn) => Effect.Effect<S, LibraryStoreError, BackgroundWorkName>,
): Effect.Effect<
  { readonly revision: string; readonly rows: S },
  LibraryStoreError,
  BackgroundWorkName
> =>
  Effect.gen(function* () {
    for (let attempt = 0; attempt < TASTE_SNAPSHOT_ATTEMPTS; attempt++) {
      yield* turn;
      const revision = yield* store.tasteRevision;
      const rows = yield* walk(revision, turn);
      if ((yield* store.tasteRevision) === revision) return { revision, rows };
    }
    yield* turn;
    return yield* inOneTask(
      Effect.gen(function* () {
        const revision = yield* store.tasteRevision;
        return { revision, rows: yield* walk(revision, Effect.void) };
      }),
    );
  });

/** An attempt [stableTasteSnapshot]'s read gave up on, to try again. */
class Discarded extends Error {}
const discard = () => Effect.fail(new Discarded());

/**
 * Retries [read] while a taste write lands during it, for a result that's current when it's
 * published; [read] can ask [unchanged] whether the revision is still the one it read at,
 * and returns `discard()` to try again before spending more on a stale input. The last of
 * TASTE_SNAPSHOT_ATTEMPTS stands as it is: each part [read] reads comes from a snapshot of
 * its own (`tasteSnapshot`), so the last one is stale at worst, never mixed.
 */
export const stableTasteSnapshot = <A, E, R>(
  store: LibraryStore["Service"],
  turn: Turn,
  read: (
    unchanged: (revision: string) => Effect.Effect<boolean, LibraryStoreError>,
    discard: () => Effect.Effect<never, Discarded>,
  ) => Effect.Effect<A, E | Discarded, R>,
) =>
  Effect.gen(function* () {
    for (let attempt = 1; ; attempt++) {
      const last = attempt === TASTE_SNAPSHOT_ATTEMPTS;
      yield* turn;
      const revision = yield* store.tasteRevision;
      const unchanged = (at: string) =>
        last ? Effect.succeed(true) : Effect.map(store.tasteRevision, (now) => now === at);
      const result = yield* Effect.result(read(unchanged, discard));
      if (Result.isFailure(result)) {
        if (result.failure instanceof Discarded) continue;
        return yield* Effect.fail(result.failure as E);
      }
      if (yield* unchanged(revision)) return result.success;
    }
  });

interface TasteLibraryRows {
  readonly songs: readonly SongRow[];
  readonly artists: readonly { readonly id: number; readonly name: string }[];
}

/** The songs and artists the taste maps, one keyset walk each, copied as they are. */
const tasteLibraryRows = (
  store: LibraryStore["Service"],
  pace: Turn,
): Effect.Effect<TasteLibraryRows, LibraryStoreError, BackgroundWorkName> =>
  Effect.gen(function* () {
    const songs: SongRow[] = [];
    let after = 0;
    for (;;) {
      yield* pace;
      const page = yield* store.mixSongsPage(after, { genres: false });
      yield* runSteps(
        mapSteps(page, (song) => {
          songs.push(song);
        }),
        pace,
      );
      if (page.length === 0) break;
      after = page.at(-1)!.id;
    }
    const artists: { id: number; name: string }[] = [];
    after = 0;
    for (;;) {
      yield* pace;
      const page = yield* store.tasteArtistsPage(after);
      yield* runSteps(
        mapSteps(page, (artist) => {
          artists.push(artist);
        }),
        pace,
      );
      if (page.length === 0) break;
      after = page.at(-1)!.id;
    }
    return { songs, artists };
  });

/** ti's title/artist/path order restored, then mapped for picking. */
const tasteLibraryOf = ({ songs, artists }: TasteLibraryRows, revision: string, turn: Turn) =>
  Effect.gen(function* () {
    const sorted = yield* runSteps(sortSteps(songs, byTitleArtistPath), turn);
    // The mapper indexes unique artist ids; their insertion order is unobservable.
    const convert = yield* runSteps(magicLibraryMapperSteps(artists), turn);
    return yield* runSteps(mapSongs(sorted, convert, revision), turn);
  });

export const readTasteLibrary = (store: LibraryStore["Service"], turn: Turn) =>
  Effect.gen(function* () {
    const { revision, rows } = yield* tasteSnapshot(store, turn, (_, pace) =>
      tasteLibraryRows(store, pace),
    );
    return yield* tasteLibraryOf(rows, revision, turn);
  });

export const readTasteHistory = (store: LibraryStore["Service"], turn: Turn) =>
  Effect.gen(function* () {
    const plays: TasteHistory["plays"][number][] = [];
    let cursor: readonly [number, number] = [-Number.MAX_VALUE, 0];
    for (;;) {
      yield* turn;
      const page = yield* store.tastePlaysPage(cursor);
      yield* runSteps(
        mapSteps(page.rows, (play) => {
          plays.push(play);
        }),
        turn,
      );
      if (page.next === null) break;
      cursor = page.next;
    }
    const favorites: (TasteHistory["favorites"][number] & {
      readonly artists?: readonly string[];
    })[] = [];
    let after = 0;
    for (;;) {
      yield* turn;
      const page = yield* store.tasteFavoritesPage(after);
      yield* runSteps(
        mapSteps(page.rows, (star) => {
          favorites.push(star);
        }),
        turn,
      );
      if (page.next === null) break;
      after = page.next;
    }
    yield* turn;
    // After the Library's stars; each keeps its song's artists, which no Library song tells.
    for (const star of yield* store.tasteFavoritesWithoutFile) favorites.push(star);
    const downloads: TasteHistory["downloads"][number][] = [];
    after = 0;
    for (;;) {
      yield* turn;
      const page = yield* store.tasteDownloadsPage(after);
      yield* runSteps(
        mapSteps(page.rows, (download) => {
          downloads.push(download);
        }),
        turn,
      );
      if (page.next === null) break;
      after = page.next;
    }
    yield* turn;
    // A dislike keeps its song's artists, for a song neither the Library nor a play tells.
    const dislikes = (yield* store.listDislikes).map(({ key, dislikedAt, artists }) => ({
      trackId: key,
      dislikedAt,
      artists,
    }));
    return { plays, favorites, downloads, dislikes };
  });

/** What `readTasteHistory` reads: the history, each dislike with its song's artists as listed. */
type ReadTasteHistory = Effect.Success<ReturnType<typeof readTasteHistory>>;

/**
 * A streamed song as the profile weighs it, from its queue id, its artists and what the device
 * knows of its genre ([known], `LibraryStore.streamGenres`).
 */
export type StreamedTasteSong = (
  track: { readonly id: string; readonly artists: readonly string[] },
  known?: StreamGenres | null,
) => MagicSong;

/**
 * By its artists and its known genre: what a profile reads with no YT Music lookups at hand.
 */
const byArtists: StreamedTasteSong = (track, known) =>
  magicYtSong({ trackId: track.id, artists: track.artists }, () => null, known);

/** What the device knows of [videoIds]' genres; none when it can't be read. */
const knownStreamGenres = (store: LibraryStore["Service"], videoIds: readonly string[]) =>
  videoIds.length === 0
    ? Effect.succeed<ReadonlyMap<string, StreamGenres>>(new Map())
    : store
        .streamGenres(videoIds)
        .pipe(Effect.orElseSucceed((): ReadonlyMap<string, StreamGenres> => new Map()));

/** How many streamed songs one read gives the songs of. */
const STREAMED_PAGE = 128;

/**
 * The streamed songs [history]'s plays are, by queue id, as [streamedSong]
 * weighs them: each as its latest play had it (`streamedSongsByIds`), read
 * a page at a time on free turns. One the store has no song for is left out.
 * A disliked song no play tells is weighed by the artists its dislike keeps,
 * so a dislike counts for a song never played, or gone from the Library; a
 * favorite without a file by the artists its song credits.
 */
const readStreamedSongs = (
  store: LibraryStore["Service"],
  history: ReadTasteHistory,
  streamedSong: StreamedTasteSong,
  pace: Turn,
) =>
  Effect.gen(function* () {
    const videoIds = [
      ...new Set(
        history.plays.flatMap((play) => {
          const ref = parseTrackId(play.trackId);
          return ref?.kind === "yt" ? [ref.videoId] : [];
        }),
      ),
    ];
    const songs = new Map<string, MagicSong>();
    for (let start = 0; start < videoIds.length; start += STREAMED_PAGE) {
      yield* pace;
      const ids = videoIds.slice(start, start + STREAMED_PAGE);
      const page = yield* store.streamedSongsByIds(ids);
      const known = yield* knownStreamGenres(store, ids);
      for (const [videoId, song] of page) {
        const id = ytTrackId(videoId);
        songs.set(id, streamedSong({ id, artists: song.artists }, known.get(videoId)));
      }
    }
    const rest = [...history.favorites, ...history.dislikes].flatMap(({ trackId, artists }) => {
      const ref = parseTrackId(trackId);
      return artists === undefined || songs.has(trackId)
        ? []
        : [{ trackId, artists, videoId: ref?.kind === "yt" ? ref.videoId : null }];
    });
    for (let start = 0; start < rest.length; start += STREAMED_PAGE) {
      yield* pace;
      const slice = rest.slice(start, start + STREAMED_PAGE);
      const known = yield* knownStreamGenres(
        store,
        slice.flatMap(({ videoId }) => (videoId === null ? [] : [videoId])),
      );
      for (const { trackId, artists, videoId } of slice)
        if (!songs.has(trackId))
          songs.set(
            trackId,
            streamedSong({ id: trackId, artists }, videoId === null ? null : known.get(videoId)),
          );
    }
    return songs;
  });

/**
 * The same scores as ti, using an optional already-read Library snapshot when it's still
 * current; one read at another revision would mix versions, so the Library is read again
 * with the history instead.
 */
export const deriveTaste = (
  store: LibraryStore["Service"],
  turn: Turn,
  now: number,
  library?: TasteLibrary,
  snapshotTaken: (history: TasteHistory) => void = () => {},
  streamedSong: StreamedTasteSong = byArtists,
) =>
  Effect.gen(function* () {
    const { revision, rows } = yield* tasteSnapshot(store, turn, (at, pace) =>
      Effect.gen(function* () {
        const history = yield* readTasteHistory(store, pace);
        const streamed = yield* readStreamedSongs(store, history, streamedSong, pace);
        const own = library?.revision === at ? null : yield* tasteLibraryRows(store, pace);
        return { history, streamed, own };
      }),
    );
    snapshotTaken(rows.history);
    const input = rows.own === null ? library! : yield* tasteLibraryOf(rows.own, revision, turn);
    return yield* runSteps(
      tasteProfileSteps(rows.history, (id) => input.byId.get(id) ?? rows.streamed.get(id), now),
      turn,
    );
  });

/**
 * Derives cold taste against a recommendation's Library snapshot. Its songs
 * stay fixed for this batch; only taste history needs a private paged read.
 */
export const deriveTasteFromLibrary = (
  store: LibraryStore["Service"],
  turn: Turn,
  now: number,
  library: TasteLibraryRows,
  snapshotTaken: (history: TasteHistory) => void = () => {},
  streamedSong: StreamedTasteSong = byArtists,
) =>
  Effect.gen(function* () {
    const input = yield* tasteLibraryOf(library, "recommendation", turn);
    const {
      rows: { history, streamed },
    } = yield* tasteSnapshot(store, turn, (_, pace) =>
      Effect.gen(function* () {
        const read = yield* readTasteHistory(store, pace);
        return {
          history: read,
          streamed: yield* readStreamedSongs(store, read, streamedSong, pace),
        };
      }),
    );
    snapshotTaken(history);
    return yield* runSteps(
      tasteProfileSteps(history, (id) => input.byId.get(id) ?? streamed.get(id), now),
      turn,
    );
  });
