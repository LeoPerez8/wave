import type {
  LibraryDatabase,
  PlaylistAddResult,
  PlaylistDetail,
  PlaylistEntryRow,
  PlaylistRow,
  StoredTimelineSong,
} from "@wave/client";
import {
  createPlaylistFromTimelineVersion,
  hidePlaylistTimelineAction,
  recoverPlaylistTimelineSongs,
  selectPlaylistTimelineRecords,
  selectCurrentPlaylistTimelineSongs,
  selectPlaylistTimelineOpening,
  selectPlaylistTimelineVersion,
  selectHiddenPlaylistTimelineActions,
  selectPlaylistTimelinePlaybackEntries,
  unhidePlaylistTimelineAction,
  type StoredTimelineRecord,
  type StoredTimelineVersion,
} from "@wave/client";
import { eq } from "drizzle-orm";
import * as schema from "@wave/client/db/schema";
import { keyPlaylistMatchTitles, playlistEntriesKeyed } from "@wave/client/db/playlistMatchTitles";
import {
  type RecommendationEntryCursor,
  recommendationFlagsPage,
  recommendationFavoritesWithoutFilePage,
  recommendationEntriesPage,
  recommendationFeedbackPage,
} from "@wave/client/db/recommendationPages";
import {
  acceptPlaylistRecommendation,
  dismissPlaylistRecommendation,
  selectPlaylistRecommendationInput,
  type PlaylistRecommendationInput,
} from "@wave/client/db/playlistRecommendations";
import {
  type PlaylistPlays,
  type PlaylistSong,
  type PlaylistPresence,
  type TryAgainAnswered,
  type UnsearchedSong,
  type YtAlbumSong,
  type EntrySwapWrite,
  type OriginalSearch,
  type PlaylistRecommendationSlot,
} from "@wave/core";
import * as Effect from "effect/Effect";
import type { RowPage } from "@wave/client/db/database";
import { shuffleAdders } from "@wave/client/db/shuffleAdders";
import {
  removePlaylistImage,
  restorePlaylistImage,
  selectPlaylistImageOriginal,
  setPlaylistImage,
  takeDeletedPlaylistImages,
  takeRemovedPlaylistImages,
  type PlaylistImageFiles,
  type PlaylistImageOriginal,
} from "@wave/client/db/playlistImages";
import {
  confirmHeldDeletes,
  deletePlaylists,
  undoPlaylistsDeletion,
  type PlaylistsDeletion,
} from "@wave/client/db/playlistDeletion";
import {
  addToPlaylist,
  selectPlaylistPresence,
  createPlaylist,
  movePlaylistItem,
  removePlaylistItems,
  undoPlaylistAdd,
  restorePlaylistItems,
  restoreRemovedPlaylistItem,
  type PlaylistRemoval,
  renamePlaylist,
  replacePlaylistSongs,
  undoPlaylistReplacements,
  type PlaylistReplacement,
  selectInPlaylists,
  finishPlaylistOpening,
  playlistDetailFromSummary,
  playlistOpeningSteps,
  readPlaylistOpening,
  selectPlaylistEntries,
  selectPlaylistRemovals,
  selectPlaylistMenuFacts,
  type PlaylistMenuFactsRow,
  selectPlaylistsMenuFacts,
  type OpenedPlaylist,
  type PlaylistOpening,
  forgetUnlinkedSongs,
  linkChangedPlaylistEntries,
  linkedFilesStand,
  markPlaylistsLinked,
  notePlaylistLinkStart,
  selectPlaylistEntriesRevision,
  selectPlaylistLinkScope,
  selectUnlinkedSongs,
  selectPlaylistRevisions,
  selectPlaylistsWithTracks,
  selectPlaylistLinkRevisions,
  linkPlaylistEntries,
  playlistLinkSteps,
  readPlaylistLinks,
  readPlaylistLinksIn,
  writePlaylistLinks,
  selectPlaylistEntrySongs,
  selectPlaylistEntryVideoIdsPage,
  playlistEntryVideoIdRows,
  selectPlaylistSeedDraw,
  selectPlaylistSeedsAmong,
  type PlaylistSeedDraw,
  selectPlaylists,
  selectPlaylistPlays,
  selectPlaylistsLastPlayed,
  selectTrackPaths,
  selectUnsearchedEntries,
  settleTryAgain,
  settleUnsearchedEntries,
  type PlaylistUnsearched,
  type UnsearchedEntriesSettled,
} from "@wave/client/db/playlists";
import {
  keepOriginalSearch,
  selectEntrySwaps,
  selectLibraryVideos,
  selectOriginalSearches,
  selectVideoEntries,
  swapEntries,
  undoEntrySwapWrite,
  type EntrySwapsWritten,
  type LibraryVideo,
  type ListedEntrySwap,
  type VideoEntry,
} from "@wave/client/db/videoOriginals";
import {
  markEntriesVideoGone,
  playlistHealthSteps,
  replaceGoneEntry,
  searchEntriesAgain,
  selectPlaylistCountMarks,
  selectPlaylistHealthRows,
  selectPlaylistsHolding,
  unmarkEntriesVideoGone,
  type PlaylistHealthPart,
  type PlaylistHealthWritten,
} from "@wave/client/db/playlistHealth";
import { uniqueVideosSteps, type VideoPage } from "@wave/client/db/videoPages";
import { type TrackScope } from "@wave/client/db/tracks";
import {
  LIBRARY_READ_REPLAY,
  type LibraryStoreAccess,
  LibraryStoreError,
} from "./libraryStoreAccess.ts";

