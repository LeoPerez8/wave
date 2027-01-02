/**
 * The Library store: one service, joined from a module per subject. An operation goes in its
 * subject's module (playlists: `playlistStore.ts`), its type and its code together, reading and
 * writing through the helpers of `libraryStoreAccess.ts`. This file only opens the database,
 * makes what the subjects share and joins them.
 */
import { Database as ClientDatabase, SqliteDriver, databaseLayer } from "@wave/client";
import { sqliteDriverLayer } from "./sqliteDriver.ts";
import { backfillRecordingTitles } from "@wave/client/db/matchingSong";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { creditSplits, relinkCreditsIfUnlinked } from "@wave/client/db/credits";
import { linkPlaylistItemSongs } from "@wave/client/db/playlistItemSongs";
import { linkSongs } from "@wave/client/db/songs";
import { keyRecordings } from "@wave/client/db/sync";
import { playlistStore, type PlaylistStore } from "./playlistStore.ts";
import { followStore, type FollowStore } from "./followStore.ts";
import { favoriteStore, type FavoriteStore } from "./favoriteStore.ts";
import { RUNNING_VERSION } from "../updates/runningVersion.ts";
import { playChanges, playStore, type PlayStore } from "./playStore.ts";
import { scanStore, type ScanStore } from "./scanStore.ts";
import { downloadStore, type DownloadStore } from "./downloadStore.ts";
import { accountStore, type AccountStore } from "./accountStore.ts";
import { lyricsStore, type LyricsStore } from "./lyricsStore.ts";
import { queueStore, type QueueStore } from "./queueStore.ts";
import { soundStore, type SoundStore } from "./soundStore.ts";
import { songDetailsStore, type SongDetailsStore } from "./songDetailsStore.ts";
import { artistPageStore, type ArtistPageStore } from "./artistPageStore.ts";
import { databaseStore, type DatabaseStore } from "./databaseStore.ts";
import { songStore, lastSongList, type SongStore } from "./songStore.ts";
import { collectionStore, type CollectionStore } from "./collectionStore.ts";
import { homeStore, type HomeStore } from "./homeStore.ts";
import { statsStore, type StatsStore } from "./statsStore.ts";
import { tasteStore, type TasteStore } from "./tasteStore.ts";
import { mixStore, type MixStore } from "./mixStore.ts";
import { graphStore, type GraphStore } from "./graphStore.ts";
import { opening } from "./libraryOpening.ts";
import { libraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

export { LibraryStoreError };

/** What the subjects' modules bring to the service. */
type SubjectStores = PlaylistStore &
  FollowStore &
  FavoriteStore &
  PlayStore &
  ScanStore &
  DownloadStore &
  AccountStore &
  LyricsStore &
  QueueStore &
  SoundStore &
  SongDetailsStore &
  ArtistPageStore &
  DatabaseStore &
  SongStore &
  CollectionStore &
  HomeStore &
  StatsStore &
  TasteStore &
  MixStore &
  GraphStore;

export class LibraryStore extends Context.Service<LibraryStore, SubjectStores>()(
  "@wave/mobile/library/LibraryStore",
) {}

const make = Effect.gen(function* () {
  const db = yield* ClientDatabase;
  // The driver opened it and the client set it up and migrated it (`libraryOpening.ts`).
  opening.mark("set up and migrate");
  // Library reads leave the JS thread on the read connections (#1348).
  const { reads, initializeReleaseAnswers } = yield* SqliteDriver;
  // Release-answer migration is cache upkeep. Keep it off Library construction so a KV or
  // SQLite migration failure cannot prevent the Library from starting; a failure retries next launch.
  if (reads !== undefined) initializeReleaseAnswers?.(db, reads);
  const access = libraryStoreAccess(db, reads);
  // The Library's credits and their splitter, kept between saves.
  const splits = creditSplits(undefined, RUNNING_VERSION ?? "");
  // After the upgrade that brought credits in, the Library is re-filed under each credited
  // artist from the tags already stored (no rescan); after the one that brought Wave accounts
  // in, every song (and its plays) gets its recording key and its titles. All three stay in the
  // opening: matching a song and recovering downloads read them, and once done they cost under
  // 3 ms together (the first title pass after its update is the one slow run).
  yield* Effect.try({
    try: () => relinkCreditsIfUnlinked(db, splits),
    catch: (cause) => new LibraryStoreError({ operation: "split artist credits", cause }),
  });
  opening.mark("credits");
  yield* Effect.try({
    try: () => keyRecordings(db),
    catch: (cause) => new LibraryStoreError({ operation: "key the Library's songs", cause }),
  });
  opening.mark("recording keys");
  // Every file and play has its song (#2468): the migration links them all, and this links
  // whatever a write left without one: a pass over the files and an indexed read otherwise.
  // A pull's plays left unlinked (the app closed before its sync linked them) link in one
  // commit, not one per statement.
  yield* Effect.try({
    try: () => db.transaction((tx) => linkSongs(tx)),
    catch: (cause) => new LibraryStoreError({ operation: "link the Library's songs", cause }),
  });
  opening.mark("songs' links");
  // Every playlist item has its song (#2475): triggers link most as they're written, and this
  // links the rest (a video or listed song no song had yet), an indexed read once each has one.
  // One commit: closed half way, all of them are left for the next start, in the same runs.
  yield* Effect.try({
    try: () => db.transaction((tx) => linkPlaylistItemSongs(tx)),
    catch: (cause) => new LibraryStoreError({ operation: "link playlist items' songs", cause }),
  });
  opening.mark("playlist items' links");
  yield* Effect.tryPromise({
    try: () =>
      backfillRecordingTitles(db, (wait) => opening.givingUpThread("recording titles", wait)),
    catch: (cause) => new LibraryStoreError({ operation: "key recording titles", cause }),
  });
  opening.mark("recording titles");
  opening.end();

  const changes = playChanges(db);
  const songList = lastSongList();

  return LibraryStore.of({
    ...playlistStore(access),
    ...followStore(access),
    ...favoriteStore(access),
    ...playStore(access, changes),
    ...scanStore(access, splits),
    ...downloadStore(access, { splits, countedPlaysChanged: changes.countedPlaysChanged }),
    ...accountStore(access, { splits, historyChanged: changes.historyChanged }),
    ...lyricsStore(access),
    ...queueStore(access),
    ...soundStore(access),
    ...songDetailsStore(access),
    ...artistPageStore(access),
    ...databaseStore(access),
    ...songStore(access, songList),
    ...collectionStore(access),
    ...homeStore(access),
    ...statsStore(access),
    ...tasteStore(access),
    ...mixStore(access, songList),
    ...graphStore(access),
  });
});

export const layer = Layer.effect(LibraryStore, make).pipe(
  Layer.provide(databaseLayer),
  Layer.provide(sqliteDriverLayer),
);
