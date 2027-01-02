import type {
  FavoritePlays,
  BlackPlayerPlay,
  BlackPlayerTrack,
  ImportedPlays,
  MagicDiscovery,
  MagicDiscoveryAfter,
  PlayEvent,
  YtAlbumSong,
} from "@wave/core";
import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { importedPlays, saveImportedPlays, selectImportTracks } from "@wave/client/db/blackPlayer";
import {
  latestPlay,
  recordPlay,
  songPlayedBefore,
  artistPlayedBefore,
  updatePlay,
  endPlay,
  type RecordedPlay,
} from "@wave/client/db/playHistory";
import type { LibraryDatabase } from "@wave/client/db/database";
import { homeFollowRevision } from "@wave/client/db/homeFollowRevision";
import { removedPlaysAmong, removePlays, restorePlays } from "@wave/client/db/playRemovals";
import {
  latestListeningHistory,
  listeningHistory,
  listeningHistoryAround,
  listeningHistoryMonths,
  listeningHistoryPlays,
  newerListeningHistory,
  type ListeningHistoryCursor,
  type ListeningHistoryMonth,
  type ListeningHistoryPage,
  type ListeningHistoryRow,
} from "@wave/client/db/listeningHistory";
import { selectLatestCountedPlays, withStreamedPlays } from "@wave/client/db/favoritesList";
import { discoveryAfter } from "@wave/client/db/magicDiscoveries";
import { linkSongVideo } from "@wave/client/db/songs";
import type { LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

/** The Library store's plays: recording, removing and importing them, Listening History, and when favorites last played. */
export interface PlayStore {
  /** Whether [play]'s song had a counted play that started before it, however late it's read. */
  readonly songPlayedBefore: (
    play: Pick<PlayEvent, "trackId" | "startedAt">,
  ) => Effect.Effect<boolean, LibraryStoreError>;
  /** [play]'s first artist by key, and whether a song of theirs had a counted play before it. */
  readonly artistPlayedBefore: (
    play: Pick<PlayEvent, "trackId" | "startedAt">,
  ) => Effect.Effect<{ readonly key: string; readonly played: boolean } | null, LibraryStoreError>;
  /** What the listener did with a song a Magic Queue introduced, in the days after. */
  readonly discoveryAfter: (
    found: MagicDiscovery,
    chosen: ReadonlySet<number>,
  ) => Effect.Effect<MagicDiscoveryAfter | null, LibraryStoreError>;
  /**
   * Stores the video a search found on the song [songId], known only from its plays (#2472),
   * merging the song that video already has; resolves to the song it is now.
   */
  readonly linkSongVideo: (
    songId: number,
    videoId: string,
  ) => Effect.Effect<number, LibraryStoreError>;
  /** Every track with what a BlackPlayer stats import matches its rows by. */
  readonly importTracks: Effect.Effect<readonly BlackPlayerTrack<number>[], LibraryStoreError>;
  /** Each track's BlackPlayer plays already in the history, in no order. */
  readonly importedPlays: Effect.Effect<readonly ImportedPlays<number>[], LibraryStoreError>;
  /** Adds plays imported from BlackPlayer to the history: counted, and marked as imported. */
  readonly saveImportedPlays: (
    plays: readonly BlackPlayerPlay<number>[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /**
   * When each song last played, counted plays only, for Favorites' Last played (Core's
   * `FavoritePlays`). The history's part is kept between reads (#2406) and read again only
   * after a counted play ended, plays were removed, brought back, imported or written elsewhere
   * (`playsWrittenElsewhere`).
   */
  readonly favoritePlays: Effect.Effect<FavoritePlays, LibraryStoreError>;
  /**
   * `favoritePlays`' last result, or undefined before the first: what Favorites opens with,
   * in its first frame, while a fresh read is due.
   */
  readonly keptFavoritePlays: () => FavoritePlays | undefined;
  /**
   * Plays went into the history without the store (pulled from the Wave account):
   * `favoritePlays` reads the history again.
   */
  readonly playsWrittenElsewhere: Effect.Effect<void>;
  /**
   * Calls [listener] each time `favoritePlays` has to read the history again (a counted play
   * ended, plays were removed, imported, written elsewhere or moved between songs), so the read can run
   * ahead before Favorites opens; returns the stop.
   */
  readonly onCountedPlaysChanged: (listener: () => void) => () => void;
  /** Records a play as it starts (Core's `PlayEvent`); returns its id, to update it as it goes on. */
  readonly recordPlay: (
    play: PlayEvent,
    overlapping?: boolean,
    streamedSong?: YtAlbumSong,
  ) => Effect.Effect<number, LibraryStoreError>;
  /** Brings a recorded play up to date: listened time, how it ended (so far), counted. */
  readonly updatePlay: (id: number, play: PlayEvent) => Effect.Effect<void, LibraryStoreError>;
  /**
   * Records how a play ended; it no longer changes, so it can go to the Wave account. Returns
   * whether the owner removed it from Listening History while it went on.
   */
  readonly endPlay: (id: number, play: PlayEvent) => Effect.Effect<boolean, LibraryStoreError>;
  /**
   * Removes the plays [ids] from Listening History and every total and list over plays
   * (#2632), and returns those removed. `library/removedPlays.ts` also tells the screens.
   */
  readonly removePlays: (
    ids: readonly number[],
  ) => Effect.Effect<readonly number[], LibraryStoreError>;
  /** Brings the removed plays [ids] back as they were (Undo). */
  readonly restorePlays: (ids: readonly number[]) => Effect.Effect<void, LibraryStoreError>;
  /** Those of the plays [ids] that are removed now, for what learned from them. */
  readonly removedPlaysAmong: (
    ids: readonly number[],
  ) => Effect.Effect<readonly number[], LibraryStoreError>;
  /** The play recorded last, to pick back up when JS restarts while the player kept going. */
  readonly latestPlay: Effect.Effect<RecordedPlay | null, LibraryStoreError>;
  readonly latestListeningHistory: Effect.Effect<ListeningHistoryRow | null, LibraryStoreError>;
  /** Counted plays with saved display metadata, newest first, 50 per page. */
  readonly listeningHistory: (
    before?: ListeningHistoryCursor,
    query?: string,
  ) => Effect.Effect<ListeningHistoryPage, LibraryStoreError>;
  /** The 50 plays newer than [after], for history opened at a moment. */
  readonly newerListeningHistory: (
    after: ListeningHistoryCursor,
  ) => Effect.Effect<ListeningHistoryPage, LibraryStoreError>;
  /** History opened at a moment: the 50 plays around [playId], it in the middle. */
  readonly listeningHistoryAround: (
    playId: number,
  ) => Effect.Effect<ListeningHistoryPage, LibraryStoreError>;
  /** The months with plays in history, newest first, each with its latest play. */
  readonly listeningHistoryMonths: Effect.Effect<
    readonly ListeningHistoryMonth[],
    LibraryStoreError
  >;
  /** The plays [ids] history lists, for those an Undo brought back. */
  readonly listeningHistoryPlays: (
    ids: readonly number[],
  ) => Effect.Effect<readonly ListeningHistoryRow[], LibraryStoreError>;
  /** Changes after every committed listening write, including progress and each sync page. */
  readonly listeningHistoryVersion: Pick<ExternalStore<number>, "get" | "subscribe">;
  /**
   * Moves when a history write, or anything written before it, changed what Home's follow cards
   * are read from (`homeFollowRevision`, and the UTC day): a play's first count, not each save of it
   * (#3461).
   */
  readonly homeFollowVersion: Pick<ExternalStore<number>, "get" | "subscribe">;
  /**
   * The lowest play id the history writes since `listeningHistoryVersion` was [version] may
   * have changed (#1622): 0 when any may have (a sync, or a version too old to tell),
   * `Number.MAX_SAFE_INTEGER` when they only added plays after every play on record, null
   * when nothing was written.
   */
  readonly listeningHistoryChangedFrom: (version: number) => number | null;
}

/** What a write to the plays tells the rest of the store: one per store, passed to each subject that changes them. */
export const playChanges = (db: LibraryDatabase) => {
  const listeningHistoryVersion = makeExternalStore(0);
  const homeFollowVersion = makeExternalStore(0);
  const homeRevision = (): string | null => {
    try {
      const { listening, follows } = homeFollowRevision(db);
      // The UTC day too: a release is out at its UTC midnight (Core's `followFeed`).
      return `${listening}:${follows}:${new Date().toISOString().slice(0, 10)}`;
    } catch {
      return null;
    }
  };
  let homeReadAt = homeRevision();
  // The lowest play id each recent history write may have changed, by the version it made
  // (`listeningHistoryChangedFrom`, #1622); 0: any play.
  const historyChanges: { readonly version: number; readonly from: number }[] = [];
  const historyChanged = (from = 0) => {
    historyChanges.push({ version: listeningHistoryVersion.get() + 1, from });
    if (historyChanges.length > 64) historyChanges.shift();
    listeningHistoryVersion.update((value) => value + 1);
    const revision = homeRevision();
    // Unread, it may have changed.
    if (revision !== null && revision === homeReadAt) return;
    homeReadAt = revision;
    homeFollowVersion.update((value) => value + 1);
  };
  const listeningHistoryChangedFrom = (version: number): number | null => {
    if (version >= listeningHistoryVersion.get()) return null;
    if (historyChanges.length === 0 || historyChanges[0]!.version > version + 1) return 0;
    let from = Number.MAX_SAFE_INTEGER;
    for (const change of historyChanges)
      if (change.version > version) from = Math.min(from, change.from);
    return from;
  };
  // A counted play's end, a removal, an import and plays written elsewhere (a pull) move it on.
  let playsVersion = 0;
  const countedPlaysListeners = new Set<() => void>();
  const countedPlaysChanged = (): void => {
    playsVersion++;
    for (const listener of countedPlaysListeners) listener();
  };
  const countedPlaysVersion = () => playsVersion;
  return {
    listeningHistoryVersion,
    homeFollowVersion,
    listeningHistoryChangedFrom,
    historyChanged,
    countedPlaysChanged,
    countedPlaysVersion,
    countedPlaysListeners,
  };
};

export type PlayChanges = ReturnType<typeof playChanges>;

/** The plays' part of the Library store, over its shared reads and writes. */
export const playStore = (
  { db, attempt, writeAttempt }: LibraryStoreAccess,
  {
    listeningHistoryVersion,
    homeFollowVersion,
    listeningHistoryChangedFrom,
    historyChanged,
    countedPlaysChanged,
    countedPlaysVersion,
    countedPlaysListeners,
  }: PlayChanges,
): PlayStore => {
  /** A history write; [from]: the lowest play id it may change, from its result. */
  const historyWrite = <A>(operation: string, run: () => A, from: (result: A) => number) =>
    writeAttempt(operation, run).pipe(
      Effect.tap((result) => Effect.sync(() => historyChanged(from(result)))),
    );

  /** The lowest of the plays [ids]; past every play when there are none. */
  const lowestPlay = (ids: readonly number[]): number =>
    ids.reduce((lowest, id) => Math.min(lowest, id), Number.MAX_SAFE_INTEGER);

  // Favorites' Last played (#2406): the history's part of the last read, kept while
  // [countedPlaysVersion] stands.
  let countedPlays: { readonly version: number; readonly plays: FavoritePlays } | null = null;
  let lastFavoritePlays: FavoritePlays | undefined;
  const readFavoritePlays = Effect.suspend(() => {
    const version = countedPlaysVersion();
    const kept = countedPlays?.version === version ? countedPlays.plays : null;
    return Effect.map(
      kept === null
        ? attempt("read when favorites last played", (db) => {
            const counted = selectLatestCountedPlays(db);
            return { counted, plays: withStreamedPlays(db, counted) };
          })
        : attempt("read the favorites' downloaded songs", (db) => ({
            counted: kept,
            plays: withStreamedPlays(db, kept),
          })),
      ({ counted, plays }) => {
        // A play that ended while it read is left for the next read.
        if (version === countedPlaysVersion()) countedPlays = { version, plays: counted };
        lastFavoritePlays = plays;
        return plays;
      },
    );
  });

  return {
    listeningHistoryVersion,
    homeFollowVersion,
    listeningHistoryChangedFrom,
    songPlayedBefore: (play) =>
      attempt("read whether a song was played before", (db) => songPlayedBefore(db, play)),
    artistPlayedBefore: (play) =>
      attempt("read whether an artist was played before", (db) => artistPlayedBefore(db, play)),
    discoveryAfter: (found, chosen) =>
      attempt("read what came of a Magic Queue discovery", (db) =>
        discoveryAfter(db, found, chosen),
      ),

    linkSongVideo: (songId, videoId) =>
      writeAttempt("store the video a song's search found", () =>
        linkSongVideo(db, songId, videoId),
      ),

    importTracks: attempt("read the library's songs", (db) => selectImportTracks(db)),

    importedPlays: attempt("read the imported plays", (db) => importedPlays(db)),

    saveImportedPlays: (plays) =>
      // Imported plays are added after every play on record.
      historyWrite(
        "save the imported plays",
        () => saveImportedPlays(db, plays),
        () => Number.MAX_SAFE_INTEGER,
      ).pipe(Effect.tap(() => Effect.sync(countedPlaysChanged))),

    favoritePlays: readFavoritePlays,
    keptFavoritePlays: () => lastFavoritePlays,
    playsWrittenElsewhere: Effect.sync(countedPlaysChanged),
    onCountedPlaysChanged: (listener) => {
      countedPlaysListeners.add(listener);
      return () => countedPlaysListeners.delete(listener);
    },

    recordPlay: (play, overlapping, streamedSong) =>
      historyWrite(
        "record the play",
        () => recordPlay(db, play, overlapping, streamedSong),
        (id) => id,
      ),

    updatePlay: (id, play) =>
      historyWrite(
        "update the play",
        () => updatePlay(db, id, play),
        () => id,
      ),
    endPlay: (id, play) =>
      historyWrite(
        "end the play",
        () => endPlay(db, id, play),
        () => id,
      ).pipe(Effect.tap(() => Effect.sync(() => play.counted && countedPlaysChanged()))),
    removePlays: (ids) =>
      historyWrite("remove plays", () => removePlays(db, ids, Date.now()), lowestPlay).pipe(
        Effect.tap((plays) => Effect.sync(() => plays.length > 0 && countedPlaysChanged())),
      ),
    restorePlays: (ids) =>
      historyWrite(
        "bring removed plays back",
        () => restorePlays(db, ids, Date.now()),
        () => lowestPlay(ids),
      ).pipe(Effect.tap(() => Effect.sync(countedPlaysChanged))),
    removedPlaysAmong: (ids) =>
      attempt("read which plays are removed", (db) => removedPlaysAmong(db, ids)),
    latestListeningHistory: attempt("read the latest history song", (db) =>
      latestListeningHistory(db),
    ),
    latestPlay: attempt("read the latest play", (db) => latestPlay(db)),
    listeningHistory: (before, query) =>
      attempt("read listening history", (db) => listeningHistory(db, before, query)),
    newerListeningHistory: (after) =>
      attempt("read newer listening history", (db) => newerListeningHistory(db, after)),
    listeningHistoryAround: (playId) =>
      attempt("read listening history around a play", (db) => listeningHistoryAround(db, playId)),
    listeningHistoryMonths: attempt("read listening history's months", (db) =>
      listeningHistoryMonths(db),
    ),
    listeningHistoryPlays: (ids) =>
      attempt("read plays brought back", (db) => listeningHistoryPlays(db, ids)),
  };
};