interface PlaylistCoverage {
  readonly incomplete?: true;
  readonly omittedKeys?: readonly string[];
}

export type PlaylistRead = PlaylistDetail & PlaylistCoverage;

type Opening = OpenedPlaylist & PlaylistCoverage;

// The Library query reads every live occurrence, but mapping skips unreadable songs
// and missing tracks. Their absence from the display alone cannot confirm a removal.
function* openEntries(read: PlaylistOpening): Generator<void, Opening | null> {
  const opened = yield* playlistOpeningSteps(read);
  if (!read || !opened) return opened;
  if (read.scope !== "library") return { ...opened, incomplete: true };
  if (opened.items.length === read.items.length) return opened;

  // Mapping preserves occurrence order. Only a read with gaps needs this comparison.
  const omittedKeys: string[] = [];
  let mapped = 0;
  for (const { itemId } of read.items) {
    if (opened.items[mapped]?.itemId === itemId) mapped++;
    else omittedKeys.push(String(itemId));
    if ((mapped + omittedKeys.length) % 32 === 0) yield;
  }
  return { ...opened, omittedKeys };
}

/** The Library store's playlists: what they hold, their links to the Library, health, swaps and suggestions. */
export interface PlaylistStore {
  readonly playlistTimeline: (
    id: number,
  ) => Effect.Effect<readonly StoredTimelineRecord[], LibraryStoreError>;
  readonly currentPlaylistTimelineSongs: (
    id: number,
  ) => Effect.Effect<readonly StoredTimelineSong[], LibraryStoreError>;
  readonly playlistTimelineOpening: PlaylistStore["playlistTimeline"];
  readonly playlistTimelineVersion: (
    id: number,
    actionId: string,
    side: "before" | "after",
  ) => Effect.Effect<StoredTimelineVersion | undefined, LibraryStoreError>;
  readonly hiddenPlaylistTimelineActions: (
    playlistId: number,
    accountId: string,
  ) => Effect.Effect<readonly string[], LibraryStoreError>;
  readonly hidePlaylistTimelineAction: (
    playlistId: number,
    actionId: string,
    accountId: string,
  ) => Effect.Effect<void, LibraryStoreError>;
  readonly unhidePlaylistTimelineAction: (
    playlistId: number,
    actionId: string,
    accountId: string,
  ) => Effect.Effect<void, LibraryStoreError>;
  readonly recoverPlaylistTimelineSongs: (
    playlistId: number,
    actionId: string,
    side: "before" | "after",
    selectedIds: readonly string[],
    expectedIds: readonly string[],
  ) => Effect.Effect<boolean, LibraryStoreError>;
  readonly createPlaylistFromTimelineVersion: (
    playlistId: number,
    actionId: string,
    side: "before" | "after",
    name: string,
  ) => Effect.Effect<PlaylistAddResult, LibraryStoreError>;
  readonly playlistTimelineVersionEntries: (
    playlistId: number,
    actionId: string,
    side: "before" | "after",
  ) => Effect.Effect<readonly PlaylistEntryRow[], LibraryStoreError>;
  /**
   * Turns playlists' YT Music entries the Library now has into its songs, in
   * the same place, as matching them all against the whole Library would; a scan
   * runs it once when it ends. It reads only what changed since the last one: the
   * playlists whose entries moved and the songs saved meanwhile (#3459), or everything
   * the first time in this [release] of Wave. Keeps the
   * entries' revision it left (`playlistLinkRevisions`). Returns how many entries it changed.
   */
  readonly linkPlaylistEntries: (
    release: string | null,
  ) => Effect.Effect<number, LibraryStoreError>;
  /**
   * `linkPlaylistEntries` for just-downloaded Tracks [trackIds] (`saveBatch` with
   * `linkEntries: false` first): entries read and matched off the JS thread, then one short
   * write. Returns how many entries it changed.
   */
  readonly linkDownloadedEntries: (
    trackIds: readonly number[],
  ) => Effect.Effect<number, LibraryStoreError>;
  /**
   * Whether every playlist entry has its match title (#1661): a download's save then links in
   * its transaction, reading only its songs' entries; until then `linkDownloadedEntries`.
   */
  readonly playlistEntriesKeyed: Effect.Effect<boolean, LibraryStoreError>;
  /**
   * Playlists' entries' revision, which rises whenever they're written, and the one the last
   * `linkPlaylistEntries` left (null before any, or while a song saved since waits for one):
   * whether a link has anything new to see.
   */
  readonly playlistLinkRevisions: Effect.Effect<
    { readonly entries: number; readonly linked: number | null },
    LibraryStoreError
  >;
  /** Legacy complete input, retained for explicit desktop probes; production uses deferred pages. */
  readonly playlistRecommendationInput: (
    id: number,
  ) => Effect.Effect<PlaylistRecommendationInput, LibraryStoreError>;
  readonly recommendationFlagsPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof recommendationFlagsPage>, LibraryStoreError>;
  readonly recommendationFavoritesWithoutFilePage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof recommendationFavoritesWithoutFilePage>, LibraryStoreError>;
  readonly recommendationEntriesPage: (
    id: number,
    after: RecommendationEntryCursor,
    includeTracks?: boolean,
  ) => Effect.Effect<ReturnType<typeof recommendationEntriesPage>, LibraryStoreError>;
  readonly recommendationFeedbackPage: (
    id: number,
    after: string | null,
  ) => Effect.Effect<ReturnType<typeof recommendationFeedbackPage>, LibraryStoreError>;
  readonly dismissPlaylistRecommendation: (
    id: number,
    offer: PlaylistRecommendationSlot,
  ) => Effect.Effect<boolean, LibraryStoreError>;
  readonly acceptPlaylistRecommendation: (
    id: number,
    offer: PlaylistRecommendationSlot,
  ) => Effect.Effect<boolean, LibraryStoreError>;
  /** Every search for a music video's original the index keeps, by video id. */
  readonly originalSearches: Effect.Effect<ReadonlyMap<string, OriginalSearch>, LibraryStoreError>;
  /** Keeps what the search for [videoId]'s original found at [at] (null: a miss). */
  readonly keepOriginalSearch: (
    videoId: string,
    at: number,
    found: YtAlbumSong | null,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** The live entries of live playlists holding a music video, as the swap reads them. */
  readonly listVideoEntries: Effect.Effect<readonly VideoEntry[], LibraryStoreError>;
  /** The Library files that are a music video (recorded or inferred). */
  readonly listLibraryVideos: Effect.Effect<readonly LibraryVideo[], LibraryStoreError>;
  /** Swaps the entries [writes] (Core's `entrySwapsDue`) for their original, stamped to sync. */
  readonly swapEntries: (
    writes: readonly EntrySwapWrite[],
  ) => Effect.Effect<EntrySwapsWritten, LibraryStoreError>;
  /** The entries swapped on their own that still hold their original: Swapped for You. */
  readonly listEntrySwaps: Effect.Effect<readonly ListedEntrySwap[], LibraryStoreError>;
  /** Undo: the entry [syncId] holds [ytSong] (Core's `undoEntrySwap`), stamped to sync. */
  readonly undoEntrySwap: (
    syncId: string,
    ytSong: string,
  ) => Effect.Effect<EntrySwapsWritten, LibraryStoreError>;
  /** Every live playlist's name and entries' revision: which changed since they were counted. */
  readonly playlistCountMarks: Effect.Effect<
    ReturnType<typeof selectPlaylistCountMarks>,
    LibraryStoreError
  >;
  /** The playlists holding one of the Library's [trackIds] (null: any Library song). */
  readonly playlistsHolding: (
    trackIds: readonly number[] | null,
  ) => Effect.Effect<readonly number[], LibraryStoreError>;
  /**
   * The playlists [playlistIds] as Library Health's Playlists section counts them, in steps;
   * [marked]: only their entries whose video is marked gone.
   */
  readonly countPlaylists: (
    playlistIds: readonly number[],
    options?: { readonly marked?: boolean },
  ) => Effect.Effect<readonly PlaylistHealthPart[], LibraryStoreError>;
  /** YouTube said [videoId] is gone: the entries holding it are marked so, stamped to sync. */
  readonly markVideoGone: (
    videoId: string,
  ) => Effect.Effect<PlaylistHealthWritten, LibraryStoreError>;
  /** [videoId] played after all: the entries holding it lose the gone mark. */
  readonly unmarkVideoGone: (
    videoId: string,
  ) => Effect.Effect<PlaylistHealthWritten, LibraryStoreError>;
  /** Search Again: the entries [itemIds] an import couldn't find are unsearched again. */
  readonly searchEntriesAgain: (
    itemIds: readonly number[],
  ) => Effect.Effect<PlaylistHealthWritten, LibraryStoreError>;
  /** Find: the entry [itemId], still holding [from], holds [song] in its place. */
  readonly replaceGoneEntry: (
    itemId: number,
    from: string,
    song: YtAlbumSong,
  ) => Effect.Effect<PlaylistHealthWritten, LibraryStoreError>;
  /**
   * [page] of a playlist's entries, in playlist order, for Auto: its YT
   * Music entries and its Library songs with a file.
   */
  readonly listPlaylistEntriesPage: (
    id: number,
    page: RowPage,
  ) => Effect.Effect<readonly PlaylistEntryRow[], LibraryStoreError>;
  /** Whether any of these songs is in a playlist (the Delete confirmation says they stay there). */
  readonly inPlaylists: (trackIds: readonly number[]) => Effect.Effect<boolean, LibraryStoreError>;
  /**
   * A page of the video ids of the playlists' YT Music entries, none the
   * Library has as a file, without decoding a song, for the same grid. Start
   * after 0; [next] is null past the last.
   */
  readonly playlistEntryVideoIdsPage: (
    after: number,
  ) => Effect.Effect<VideoPage<number>, LibraryStoreError>;
  /** Every page of `playlistEntryVideoIdsPage` in one read, each video once (#1351). */
  readonly playlistEntryVideoIds: Effect.Effect<readonly string[], LibraryStoreError>;
  /** Which of [videoIds] `playlistEntryVideoIds` holds, each once: the hits only (#1583). */
  readonly playlistSeedsAmong: (
    videoIds: readonly string[],
  ) => Effect.Effect<readonly string[], LibraryStoreError>;
  /**
   * Up to [count] of `playlistEntryVideoIds` other than [leftOut], drawn at
   * random in SQL, each as likely, with how many there are less [leftOut]:
   * the pool never comes into JavaScript (#1583).
   */
  readonly playlistSeedDraw: (
    count: number,
    leftOut: readonly string[],
  ) => Effect.Effect<PlaylistSeedDraw, LibraryStoreError>;
  /** The YT Music songs the playlists hold as these video ids, one per video, in no particular order. */
  readonly playlistEntrySongs: (
    videoIds: readonly string[],
  ) => Effect.Effect<readonly YtAlbumSong[], LibraryStoreError>;
  /**
   * Who added each of the playlist items among [itemIds], by item id (those with a recorded
   * adder): the members Even Shuffle has take turns in a collaborative playlist.
   */
  readonly shuffleAdders: (
    itemIds: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, string>, LibraryStoreError>;
  /** The playlists with an entry of one of these files, or of its song. */
  readonly playlistsWithTracks: (
    trackIds: readonly number[],
  ) => Effect.Effect<readonly number[], LibraryStoreError>;
  /** Each playlist's revision, by id: it moves with every write to its entries. */
  readonly playlistRevisions: Effect.Effect<ReadonlyMap<number, number>, LibraryStoreError>;
  /** Every playlist by name, with its mosaic. */
  readonly listPlaylists: Effect.Effect<readonly PlaylistRow[], LibraryStoreError>;
  /** When a song last played from each playlist, by playlist id (never played: absent). */
  readonly playlistsLastPlayed: Effect.Effect<ReadonlyMap<number, number>, LibraryStoreError>;
  /**
   * Each playlist's counted plays, those of the 14 days up to [now] apart
   * (never played: absent), for Core's `fromYourLibrary`.
   */
  readonly playlistPlays: (
    now: number,
  ) => Effect.Effect<readonly PlaylistPlays[], LibraryStoreError>;
  /** Every playlist's unsearched songs, top to bottom, for the background fill. */
  readonly unsearchedEntries: Effect.Effect<readonly PlaylistUnsearched[], LibraryStoreError>;
  /** Manually removed songs still absent from this playlist. */
  readonly playlistRemovals: (
    id: number,
  ) => Effect.Effect<
    readonly (PlaylistEntryRow & { readonly removedAt: number; readonly syncId: string })[],
    LibraryStoreError
  >;
  /** What a playlist's menu opens from (#1644): whether it has anything to download. */
  readonly playlistMenuFacts: (
    id: number,
  ) => Effect.Effect<PlaylistMenuFactsRow, LibraryStoreError>;
  /** Every playlist's menu facts (#2252): only playlists with downloads. */
  readonly playlistsMenuFacts: Effect.Effect<
    ReadonlyMap<number, PlaylistMenuFactsRow>,
    LibraryStoreError
  >;
  readonly getPlaylist: (
    id: number,
    scope?: TrackScope,
  ) => Effect.Effect<PlaylistRead | null, LibraryStoreError>;
  /**
   * Creates a playlist holding [songs], Library tracks and YT Music songs in
   * the order given (Core's `checkPlaylistName` must accept the name, or it
   * fails).
   */
  readonly createPlaylist: (
    name: string,
    songs: readonly PlaylistSong[],
  ) => Effect.Effect<PlaylistAddResult, LibraryStoreError>;
  readonly renamePlaylist: (id: number, name: string) => Effect.Effect<void, LibraryStoreError>;
  /** Deletes playlists together, a collaborative one's delete held; what Undo needs comes back. */
  readonly deletePlaylists: (
    ids: readonly number[],
  ) => Effect.Effect<PlaylistsDeletion, LibraryStoreError>;
  /** Undo of a delete. */
  readonly undoPlaylistsDeletion: (
    deletion: PlaylistsDeletion,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Confirms the held deletes but those of [undoable]; returns the playlists they were of. */
  readonly confirmHeldDeletes: (
    undoable: ReadonlySet<number>,
  ) => Effect.Effect<readonly number[], LibraryStoreError>;
  /**
   * Gives a playlist its own image (it stays on this phone); returns the
   * files nothing shows or keeps any more: its old image's (but an original
   * [files] keeps), or [files] when it's gone.
   */
  readonly setPlaylistImage: (
    id: number,
    files: PlaylistImageFiles,
  ) => Effect.Effect<readonly string[], LibraryStoreError>;
  /** The original photo and last framing Adjust Image reframes; null without an image. */
  readonly playlistImageOriginal: (
    id: number,
  ) => Effect.Effect<PlaylistImageOriginal | null, LibraryStoreError>;
  /** Brings a playlist's mosaic back; returns the removal, for its Undo (null: it had no image). */
  readonly removePlaylistImage: (id: number) => Effect.Effect<number | null, LibraryStoreError>;
  /** Undo of the removal [removal], unless the playlist has another image or is gone. */
  readonly restorePlaylistImage: (removal: number) => Effect.Effect<void, LibraryStoreError>;
  /** The removed images' files, returned once to delete, but those of the removals [undoable]. */
  readonly takeRemovedPlaylistImages: (
    undoable: ReadonlySet<number>,
  ) => Effect.Effect<readonly string[], LibraryStoreError>;
  /** Deleted playlists' image files, returned once to delete, but those of [undoable]. */
  readonly takeDeletedPlaylistImages: (
    undoable: ReadonlySet<number>,
  ) => Effect.Effect<readonly string[], LibraryStoreError>;
  /** How many of [songs] each playlist already holds (Core's `playlistPresence`). */
  readonly playlistPresence: (
    songs: readonly PlaylistSong[],
  ) => Effect.Effect<ReadonlyMap<number, PlaylistPresence>, LibraryStoreError>;
  /** Appends the songs the playlist doesn't have yet (Core's `planPlaylistSongs`). */
  readonly addToPlaylist: (
    id: number,
    songs: readonly PlaylistSong[],
  ) => Effect.Effect<PlaylistAddResult, LibraryStoreError>;
  /** Moves an item to [toIndex] (0-based) in its playlist. */
  readonly movePlaylistItem: (
    playlistId: number,
    itemId: number,
    toIndex: number,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Removes these entries from the playlist (other copies of the same songs stay). */
  readonly removePlaylistItems: (
    playlistId: number,
    itemIds: readonly number[],
  ) => Effect.Effect<PlaylistRemoval, LibraryStoreError>;
  /** Undo of an add: the entries [itemIds] it made leave the playlist, without recording removals. */
  readonly undoPlaylistAdd: (
    playlistId: number,
    itemIds: readonly number[],
  ) => Effect.Effect<void, LibraryStoreError>;
  readonly restoreRemovedPlaylistItem: (
    playlistId: number,
    itemId: number,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Undo a removal, keeping the original entries and their order. */
  readonly restorePlaylistItems: (
    removal: PlaylistRemoval,
  ) => Effect.Effect<void, LibraryStoreError>;
  /**
   * Settles what Try Again found of the playlist's unavailable entries: each
   * found becomes its YT Music song in its place (Core's `tryAgainSettles`).
   * Returns how many were found and how many searches failed.
   */
  readonly settleTryAgain: (
    playlistId: number,
    answered: readonly TryAgainAnswered<YtAlbumSong>[],
  ) => Effect.Effect<{ readonly found: number; readonly failed: number }, LibraryStoreError>;
  /**
   * Settles the unsearched song [song] as [becomes] (found, a YT Music
   * song; not found, unavailable) in every playlist holding it (Core's
   * `unsearchedSettles`).
   */
  readonly settleUnsearched: (
    song: UnsearchedSong,
    becomes: PlaylistSong,
  ) => Effect.Effect<UnsearchedEntriesSettled, LibraryStoreError>;
  /** Makes the playlist hold exactly [songs], in that order (an import's Replace). */
  readonly replacePlaylistSongs: (
    playlistId: number,
    songs: readonly PlaylistSong[],
  ) => Effect.Effect<PlaylistReplacement, LibraryStoreError>;
  /** Undo of one import's replaces, given in the order they were made. */
  readonly undoPlaylistReplacements: (
    replacements: readonly PlaylistReplacement[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Every track's id and file path, for matching an imported playlist's entries. */
  readonly trackPaths: Effect.Effect<
    readonly { readonly id: number; readonly path: string }[],
    LibraryStoreError
  >;
  /**
   * Keys the playlist entries from before match titles (#1661) in slices, taking [turn] between
   * them; until then a download's link reads the entries not keyed yet as well.
   */
  readonly keyPlaylistMatchTitles: (
    turn: () => Promise<void>,
  ) => Effect.Effect<void, LibraryStoreError>;
}

const timelinePlaylist = (db: LibraryDatabase, playlistId: number) =>
  db
    .select({ syncId: schema.playlists.syncId })
    .from(schema.playlists)
    .where(eq(schema.playlists.id, playlistId))
    .get();

/** How often a scan's link reads while playlists keep changing under it. */
const LINK_TRIES = 3;

/** The playlists' part of the Library store, over its shared reads and writes. */
export const playlistStore = ({
  db,
  attempt,
  attemptStepped,
  finishSnapshot,
  keptReads,
  writeAttempt,
}: LibraryStoreAccess): PlaylistStore => {
  const playlistOpeningRead = keptReads(
    ({ id, scope }: { readonly id: number; readonly scope: TrackScope | undefined }) =>
      `${id}:${scope}`,
    ({ id, scope }) =>
      (db) =>
        readPlaylistOpening(db, id, scope),
  );
  const finishOpening = (opened: Opening | null) => {
    const operation = "open the playlist";
    const rows = (result: PlaylistRead | null) => (result === null ? 0 : 1 + result.items.length);
    const covered = (detail: PlaylistDetail | null): PlaylistRead | null => {
      if (!detail || !opened) return detail;
      if (opened.incomplete) return { ...detail, incomplete: true };
      return opened.omittedKeys ? { ...detail, omittedKeys: opened.omittedKeys } : detail;
    };
    // Only newly counted totals need a revision check and possible SQL reconciliation.
    if (opened?.totals !== undefined)
      return attempt(operation, (db) => covered(finishPlaylistOpening(db, opened)), rows);
    return finishSnapshot(
      operation,
      () =>
        opened === null
          ? null
          : covered(playlistDetailFromSummary(opened.row, opened.items, opened.snapshot)),
      rows,
    );
  };

  return {
    playlistTimeline: (id) =>
      attempt("read playlist timeline", (db) => selectPlaylistTimelineRecords(db, id)),
    currentPlaylistTimelineSongs: (id) =>
      attempt("read current playlist timeline songs", (db) =>
        selectCurrentPlaylistTimelineSongs(db, id),
      ),
    // Warm only the latest batches for the menu, never the entire history.
    playlistTimelineOpening: (id) =>
      attempt("read latest playlist changes", (db) => selectPlaylistTimelineOpening(db, id)),
    playlistTimelineVersion: (id, actionId, side) =>
      attempt("read playlist timeline version", (db) =>
        selectPlaylistTimelineVersion(db, id, actionId, side),
      ),
    playlistTimelineVersionEntries: (playlistId, actionId, side) =>
      attempt("read playlist timeline playback entries", (db) => {
        const version = selectPlaylistTimelineVersion(db, playlistId, actionId, side);
        return version === undefined
          ? []
          : selectPlaylistTimelinePlaybackEntries(db, playlistId, version.songs);
      }),
    hiddenPlaylistTimelineActions: (playlistId, accountId) =>
      attempt("read hidden playlist timeline actions", (db) => {
        const playlist = timelinePlaylist(db, playlistId);
        return playlist === undefined
          ? []
          : selectHiddenPlaylistTimelineActions(db, playlist.syncId, accountId);
      }),
    hidePlaylistTimelineAction: (playlistId, actionId, accountId) =>
      writeAttempt("hide playlist timeline action", () => {
        const playlist = timelinePlaylist(db, playlistId);
        if (playlist === undefined) throw new Error("Playlist no longer exists");
        hidePlaylistTimelineAction(db, playlist.syncId, actionId, accountId, Date.now());
      }),
    unhidePlaylistTimelineAction: (playlistId, actionId, accountId) =>
      writeAttempt("show playlist timeline action", () => {
        const playlist = timelinePlaylist(db, playlistId);
        if (playlist === undefined) throw new Error("Playlist no longer exists");
        unhidePlaylistTimelineAction(db, playlist.syncId, actionId, accountId);
      }),
    recoverPlaylistTimelineSongs: (playlistId, actionId, side, selectedIds, expectedIds) =>
      writeAttempt("recover playlist timeline songs", () =>
        recoverPlaylistTimelineSongs(
          db,
          playlistId,
          actionId,
          side,
          selectedIds,
          expectedIds,
          Date.now(),
        ),
      ),
    createPlaylistFromTimelineVersion: (playlistId, actionId, side, name) =>
      writeAttempt("save playlist timeline copy", () =>
        createPlaylistFromTimelineVersion(db, playlistId, actionId, side, name, Date.now()),
      ),
    // A scan's link reads what changed since the last one (#3459) off the JS thread and matches in
    // steps. When playlists' entries changed in between (#1436) or a song it links to lost its
    // file, it reads again; still changing, its write links on the thread what changed, or leaves
    // a whole link (a release's first) to the next scan, due as it keeps no revision. It keeps the
    // revisions it left, so a later process's scan that changed nothing doesn't link (#1529). A
    // song saved in between stays for the next link.
    linkPlaylistEntries: (release) =>
      Effect.gen(function* () {
        yield* writeAttempt("start linking playlist entries", () => notePlaylistLinkStart(db));
        for (let tries = LINK_TRIES; ; tries--) {
          const { revision, scope } = yield* attempt(
            "read what changed since the last link",
            (db) => ({
              revision: selectPlaylistEntriesRevision(db),
              scope: selectPlaylistLinkScope(db, release),
            }),
          );
          const found = yield* attemptStepped(
            "read playlist entries to link",
            LIBRARY_READ_REPLAY,
            (db) => readPlaylistLinksIn(db, scope),
            playlistLinkSteps,
            ({ links, drops }) => links.length + drops.length,
          );
          const changed = yield* writeAttempt("link playlist entries", () =>
            db.transaction((tx) => {
              const moved = selectPlaylistEntriesRevision(tx) !== revision;
              if (!moved && linkedFilesStand(tx, found)) {
                const count = writePlaylistLinks(tx, Date.now(), found);
                markPlaylistsLinked(tx, scope.unlinked, release);
                return count;
              }
              if (tries > 1) return null;
              return moved && scope.playlistIds === null
                ? 0
                : linkChangedPlaylistEntries(tx, Date.now(), release);
            }),
          );
          if (changed !== null) return changed;
        }
      }),

    // A download's link reads the entries sharing a title with its songs, and those not keyed
    // yet: off the JS thread and in steps, as the scan's, with only the write on it (#1650). Inside the save's
    // transaction it held the thread for seconds on the weak phone. It doesn't mark the
    // playlists linked: the rest of the Library wasn't matched.
    linkDownloadedEntries: (trackIds) =>
      trackIds.length === 0
        ? Effect.succeed(0)
        : Effect.gen(function* () {
            const { revision, unlinked } = yield* attempt("read the playlists' revision", (db) => ({
              revision: selectPlaylistEntriesRevision(db),
              unlinked: selectUnlinkedSongs(db, trackIds),
            }));
            const found = yield* attemptStepped(
              "read playlist entries to link",
              LIBRARY_READ_REPLAY,
              (db) => readPlaylistLinks(db, trackIds),
              playlistLinkSteps,
              ({ links, drops }) => links.length + drops.length,
            );
            return yield* writeAttempt("link a download's playlist entries", () =>
              db.transaction((tx) => {
                // A scan's link has these songs still to see if one lost its file meanwhile.
                if (linkedFilesStand(tx, found)) forgetUnlinkedSongs(tx, unlinked);
                return selectPlaylistEntriesRevision(tx) === revision
                  ? writePlaylistLinks(tx, Date.now(), found)
                  : linkPlaylistEntries(tx, Date.now(), trackIds);
              }),
            );
          }),

    playlistEntriesKeyed: attempt("read whether playlist entries are keyed", (db) =>
      playlistEntriesKeyed(db),
    ),

    playlistLinkRevisions: attempt("read the playlists' revision", (db) =>
      selectPlaylistLinkRevisions(db),
    ),

    playlistRecommendationInput: (id) =>
      attempt(
        "read playlist recommendations",
        (db) => selectPlaylistRecommendationInput(db, id),
        (result) =>
          result.playlist.length +
          result.librarySongs.length +
          result.favoriteVideos.size +
          result.feedback.length,
      ),
    recommendationFlagsPage: (after) =>
      attempt("read recommendation page", (db) => recommendationFlagsPage(db, after)),
    recommendationFavoritesWithoutFilePage: (after) =>
      attempt("read recommendation page", (db) =>
        recommendationFavoritesWithoutFilePage(db, after),
      ),
    recommendationEntriesPage: (id, after, includeTracks) =>
      attempt("read recommendation page", (db) =>
        recommendationEntriesPage(db, id, after, includeTracks),
      ),
    recommendationFeedbackPage: (id, after) =>
      attempt("read recommendation page", (db) => recommendationFeedbackPage(db, id, after)),
    dismissPlaylistRecommendation: (id, offer) =>
      writeAttempt("save playlist dismissal", () =>
        dismissPlaylistRecommendation(db, id, offer, Date.now()),
      ),
    acceptPlaylistRecommendation: (id, offer) =>
      writeAttempt("add playlist recommendation", () =>
        acceptPlaylistRecommendation(db, id, offer, Date.now()),
      ),

    originalSearches: attempt("read searches for originals", (db) => selectOriginalSearches(db)),

    keepOriginalSearch: (videoId, at, found) =>
      writeAttempt("keep a search for an original", () =>
        keepOriginalSearch(db, videoId, at, found),
      ),

    listVideoEntries: attempt("list music video entries", (db) => selectVideoEntries(db)),

    listLibraryVideos: attempt("list Library music videos", (db) => selectLibraryVideos(db)),

    swapEntries: (writes) =>
      writeAttempt("swap entries for their original", () => swapEntries(db, writes, Date.now())),

    listEntrySwaps: attempt("list entries swapped", (db) => selectEntrySwaps(db)),

    undoEntrySwap: (syncId, ytSong) =>
      writeAttempt("undo an entry's swap", () =>
        undoEntrySwapWrite(db, syncId, ytSong, Date.now()),
      ),

    playlistCountMarks: attempt("read the playlists' revisions", (db) =>
      selectPlaylistCountMarks(db),
    ),

    playlistsHolding: (trackIds) =>
      attempt("find the playlists holding songs", (db) => selectPlaylistsHolding(db, trackIds)),

    // Off the JS thread, each entry decoded in a step of its own (#2701).
    countPlaylists: (playlistIds, options) =>
      playlistIds.length === 0
        ? Effect.succeed([])
        : attemptStepped(
            "count playlist health",
            "playlistHealth",
            (db) => selectPlaylistHealthRows(db, playlistIds, options),
            playlistHealthSteps,
            (parts) => parts.reduce((sum, part) => sum + part.items.length, 0),
          ),

    markVideoGone: (videoId) =>
      writeAttempt("mark a gone video's entries", () =>
        markEntriesVideoGone(db, videoId, Date.now()),
      ),

    unmarkVideoGone: (videoId) =>
      writeAttempt("unmark a video's entries", () =>
        unmarkEntriesVideoGone(db, videoId, Date.now()),
      ),

    searchEntriesAgain: (itemIds) =>
      writeAttempt("search entries again", () => searchEntriesAgain(db, itemIds, Date.now())),

    replaceGoneEntry: (itemId, from, song) =>
      writeAttempt("find another version", () =>
        replaceGoneEntry(db, itemId, from, song, Date.now()),
      ),

    listPlaylistEntriesPage: (id, page) =>
      attempt("list the playlist's songs", (db) => selectPlaylistEntries(db, id, page, "files")),
    inPlaylists: (trackIds) =>
      attempt("read whether songs are in playlists", (db) => selectInPlaylists(db, trackIds)),
    playlistEntryVideoIdsPage: (after) =>
      attempt("read a page of Home's playlist seed ids", (db) =>
        selectPlaylistEntryVideoIdsPage(db, after),
      ),
    // Their rows' ids gathered in steps, not in the read's passes (#1452).
    playlistEntryVideoIds: attemptStepped(
      "read Home's playlist seed ids",
      LIBRARY_READ_REPLAY,
      (db) => playlistEntryVideoIdRows(db),
      uniqueVideosSteps,
    ),
    playlistSeedsAmong: (videoIds) =>
      attempt("read which videos are Home's playlist seeds", (db) =>
        selectPlaylistSeedsAmong(db, videoIds),
      ),
    playlistSeedDraw: (count, leftOut) =>
      attempt(
        "draw Home's playlist seeds",
        (db) => selectPlaylistSeedDraw(db, count, leftOut),
        (draw) => draw.videoIds.length,
      ),
    playlistEntrySongs: (videoIds) =>
      attempt("read Home's playlist seeds", (db) => selectPlaylistEntrySongs(db, videoIds)),
    shuffleAdders: (itemIds) =>
      attempt("read who added the playlist's songs", (db) => shuffleAdders(db, itemIds)),
    playlistsWithTracks: (trackIds) =>
      attempt("read the playlists of songs", (db) => selectPlaylistsWithTracks(db, trackIds)),
    playlistRevisions: attempt("read the playlists' revisions", (db) =>
      selectPlaylistRevisions(db),
    ),
    listPlaylists: attempt("list playlists", (db) => selectPlaylists(db)),

    playlistsLastPlayed: attempt("read when playlists last played", (db) =>
      selectPlaylistsLastPlayed(db),
    ),

    playlistPlays: (now) =>
      attempt("count the playlists' plays", (db) => selectPlaylistPlays(db, now)),

    unsearchedEntries: attempt("read the playlists' unsearched songs", (db) =>
      selectUnsearchedEntries(db),
    ),

    playlistRemovals: (id) =>
      attempt("read the playlist removals", (db) => selectPlaylistRemovals(db, id)),

    playlistMenuFacts: (id) =>
      attempt("read the playlist menu's facts", (db) => selectPlaylistMenuFacts(db, id)),

    playlistsMenuFacts: attempt("read the playlists' menu facts", (db) =>
      selectPlaylistsMenuFacts(db),
    ),

    // Its entries are worked out in steps, then its summary read (#1452): a playlist of
    // thousands never holds the JS thread for all of them at once.
    getPlaylist: (id, scope) =>
      Effect.flatMap(
        attemptStepped(
          "open the playlist",
          LIBRARY_READ_REPLAY,
          playlistOpeningRead({ id, scope }),
          openEntries,
        ),
        finishOpening,
      ),

    createPlaylist: (name, songs) =>
      writeAttempt("create the playlist", () => createPlaylist(db, name, songs, Date.now())),

    renamePlaylist: (id, name) =>
      writeAttempt("rename the playlist", () => renamePlaylist(db, id, name, Date.now())),

    deletePlaylists: (ids) =>
      writeAttempt("delete the playlists", () => deletePlaylists(db, ids, Date.now())),

    undoPlaylistsDeletion: (deletion) =>
      writeAttempt("restore the playlists", () => undoPlaylistsDeletion(db, deletion, Date.now())),

    confirmHeldDeletes: (undoable) =>
      writeAttempt("confirm the playlists' deletes", () =>
        confirmHeldDeletes(db, undoable, Date.now()),
      ),

    setPlaylistImage: (id, files) =>
      writeAttempt("change the playlist's image", () => setPlaylistImage(db, id, files)),

    playlistImageOriginal: (id) =>
      attempt("read the playlist's image", (db) => selectPlaylistImageOriginal(db, id)),

    removePlaylistImage: (id) =>
      writeAttempt("remove the playlist's image", () => removePlaylistImage(db, id)),

    restorePlaylistImage: (removal) =>
      writeAttempt("bring back the playlist's image", () => restorePlaylistImage(db, removal)),

    takeRemovedPlaylistImages: (undoable) =>
      writeAttempt("tidy removed playlist images", () => takeRemovedPlaylistImages(db, undoable)),

    takeDeletedPlaylistImages: (undoable) =>
      writeAttempt("tidy deleted playlists' images", () => takeDeletedPlaylistImages(db, undoable)),

    playlistPresence: (songs) =>
      attempt("check the playlists for the songs", (db) => selectPlaylistPresence(db, songs)),

    addToPlaylist: (id, songs) =>
      writeAttempt("add to the playlist", () => addToPlaylist(db, id, songs, Date.now())),

    movePlaylistItem: (playlistId, itemId, toIndex) =>
      writeAttempt("reorder the playlist", () =>
        movePlaylistItem(db, playlistId, itemId, toIndex, Date.now()),
      ),

    removePlaylistItems: (playlistId, itemIds) =>
      writeAttempt("remove from the playlist", () =>
        removePlaylistItems(db, playlistId, itemIds, Date.now()),
      ),

    undoPlaylistAdd: (playlistId, itemIds) =>
      writeAttempt("undo the playlist add", () =>
        undoPlaylistAdd(db, playlistId, itemIds, Date.now()),
      ),

    restoreRemovedPlaylistItem: (playlistId, itemId) =>
      writeAttempt("restore a removed song", () =>
        restoreRemovedPlaylistItem(db, playlistId, itemId, Date.now()),
      ),
    restorePlaylistItems: (removal) =>
      writeAttempt("restore the playlist entries", () =>
        restorePlaylistItems(db, removal, Date.now()),
      ),

    settleTryAgain: (playlistId, answered) =>
      writeAttempt("save what Try Again found", () =>
        settleTryAgain(db, playlistId, answered, Date.now()),
      ),

    settleUnsearched: (song, becomes) =>
      writeAttempt("save what the search found", () =>
        settleUnsearchedEntries(db, song, becomes, Date.now()),
      ),

    replacePlaylistSongs: (playlistId, songs) =>
      writeAttempt("replace the playlist's songs", () =>
        replacePlaylistSongs(db, playlistId, songs, Date.now()),
      ),

    undoPlaylistReplacements: (replacements) =>
      writeAttempt("bring back the replaced songs", () =>
        undoPlaylistReplacements(db, replacements, Date.now()),
      ),

    trackPaths: attempt("read the library's files", (db) => selectTrackPaths(db)),
    keyPlaylistMatchTitles: (turn) =>
      Effect.tryPromise({
        try: () => keyPlaylistMatchTitles(db, turn).then(() => undefined),
        catch: (cause) => new LibraryStoreError({ operation: "key playlist match titles", cause }),
      }),
  };
};
