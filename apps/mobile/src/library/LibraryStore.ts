import { beatSource, keepBeatEdge, type BeatSource } from "@wave/client/db/beatEdges";
import {
  clearRecognizedSongs,
  keepRecognizedSong,
  listRecognizedSongs,
  removeRecognizedSong,
  restoreRecognizedSongs,
  type RecognizedSongRow,
  type RemovedRecognizedSong,
} from "@wave/client/db/recognizedSongs";
import {
  listSongs,
  listGenres,
  removeRootSync,
  listArtistsSync,
  getGenreSync,
  ensureDefaultRoot,
  listRoots,
  addRoot,
  addExcludedFolder,
  excludedFolders,
  countTracks,
  trackDetails,
  artworkPalette,
  indexedFiles,
  databaseWrites,
  markScanned,
  removeExcludedFolder,
  albumsByIds,
} from "@wave/client/db/libraryQueries";
import {
  clearRecentSearches,
  listRecentSearches,
  rememberOpened,
  rememberSearch,
  removeRecentSearch,
  restoreRecentSearches,
  type RecentSearch,
} from "@wave/client/db/recentSearches";
import type { OpenedResult } from "@wave/core";
import {
  songHasFile,
  Database as ClientDatabase,
  SqliteDriver,
  databaseLayer,
  type LibraryDatabase,
} from "@wave/client";
import {
  finishReplaySteps,
  NotReplayable,
  sharedReplays,
  type ReplayedRead,
  type ReplayWait,
} from "@wave/client/db/offThreadReads";
import { SyncLibraryReads } from "./syncLibraryReads.ts";
import { BackgroundReads, backgroundReadWait } from "./backgroundReads.ts";
import { sqliteDriverLayer } from "./sqliteDriver.ts";
import { collaborationStore, type CollaborationStore } from "@/collaboration/collaborationStore";
import type {
  AlbumDetail,
  AlbumRow,
  ArtistDetail,
  ArtistRow,
  GenreDetail,
  GenreRow,
  IndexedArtwork,
  IndexedKnownFile,
  IndexedTrack,
  LibraryLookupSong,
  PathMove,
  PlayableSongRow,
  PlaylistAddResult,
  PlaylistDetail,
  PlaylistEntryRow,
  PlaylistRow,
  ScanRoot,
  ScanRootSummary,
  SongRow,
  TrackDetails,
} from "@wave/client";
import {
  countStreamedReleaseKeys,
  keepReleaseVideos,
  saveReleaseDate,
  saveTypedReleaseDate,
  selectDueStreamedSongs,
  selectUnkeyedReleaseVideos,
} from "@wave/client/db/releaseDates";
import { streamGenres, streamedSongGenres } from "@wave/client/db/streamedGenres";
import { streamGenreHints } from "@wave/client/db/genreClassifications";
import type { GenrePass } from "@wave/client/genreClassifier";
import { startPhoneGenres, type PhoneGenresOptions } from "./phoneGenres";
import {
  pendingDjMoodSongs,
  keepDjMoodFeatures,
  djCatalogMoodFeatureRows,
  djMoodFeatureRows,
  type DjMoodFeatureWrite,
  type DjMoodLookupPage,
} from "@wave/client/db/djMoodFeatures";
import {
  rememberSoundStreams,
  pendingDjLibraryMoodSongs,
  missingMenuSound,
  menuSoundGaps,
  transitionFeatureSteps,
  keepDjLibraryMoodFeatures,
  djLibraryMoodFeatureRows,
  type DjLibraryMoodFeatureWrite,
  type DjLibraryMoodSong,
} from "@wave/client/db/djLibraryMoodFeatures";
import {
  readFollowShows,
  saveFollowShows,
  markShowNotified,
  type FollowShowCacheRow,
} from "@wave/client/db/followShows";
import {
  readFollowReleases,
  readReleaseDeezerIds,
  saveFollowReleases,
  hideFollowRelease,
  followReleaseListening,
  keyFollowArtists,
  type FollowReleaseCache,
} from "@wave/client/db/followReleases";
import { keyPlaylistMatchTitles, playlistEntriesKeyed } from "@wave/client/db/playlistMatchTitles";
import type { ArtworkPalette, FollowRelease, LeavingSong, PublicOrbitTrack } from "@wave/core";
import type { FollowedArtist, FollowLevel } from "@wave/core";
import {
  selectFollow,
  selectFollows,
  countFollows,
  saveFollow,
  removeFollow,
  restoreFollow,
  type FollowTarget,
} from "@wave/client/db/follows";
import {
  dismissFollowSuggestion,
  selectDismissedFollowSuggestions,
  undoFollowSuggestionDismissal,
} from "@wave/client/db/followSuggestionDismissals";
import { downloadRecoverySteps, selectDownloadsToForget } from "@wave/client/db/downloadRecovery";
import {
  selectListDownloadMembers,
  type DownloadListMembers,
} from "@wave/client/db/listDownloadMembers";
import type {
  ListDownloadsScope,
  MadeForYouListening,
  MadeForYouThrowbacks,
  PlayContext,
  ReleaseKeySong,
  SmartSong,
  SmartValueName,
  RadioCount,
  StreamGenres,
} from "@wave/core";
import {
  playedTotalsRead,
  playedTotalsSteps,
  playedArtistSongsRead,
  playedArtistSongsSteps,
  keptArtistSongs,
  recapPlays,
  type PlayedArtist,
  type PlayedEntityLimits,
  type PlayedEntityTotals,
  type PlayedArtistSongs,
  type RecapPlays,
} from "@wave/client/db/playedEntities";
import {
  type RecommendationEntryCursor,
  recommendationFlagsPage,
  recommendationFavoritesWithoutFilePage,
  recommendationEntriesPage,
  recommendationFeedbackPage,
} from "@wave/client/db/recommendationPages";
import { catalogPruneDue, djMoodFeaturesSteps, throwbackWindows } from "@wave/core";
import type {
  FavoriteEntry,
  FavoritePlays,
  KeptSongs,
  QueueWrite,
  ShuffleSong,
  YtSong,
  YtDownloadJournalJob,
} from "@wave/core";
import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";
import { followSaved } from "./followsSaved";
import { publishSavedRecordings } from "./libraryChanges";
import {
  backfillRecordingTitles,
  selectMatchingSong,
  selectMatchingSongs,
  selectSongsWritten,
} from "@wave/client/db/matchingSong";
import {
  tastePlaysPage,
  tasteFavoritesPage,
  tasteFavoritesWithoutFile,
  tasteDownloadsPage,
  tasteArtistsPage,
  tasteRevision,
  watchTasteSources,
} from "@wave/client/db/tastePages";
import { artistGraphSourcesChanged } from "@/home/graphSources";
import {
  mixCreditPage,
  mixPlaylistedPage,
  mixStreamedPlaysPage,
  mixCreditNamesPage,
  mixSongsPage,
  mixArtistsPage,
  mixHistoryPage,
  mixSongs,
  mixArtists,
  mixSongsInOrder,
  mixSongsOfList,
  mixArtistsInOrder,
  mixPlayTotals,
  mixPlayedRecordingKeys,
  mixCredits,
  mixStreamedPlays,
  mixCreditNames,
  mixPlaylisted,
  mixPlayTotalsOf,
  mixPlayedRecordingKeysOf,
  mixCreditsOf,
  mixPlaylistedRowsOf,
} from "@wave/client/db/mixInputs";
import {
  mixCatalog,
  graphRadios,
  mixCatalogPage,
  graphRadioPage,
  graphCatalogPage,
  graphSimilarPage,
  graphPlayPage,
  graphPlays,
  graphPlaysAfter,
  mixCatalogOf,
  type GraphPage,
  type GraphPlay,
  type GraphPlayCursor,
} from "@wave/client/db/artistGraph";
import { selectLeavingSong, selectLeavingSongs } from "@wave/client/db/leavingSong";
import {
  saveMeasurement,
  saveMeasurements,
  selectLibraryGains,
  selectLibraryToMeasure,
  selectSongLoudness,
  selectAlbumLoudness,
  selectSongsToMeasure,
  type MeasuredSong,
  type SongMeasurement,
  type SongToMeasure,
} from "@wave/client/db/loudness";
import { selectNowPlayingSong } from "@wave/client/db/nowPlayingSong";
import type { PlayingSongAnswer, PlayingSongTarget } from "@wave/client";
import {
  acceptPlaylistRecommendation,
  dismissPlaylistRecommendation,
  selectPlaylistRecommendationInput,
  type PlaylistRecommendationInput,
} from "@wave/client/db/playlistRecommendations";
import {
  type ArtistFirstPlay,
  type BlackPlayerPlay,
  type BlackPlayerTrack,
  type ImportedPlays,
  type TasteHistory,
  type IndexedFile,
  type LibrarySongSort,
  type PlaylistPlays,
  type PlaylistSong,
  type PlaylistPresence,
  type MissingTrack,
  type FavoriteWithoutFile,
  type NewFavoriteWithoutFile,
  type DislikedSong,
  type ListedDislike,
  type CountedListening,
  type RecapSongGenre,
  type CreditedPlayTotals,
  type PlayEvent,
  type PlayTotals,
  type SongPlayTotals,
  type ListeningSums,
  EVERY_PLAY,
  STATS_SEE_ALL,
  type StatsWindow,
  type TryAgainAnswered,
  type UnsearchedSong,
  type YtAlbumSong,
  type EntrySwapWrite,
  type OriginalSearch,
  type YtArtistSaved,
  type SavedLyrics,
  type SongLoudness,
  type AlbumLoudness,
  type NoBetterCopy,
  type QualityDirection,
  type QualityFile,
  type SongFile,
  type ReplacedTrack,
  type MixPlaylistEntry,
  type DuplicateCheckFile,
  type CatalogPage,
  type CatalogSong,
  type PlaylistFindText,
  type PlaylistRecommendationSlot,
  type PlaylistInvite,
  finishSteps,
} from "@wave/core";

import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";

import {
  heldLibraryRead,
  libraryReadStaysHere as readsHere,
  timeLibraryRead,
} from "@/log/slowLibraryReads";
import type { NativeYtSong } from "@/native/waveYtMusic";
import {
  syncCollaborativePlaylist,
  syncCycle,
  type SyncCycleInput,
  type SyncCycleResult,
} from "@wave/client/sync/syncCycle";
import {
  dismissPrivateCopyNotice,
  markCollaborationSeen,
  selectCollaborations,
  selectPrivateCopyNotices,
} from "@wave/client/db/collaborations";

import { selectAlbumDetail, selectAlbumSongIds, selectAlbums } from "@wave/client/db/albums";
import { selectGenreSongIds } from "@wave/client/db/genres";
import {
  forgetReceivedInvite,
  keepReceivedInvites,
  selectReceivedInvites,
  type InvitePreview,
} from "@wave/client/db/receivedInvites";
import { selectJoinedAccount } from "@wave/client/db/syncRows";
import { importedPlays, saveImportedPlays, selectImportTracks } from "@wave/client/db/blackPlayer";
import {
  selectArtistCovers,
  selectArtistDetail,
  selectArtistSongIds,
  selectArtistSongs,
  selectArtists,
  selectArtistNamesForLink,
} from "@wave/client/db/artists";
import {
  clearArtistPhotos,
  recordArtistPhoto,
  selectArtistPhotoLookups,
  selectArtistPhotos,
  type ArtistPhotoLookup,
  type ArtistPhotoRecord,
  type ArtistPhotoRow,
} from "@wave/client/db/artistPhotos";
import {
  libraryCounts,
  libraryScale,
  type LibraryCounts,
  type LibraryScale,
} from "@wave/client/db/counts";
import {
  creditSplits,
  readLibraryCredits,
  relinkCreditsIfUnlinked,
  warmCreditSplitsSteps,
} from "@wave/client/db/credits";
import {
  selectGenreOpening,
  selectGenreFindTexts,
  selectGenreOrderSlice,
  type GenreCursor,
  type GenreOpening,
  type GenreOrderSlice,
  type GenreFindTexts,
} from "@wave/client/db/genrePages";

import { songArtwork } from "@wave/client/db/songArtwork";
import type { RowPage } from "@wave/client/db/database";
import { optimizeDatabase } from "@wave/client/db/connection";

import {
  selectLinkRows,
  selectNamedRows,
  type LinkIds,
  type LinkRows,
  type NamedRows,
} from "@wave/client/db/links";
import {
  homeAdded,
  homeFavorites,
  homePlaysRead,
  homePlaysSteps,
  homeSections,
  latestPlay,
  listFavorites,
  playedRecordingKeys,
  recordPlay,
  selectFavoriteTrackIds,
  setFavorites,
  songPlayedBefore,
  updatePlay,
  endPlay,
  type FavoriteRow,
  type FavoritesSet,
  type HomePlays,
  type HomeSections,
  type RecordedPlay,
} from "@wave/client/db/playHistory";
import { removedPlaysAmong, removePlays, restorePlays } from "@wave/client/db/playRemovals";
import { restoreStars, type RestoredStars, type UnstarredSong } from "@wave/client/db/stars";
import { contextSongs, type RecentSong } from "@wave/client/db/recentlyPlayed";
import { listeningSums, selectCountedPlays, songCountedPlays } from "@wave/client/db/playTotals";
import { keptTotalsSteps } from "@wave/client/db/keptPlayTotals";
import {
  loadPlayback,
  loadQueueSongs,
  savePlayback,
  type QueueSongRow,
  type QueueSongRows,
  type SavedPlayback,
} from "@wave/client/db/playback";
import { shuffleAdders } from "@wave/client/db/shuffleAdders";
import { shuffleSongs } from "@wave/client/db/shuffleSongs";
import {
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
import { tasteHistory } from "@wave/client/db/taste";
import {
  removePlaylistImage,
  selectPlaylistImageOriginal,
  setPlaylistImage,
  takeDeletedPlaylistImages,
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
  restoreGraveyardItem,
  forgetGraveyardItems,
  type PlaylistRemoval,
  renamePlaylist,
  replacePlaylistSongs,
  selectInPlaylists,
  finishPlaylistOpening,
  playlistOpeningSteps,
  readPlaylistOpening,
  selectPlaylistEntries,
  selectPlaylistGraveyard,
  selectPlaylistMenuFacts,
  type PlaylistMenuFactsRow,
  selectPlaylistsMenuFacts,
  type OpenedPlaylist,
  markPlaylistsLinked,
  selectPlaylistEntriesRevision,
  selectPlaylistRevisions,
  selectPlaylistsWithTracks,
  selectPlaylistLinkRevisions,
  linkPlaylistEntries,
  playlistLinkSteps,
  readPlaylistLinks,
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
import {
  addFavoritesWithoutFile,
  removeFavoritesWithoutFile,
  selectFavoritesWithoutFile,
} from "@wave/client/db/favoritesWithoutFile";
import {
  listFavoriteEntries,
  selectLatestCountedPlays,
  withStreamedPlays,
} from "@wave/client/db/favoritesList";
import {
  albumsSongs,
  madeForYouListening,
  madeForYouRows,
  oldestCountedPlayAt,
  smartPlaylistSongs,
  songsAddedSince,
  throwbackPlays,
} from "@wave/client/db/madeForYou";
import { smartRuleNames } from "@wave/client/db/smartRuleValues";
import {
  removeDislikes,
  restoreDislikes,
  selectDislikedTracks,
  selectDislikes,
  selectListedDislikes,
  setDislikes,
  type DislikedTrack,
} from "@wave/client/db/dislikes";
import {
  forgetSavedLyrics,
  indexSavedLyrics,
  keepSavedLyrics,
  selectSavedLyrics,
  selectSavedLyricsCandidates,
  selectSavedLyricsSearchIndexPage,
  type SavedLyricsCandidate,
} from "@wave/client/db/savedLyrics";
import { notifyLyricsSearchIndexChanged } from "./lyricsSearchVersion";
import { runLibraryWrite } from "./libraryWrites";
import {
  rememberNoBetterCopies,
  replaceTrackFile,
  selectNoBetterCopies,
  selectQualityFiles,
  selectReplacedTrack,
  type ReplacedFile,
} from "@wave/client/db/qualityReplacement";
import {
  forgetFileDeletions,
  pendingFileDeletions,
  recordFileDeletions,
} from "@wave/client/db/fileDeletions";
import {
  albumAllDownloaded,
  selectListDownloads,
  type DownloadedFile,
  type DownloadsOf,
} from "@wave/client/db/removeDownloads";
import {
  fixReplacementDuplicate,
  mergeDuplicateGroups,
  selectDuplicateCheckFiles,
  undoDuplicateMerges,
  type DuplicateFixToApply,
  type DuplicateGroupToMerge,
  type DuplicateGroupsMerged,
  type MovedHistory,
} from "@wave/client/db/replacementDuplicates";
import {
  keepLyricsMiss,
  selectLyricsSearchTrack,
  type LyricsSearchTrack,
} from "@wave/client/db/lyricsMisses";
import {
  keepLyricsSearchText,
  selectLyricsCandidates,
  selectLyricsIndexPage,
  selectLyricsIndexTarget,
  selectStaleLyricsIndexPage,
  selectLyricsTrackIdAtPath,
  type LyricsCandidate,
  type LyricsIndexTarget,
} from "@wave/client/db/lyricsSearchIndex";
import { knownVideoRows, selectKnownAmong, selectPlaylistedSongs } from "@wave/client/db/mixKnown";
import { uniqueVideosSteps, type VideoPage } from "@wave/client/db/videoPages";
import {
  addCandidates,
  candidateRadioCounts,
  selectCandidateCatalog,
} from "@wave/client/db/candidateCatalog";
import {
  hasUnscannedRoot,
  pruneLeftBy,
  saveBatch,
  selectFiledUnder,
  type SavedBatch,
} from "@wave/client/db/save";

import {
  selectPartyFiles,
  selectKnownFiles,
  selectLibraryLookupSongs,
  selectLibraryHealthSongs,
  selectDuplicateCopyDetails,
  markVideoAlbumNotFound,
  selectPlayableSongs,
  selectPlayableSongIds,
  selectSongGenres,
  selectSongWithVideo,
  selectOrbitTracks,
  selectRecordingTracks,
  selectSongArtists,
  selectVideoIds,
  selectRecordingKeys,
  type SongGenres,
  type TrackScope,
  selectSongFile,
} from "@wave/client/db/tracks";
import {
  artistFirstPlays,
  artistPlays,
  countedListening,
  countedListeningPage,
  type CountedListeningPage,
  creditedPlayTotals,
  songGenres,
  songPlayTotals,
  trackPlayTotals,
  type ArtistPlays,
} from "@wave/client/db/stats";
import { streamedSongsRead, streamedSongsSteps } from "@wave/client/db/streamedSongs";
import { linkPlaylistItemSongs } from "@wave/client/db/playlistItemSongs";
import { linkSongs, linkSongVideo } from "@wave/client/db/songs";
import { keyRecordings, stampLook, stampLooksKept, stampPreference } from "@wave/client/db/sync";
import {
  filesGone,
  orderVanishedFiles,
  leaveFiles,
  removeSongs,
  selectAlbumsMissingSongs,
  selectMissingSongs,
  signOut,
} from "@wave/client/db/missingSongs";
import {
  saveYtArtist,
  selectYtArtist,
  selectYtArtistSimilar,
  type YtArtistSimilar,
} from "@wave/client/db/ytArtists";
import {
  selectAlbumSongCounts,
  selectSongFindTexts,
  selectSongOrder,
  selectSongSummaries,
  selectSongsWithIds,
  selectSongsWithVideos,
  type AlbumSongCount,
  type SongOrder,
  type SongSummary,
} from "@wave/client/db/songOrder";

import {
  selectSkippedFiles,
  skipFiles,
  unskipFiles,
  type SkippedFile,
} from "@wave/client/db/skippedFiles";

export class LibraryStoreError extends Data.TaggedError("LibraryStoreError")<{
  readonly operation: string;
  readonly cause: unknown;
}> {
  // Overrides Error's message, which logs and String(error) read through the base class.
  // fallow-ignore-next-line unused-class-member
  override get message(): string {
    return `Library store failed to ${this.operation}: ${String(this.cause)}`;
  }
}

export class LibraryStore extends Context.Service<
  LibraryStore,
  {
    /** Adds [path] as a scan root when there are no roots yet; returns the roots. */
    readonly ensureDefaultRoot: (
      path: string,
    ) => Effect.Effect<readonly ScanRoot[], LibraryStoreError>;
    /** Each shows-level artist's Ticketmaster attraction, country and last shows, and the show ids already notified. */
    readonly followShowCache: Effect.Effect<ReturnType<typeof readFollowShows>, LibraryStoreError>;
    /** Replaces one artist's saved shows (a new country replaces the old country's). */
    readonly saveFollowShows: (row: FollowShowCacheRow) => Effect.Effect<void, LibraryStoreError>;
    /** Claims a show for its one notification: false when it was already claimed. */
    readonly markShowNotified: (id: string) => Effect.Effect<boolean, LibraryStoreError>;
    readonly followReleaseCache: Effect.Effect<FollowReleaseCache, LibraryStoreError>;
    /** Replaces [key]'s kept releases; [deezerId], when given, is kept with them. */
    readonly saveFollowReleases: (
      key: string,
      releases: readonly FollowRelease[],
      checkedAt: number,
      deezerId?: number,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** The Deezer artist ids release lookups found, by artist key. */
    readonly releaseDeezerIds: Effect.Effect<ReadonlyMap<string, number>, LibraryStoreError>;
    readonly hideFollowRelease: (key: string) => Effect.Effect<void, LibraryStoreError>;
    readonly followReleaseListening: (
      releases: readonly FollowRelease[],
    ) => Effect.Effect<ReturnType<typeof followReleaseListening>, LibraryStoreError>;
    readonly listFollows: Effect.Effect<readonly FollowedArtist[], LibraryStoreError>;
    readonly countFollows: Effect.Effect<number, LibraryStoreError>;
    readonly getFollow: (name: string) => Effect.Effect<FollowedArtist | null, LibraryStoreError>;
    readonly setFollow: (
      target: FollowTarget,
      level: FollowLevel,
    ) => Effect.Effect<void, LibraryStoreError>;
    readonly unfollow: (name: string) => Effect.Effect<void, LibraryStoreError>;
    /**
     * Puts back a follow as it was before an unfollow (its level and date),
     * unless the artist was followed again since.
     */
    readonly restoreFollow: (follow: FollowedArtist) => Effect.Effect<void, LibraryStoreError>;
    /** The follow keys of the follow suggestions the owner dismissed. */
    readonly dismissedFollowSuggestions: Effect.Effect<readonly string[], LibraryStoreError>;
    /** Dismisses the follow suggestion with follow key [key], for good. */
    readonly dismissFollowSuggestion: (key: string) => Effect.Effect<void, LibraryStoreError>;
    /** Undo after a dismissal: the artist can be suggested again. */
    readonly undoFollowSuggestionDismissal: (key: string) => Effect.Effect<void, LibraryStoreError>;
    /** Every scan root in the order it was added, with its track count. */
    readonly listRoots: Effect.Effect<readonly ScanRootSummary[], LibraryStoreError>;
    /**
     * Adds [path] as a root the owner picked and removes the roots in [drop]
     * (see Core's `planAddRoot`). No root is a default one afterwards.
     */
    readonly addRoot: (
      path: string,
      drop: readonly string[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /**
     * Removes a root and the tracks no other root covers (signed in to a Wave
     * account, they stay as missing songs: `leaveFiles`), then the albums,
     * artists, genres and folders left without tracks. The last root can't be removed.
     */
    readonly removeRoot: (path: string) => Effect.Effect<void, LibraryStoreError>;
    readonly excludedFolders: Effect.Effect<readonly string[], LibraryStoreError>;
    /**
     * Upserts one scanner batch (and the artwork it references) in a single
     * transaction. [moves] first re-point indexed tracks to the paths they were
     * found under, so they keep their id (and with it history and favorites).
     * Playlists' YT Music entries the saved tracks are become them, unless
     * [linkEntries] is false (a scan's batches: `linkPlaylistEntries` once it ends).
     * The saved tracks that are favorites without a file get their star
     * (`SavedBatch.starred`; `showSavedStars` shows them).
     */
    readonly saveBatch: (
      tracks: readonly IndexedTrack[],
      artwork: readonly IndexedArtwork[],
      moves?: readonly PathMove[],
      options?: { readonly linkEntries?: boolean },
    ) => Effect.Effect<SavedBatch, LibraryStoreError>;
    /**
     * Saves the index entries of files whose tags Wave just wrote (a download's
     * fill-in), as `saveBatch` without linking playlist entries (titles, artists
     * and lengths are as they were), then drops the album, genre and artists the
     * new tags left without songs, by index rather than over the whole Library
     * (#1661).
     */
    readonly saveTagEdit: (
      tracks: readonly IndexedTrack[],
      artwork: readonly IndexedArtwork[],
    ) => Effect.Effect<SavedBatch, LibraryStoreError>;
    /**
     * Turns playlists' YT Music entries the Library now has into its songs, in
     * the same place, matched against the whole Library; a scan runs it once
     * when it ends. Keeps the entries' revision it left (`playlistLinkRevisions`).
     * Returns how many entries it changed.
     */
    readonly linkPlaylistEntries: Effect.Effect<number, LibraryStoreError>;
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
     * Reads the Library's credits off the JS thread and builds their splitter in steps, so
     * a scan's first save doesn't (#1436); nothing once a save has.
     */
    readonly warmCreditSplits: Effect.Effect<void, LibraryStoreError>;
    /**
     * Playlists' entries' revision, which rises whenever they're written, and the one the last
     * `linkPlaylistEntries` left (null before any): whether a link has new entries to see.
     */
    readonly playlistLinkRevisions: Effect.Effect<
      { readonly entries: number; readonly linked: number | null },
      LibraryStoreError
    >;
    /** Whether one of [roots] has never finished a scan (Core's `scanEnd` `firstScan`). */
    readonly hasUnscannedRoot: (
      roots: readonly string[],
    ) => Effect.Effect<boolean, LibraryStoreError>;
    readonly markScanned: (
      roots: readonly string[],
      at: number,
    ) => Effect.Effect<void, LibraryStoreError>;
    readonly countTracks: Effect.Effect<number, LibraryStoreError>;
    /** How many items each Library entry holds, for the Library tab. */
    readonly countLibrary: Effect.Effect<LibraryCounts, LibraryStoreError>;
    /** How big the Library is, for a perf build's run metadata (docs/performance/README.md). */
    readonly measureScale: Effect.Effect<LibraryScale, LibraryStoreError>;
    /** Legacy complete input, retained for explicit desktop probes; production uses deferred pages. */
    readonly playlistRecommendationInput: (
      id: number,
    ) => Effect.Effect<PlaylistRecommendationInput, LibraryStoreError>;
    readonly recommendationFlagsPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof recommendationFlagsPage>, LibraryStoreError>;
    readonly recommendationFavoritesWithoutFilePage: (
      after: number,
    ) => Effect.Effect<
      ReturnType<typeof recommendationFavoritesWithoutFilePage>,
      LibraryStoreError
    >;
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
    /** The streamed recording's Library row, including missing songs, without a Library read. */
    readonly matchingSong: (song: YtSong) => Effect.Effect<SongRow | null, LibraryStoreError>;
    /** Each of [songs]' `matchingSong`, in their order, in one read (a mix build's radio songs). */
    readonly matchingSongs: (
      songs: readonly YtSong[],
    ) => Effect.Effect<readonly (SongRow | null)[], LibraryStoreError>;
    readonly downloadsToForget: (
      jobs: readonly YtDownloadJournalJob[],
    ) => Effect.Effect<readonly string[], LibraryStoreError>;
    readonly partyFiles: Effect.Effect<ReturnType<typeof selectPartyFiles>, LibraryStoreError>;
    readonly listSongs: Effect.Effect<readonly SongRow[], LibraryStoreError>;
    /** The Library's songs added at [from] or later: what Just arrived reads (`songsAddedSince`). */
    readonly songsAddedSince: (
      from: number,
    ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
    /**
     * The songs with a file of each of [albumIds], in album order: what New
     * releases for you plays of a release the Library has (`albumsSongs`).
     */
    readonly albumsSongs: (
      albumIds: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, readonly SongRow[]>, LibraryStoreError>;
    /**
     * The listening of the Library songs Forgotten favorites or Never played can pick
     * (`madeForYouListening`): one light row each, the song's counted totals as Stats keeps them.
     */
    readonly madeForYouListening: (
      today: number,
      forgottenBefore: number,
    ) => Effect.Effect<readonly MadeForYouListening[], LibraryStoreError>;
    /**
     * Every Library song's light row with its length (`smartPlaylistSongs`), [today] being local
     * midnight: what a smart playlist with the owner's rules picks from; with [names], each
     * song's title, artist and album for the release dates the owner typed.
     */
    readonly smartPlaylistSongs: (
      today: number,
      names?: boolean,
    ) => Effect.Effect<readonly (SmartSong & Partial<ReleaseKeySong>)[], LibraryStoreError>;
    /**
     * The names of the Library's genres, artists or albums (`smartRuleNames`): what a genre,
     * artist or album rule's value card lists, its counts worked out from the light rows.
     */
    readonly smartRuleNames: (
      field: "genre" | "artist" | "album",
    ) => Effect.Effect<readonly SmartValueName[], LibraryStoreError>;
    /**
     * Throwbacks' read at [now]: the oldest counted play and the counted plays inside its steps'
     * weeks (Core's `throwbackWindows`), never the whole history (`throwbackPlays`).
     */
    readonly madeForYouThrowbacks: (
      now: number,
    ) => Effect.Effect<MadeForYouThrowbacks, LibraryStoreError>;
    /** The full rows of the Library songs [ids] that Made for you picked (`madeForYouRows`). */
    readonly madeForYouRows: (
      ids: readonly number[],
    ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
    /**
     * Library › Songs in [sort] as Track ids, with its A–Z spine and its
     * missing songs, without the rows' details (`songSummaries` reads those
     * for the rows on screen).
     */
    readonly listSongOrder: (sort: LibrarySongSort) => Effect.Effect<SongOrder, LibraryStoreError>;
    /** What finds each Library song by id (its title, artist and album), for Find in Songs. */
    readonly songFindTexts: Effect.Effect<ReadonlyMap<number, PlaylistFindText>, LibraryStoreError>;
    /** What the Songs list's rows of [ids] show, in that order; ids gone are left out. */
    readonly songSummaries: (
      ids: readonly number[],
    ) => Effect.Effect<readonly SongSummary[], LibraryStoreError>;
    /**
     * The full song rows of [ids], missing songs included, in that order, for
     * what acts on them (a menu, a selection); ids gone are left out.
     */
    readonly songsWithIds: (
      ids: readonly number[],
    ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
    /** The songs of exactly this title and artist credit (`db/matchingSong.ts`). */
    readonly songsWritten: (names: {
      readonly title: string;
      readonly artist: string;
    }) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
    /**
     * Every song with what a lyrics and genre lookup sends, its genre and
     * whether it has lyrics, for the whole-Library run.
     */
    readonly listLibraryLookupSongs: Effect.Effect<readonly LibraryLookupSong[], LibraryStoreError>;
    /** Every Library file as Library health counts it (Core's `libraryHealth`). */
    readonly listLibraryHealthSongs: Effect.Effect<
      ReturnType<typeof selectLibraryHealthSongs>,
      LibraryStoreError
    >;
    /** The Library files [ids] as Library health counts them: songs a Fix Songs run just wrote. */
    readonly libraryHealthSongsWithIds: (
      ids: readonly number[],
    ) => Effect.Effect<ReturnType<typeof selectLibraryHealthSongs>, LibraryStoreError>;
    /** Every search for a music video's original the index keeps, by video id. */
    readonly originalSearches: Effect.Effect<
      ReadonlyMap<string, OriginalSearch>,
      LibraryStoreError
    >;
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
    /** The plays, star and playlists of the Tracks [ids]: a duplicate's copies. */
    readonly duplicateCopyDetails: (
      ids: readonly number[],
    ) => Effect.Effect<ReturnType<typeof selectDuplicateCopyDetails>, LibraryStoreError>;
    /**
     * The songs whose genre tag has several values, with every value (the
     * Library files them under the first): what Genre mixes count.
     */
    readonly listSongGenres: Effect.Effect<readonly SongGenres[], LibraryStoreError>;
    /** Every album by title, then album artist, for Library › Albums. */
    readonly listAlbums: Effect.Effect<readonly AlbumRow[], LibraryStoreError>;
    /**
     * [page] of the albums with a file in the same order, for lists that page
     * (Auto, which leaves missing songs out).
     */
    readonly listAlbumsPage: (
      page: RowPage,
    ) => Effect.Effect<readonly AlbumRow[], LibraryStoreError>;
    /** Bounded name page, used only by an artist-link gesture. */
    readonly artistNamesForLink: (
      after: { readonly sort: string; readonly id: number } | null,
    ) => Effect.Effect<readonly { id: number; name: string; sort: string }[], LibraryStoreError>;
    /** Every artist with songs, by name, for Library › Artists. */
    readonly listArtists: Effect.Effect<readonly ArtistRow[], LibraryStoreError>;
    /** [page] of the artists with a file in the same order, for lists that page (Auto). */
    readonly listArtistsPage: (
      page: RowPage,
    ) => Effect.Effect<readonly ArtistRow[], LibraryStoreError>;
    /** [page] of an artist's songs with a file, in their screen's order (by title), for Auto. */
    readonly listArtistSongsPage: (
      id: number,
      page: RowPage,
    ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
    /**
     * [page] of a playlist's entries, in playlist order, for Auto: its YT
     * Music entries and its Library songs with a file.
     */
    readonly listPlaylistEntriesPage: (
      id: number,
      page: RowPage,
    ) => Effect.Effect<readonly PlaylistEntryRow[], LibraryStoreError>;
    /** A cover for each of [ids] that has one (an album or song of theirs), for Auto. */
    readonly artistCovers: (
      ids: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, string>, LibraryStoreError>;
    /** Every genre with songs, by name, for Library › Genres. */
    readonly listGenres: Effect.Effect<readonly GenreRow[], LibraryStoreError>;
    /**
     * An album and its tracks in [scope] (missing songs included unless
     * "files"), or null when it has none.
     */
    readonly getAlbum: (
      id: number,
      scope?: TrackScope,
    ) => Effect.Effect<AlbumDetail | null, LibraryStoreError>;
    /** An artist's page, of their songs in [scope]; null when they have none. */
    readonly getArtist: (
      id: number,
      scope?: TrackScope,
    ) => Effect.Effect<ArtistDetail | null, LibraryStoreError>;
    /** Every song of a genre, as full rows: what its menu acts on (its screen opens on `openGenre`). */
    readonly getGenre: (id: number) => Effect.Effect<GenreDetail | null, LibraryStoreError>;
    /**
     * The ids of an album's, artist's or genre's songs as `getAlbum`, `getArtist` and `getGenre`
     * give them, in no order: what Add to Playlist's marks check, without reading their rows.
     */
    readonly collectionSongIds: (
      kind: "album" | "artist" | "genre",
      id: number,
    ) => Effect.Effect<readonly number[], LibraryStoreError>;
    /**
     * What a genre's screen opens on (#601): its header and count, and the
     * first page of its songs in [sort], read by an index seek; null once
     * the genre is gone. `genreOrderSlice` reads the rest of its order.
     */
    readonly openGenre: (
      id: number,
      sort: LibrarySongSort,
    ) => Effect.Effect<GenreOpening | null, LibraryStoreError>;
    /**
     * The next stretch of a genre's order in [sort] from [cursor] (from the
     * start without one), as Track ids; null once the genre's order has
     * changed since the cursor's read, or the cursor isn't this genre's and sort's.
     */
    readonly genreOrderSlice: (
      id: number,
      sort: LibrarySongSort,
      cursor: GenreCursor | null,
    ) => Effect.Effect<GenreOrderSlice | null, LibraryStoreError>;
    /** What finds the next stretch of a genre's songs after the Track [after] (from the first without one). */
    readonly genreFindTexts: (
      id: number,
      after: number | null,
    ) => Effect.Effect<GenreFindTexts, LibraryStoreError>;

    /** The indexed files under [roots], for an incremental scan to skip the unchanged ones. */
    readonly knownFiles: (
      roots: readonly string[],
    ) => Effect.Effect<readonly IndexedKnownFile[], LibraryStoreError>;
    /** The voice notes and recordings under [roots] that scans left out, for the next one to pass over. */
    readonly skippedFiles: (
      roots: readonly string[],
    ) => Effect.Effect<readonly SkippedFile[], LibraryStoreError>;
    /**
     * Leaves [files] (voice notes and recordings) out of the Library: a song
     * indexed at one of them goes as Remove from Library takes it, never as a
     * missing song. Resolves to how many songs left.
     */
    readonly skipFiles: (files: readonly SkippedFile[]) => Effect.Effect<number, LibraryStoreError>;
    /** Forgets the skipped files at [paths]: gone, or music after all. */
    readonly unskipFiles: (paths: readonly string[]) => Effect.Effect<void, LibraryStoreError>;
    /** Order a long scan cleanup so deleting duplicate recordings preserves the first star. */
    readonly orderVanishedFiles: (
      paths: readonly string[],
    ) => Effect.Effect<readonly string[], LibraryStoreError>;
    /** What identifies the indexed files at [paths] when they turn up elsewhere. */
    readonly indexedFiles: (
      paths: readonly string[],
    ) => Effect.Effect<readonly IndexedFile[], LibraryStoreError>;
    /**
     * The files at [paths] are gone (a scan no longer found them): signed in
     * to a Wave account their songs stay as missing songs, signed out they
     * leave the Library. Then the albums, artists, genres and folders left
     * without tracks go (also after tag changes, so call it once per scan).
     * With no files, it does nothing when nothing was written since it last ran.
     */
    readonly filesGone: (
      paths: readonly string[],
      more?: boolean,
    ) => Effect.Effect<void, LibraryStoreError>;
    /**
     * Takes these songs out of the Library and, signed in, out of the Wave
     * account (Remove from Library; Delete once their files are gone).
     * Their playlist entries stay, as songs without a file.
     */
    readonly removeSongs: (trackIds: readonly number[]) => Effect.Effect<void, LibraryStoreError>;
    /** Whether any of these songs is in a playlist (the Delete confirmation says they stay there). */
    readonly inPlaylists: (
      trackIds: readonly number[],
    ) => Effect.Effect<boolean, LibraryStoreError>;
    /** Entries belonging to journal songs or saved files, without opening each list. */
    readonly listDownloadMembers: (
      scope: ListDownloadsScope,
    ) => Effect.Effect<DownloadListMembers, LibraryStoreError>;
    /**
     * The missing songs as downloading them takes them, in title order; with
     * [trackIds], only those still missing of them.
     */
    readonly missingSongs: (
      trackIds?: readonly number[],
    ) => Effect.Effect<readonly MissingTrack[], LibraryStoreError>;
    /** Each album of [albumIds]'s missing songs, as Track ids in album order. */
    readonly albumsMissingSongs: (
      albumIds: readonly number[],
    ) => Effect.Effect<readonly (readonly number[])[], LibraryStoreError>;
    /** Each of [albumIds]' song count, and its song when it holds one (Home's one-song albums). */
    readonly albumSongCounts: (
      albumIds: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, AlbumSongCount>, LibraryStoreError>;
    /** Excludes [path] and drops the exclusions in [drop] (see Core's `planExclusion`). */
    readonly addExcludedFolder: (
      path: string,
      drop: readonly string[],
    ) => Effect.Effect<void, LibraryStoreError>;
    readonly removeExcludedFolder: (path: string) => Effect.Effect<void, LibraryStoreError>;
    /**
     * The songs with these ids that can play, for the queue, in no particular
     * order; ids no longer indexed, and missing songs, are left out.
     */
    readonly songsByIds: (
      ids: readonly number[],
    ) => Effect.Effect<readonly PlayableSongRow[], LibraryStoreError>;
    /**
     * What's known of the loudness of the songs [ids] (Normalize Volume), by
     * Track id: those with a file and a value; the others are left out.
     */
    /** Every Library song of a local album, for Normalize Volume completeness and priority. */
    readonly albumLoudness: (id: number) => Effect.Effect<AlbumLoudness | null, LibraryStoreError>;
    readonly songLoudness: (
      ids: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, SongLoudness>, LibraryStoreError>;
    readonly beatSource: (
      path: string,
      tail: boolean,
      method: number,
    ) => Effect.Effect<BeatSource | undefined, LibraryStoreError>;
    readonly keepBeatEdge: (
      source: BeatSource,
      result: string,
    ) => Effect.Effect<void, LibraryStoreError>;
    /**
     * The songs among [ids], in their order, Normalize Volume should measure:
     * Library files without tags not measured, or tried, as they are now.
     */
    readonly songsToMeasure: (
      ids: readonly number[],
    ) => Effect.Effect<readonly SongToMeasure[], LibraryStoreError>;
    /**
     * Keeps what measuring [song] gave (null: it couldn't be measured); false
     * when its file changed meanwhile or it has tags now, and nothing was kept.
     */
    readonly saveMeasurement: (
      song: SongToMeasure,
      measurement: SongMeasurement,
    ) => Effect.Effect<boolean, LibraryStoreError>;
    /** The gain every Library song with a value plays at, for the typical gain (Core's `typicalGain`). */
    readonly libraryGains: Effect.Effect<readonly number[], LibraryStoreError>;
    /** Every Library file needing loudness or beat analysis, oldest first, for the charging job. */
    readonly libraryToMeasure: (
      method: number,
    ) => Effect.Effect<readonly SongToMeasure[], LibraryStoreError>;
    /**
     * Keeps what the charging job measured, in one go; the Track ids kept,
     * leaving out files that changed since or have tags now.
     */
    readonly saveMeasurements: (
      measured: readonly MeasuredSong[],
    ) => Effect.Effect<readonly number[], LibraryStoreError>;
    /** All playable ids, without metadata or history, for Home's random Magic Queue grid. */
    readonly playableSongIds: Effect.Effect<readonly number[], LibraryStoreError>;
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
    /** The names of the artists each of the songs [ids] credits, by song id, for the same grid. */
    readonly songArtists: (
      ids: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, readonly string[]>, LibraryStoreError>;
    /**
     * The Library song [id] as it would leave the Library (Core's
     * `LeavingSong`: its video id, its credits split); null when it isn't there.
     */
    readonly leavingSong: (id: number) => Effect.Effect<LeavingSong | null, LibraryStoreError>;
    /** Each of the songs [ids] as it leaves the Library (`leavingSong`), by song id. */
    readonly leavingSongs: (
      ids: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, LeavingSong>, LibraryStoreError>;
    /** The YouTube video id each of the songs [ids] was downloaded from, by song id (those with one). */
    readonly videoIds: (
      ids: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, string>, LibraryStoreError>;
    /**
     * The recording key of each of the songs [ids] (Core's `recordingKey`), by song id, those
     * keyed: what a song taken out of a smart playlist goes by (`selectRecordingKeys`).
     */
    readonly recordingKeys: (
      ids: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, string>, LibraryStoreError>;
    /**
     * The song with a file here downloaded from the YouTube video [videoId]
     * (a song link's Library copy), or null.
     */
    readonly songWithVideo: (videoId: string) => Effect.Effect<SongRow | null, LibraryStoreError>;
    /**
     * The Library's song of each recording key (Core's `recordingKey`), by
     * key, one with a file first; keys it lacks are left out. Another
     * account's orbit names its songs so (`db/tracks.ts#selectRecordingTracks`).
     */
    readonly recordingTracks: (
      keys: readonly string[],
    ) => Effect.Effect<
      ReadonlyMap<string, { readonly id: number; readonly playable: boolean }>,
      LibraryStoreError
    >;
    /**
     * What the account's public orbit names each of the songs [ids] by, by
     * song id (Core's `publicOrbitSummary`; `db/tracks.ts#selectOrbitTracks`).
     */
    readonly orbitTracks: (
      ids: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, PublicOrbitTrack>, LibraryStoreError>;
    /** Downloaded Library copies of [videoIds], in one read, by video id. */
    readonly songsWithVideos: (
      videoIds: readonly string[],
    ) => Effect.Effect<ReadonlyMap<string, SongRow>, LibraryStoreError>;
    /** Each of the songs [ids]' counted plays, by song id (those with any). */
    readonly countedPlays: (
      ids: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, number>, LibraryStoreError>;
    /**
     * Each of the queue's songs [trackIds]' counted plays over all time, by
     * track id (those with any), streamed songs included and merged into the
     * Library song they are: what Smart Shuffle and a Magic Queue's seeds
     * weigh songs by.
     */
    readonly songCountedPlays: (
      trackIds: readonly string[],
    ) => Effect.Effect<ReadonlyMap<string, number>, LibraryStoreError>;
    /** Whether [play]'s song had a counted play that started before it, however late it's read. */
    readonly songPlayedBefore: (
      play: Pick<PlayEvent, "trackId" | "startedAt">,
    ) => Effect.Effect<boolean, LibraryStoreError>;
    /**
     * Each of the Library songs among [trackIds]' primary artist, genre and
     * album, by track id (those the Library has): what Even Shuffle orders by.
     */
    readonly shuffleSongs: (
      trackIds: readonly string[],
    ) => Effect.Effect<ReadonlyMap<string, ShuffleSong>, LibraryStoreError>;
    /**
     * Who added each of the playlist items among [itemIds], by item id (those with a recorded
     * adder): the members Even Shuffle has take turns in a collaborative playlist.
     */
    readonly shuffleAdders: (
      itemIds: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, string>, LibraryStoreError>;
    readonly loadPlayback: Effect.Effect<SavedPlayback | null, LibraryStoreError>;
    /**
     * Saves the parts of the queue a change touched (Core's `queueWrite`), with what changed of
     * its [songs]' details (Core's `queueSongsWrite`), all of it or none.
     */
    readonly saveQueue: (
      write: QueueWrite,
      songs?: QueueSongRows,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** The details saved with the queue of its songs the Library hasn't. */
    readonly savedQueueSongs: Effect.Effect<readonly QueueSongRow[], LibraryStoreError>;
    readonly savePosition: (positionMs: number) => Effect.Effect<void, LibraryStoreError>;
    /** The playing track's links and artwork palette, for Now Playing; null once it's gone. */
    readonly nowPlayingSong: (
      target: PlayingSongTarget,
    ) => Effect.Effect<PlayingSongAnswer, LibraryStoreError>;
    readonly trackDetails: (id: number) => Effect.Effect<TrackDetails | null, LibraryStoreError>;
    /** A cover's colours by its artwork path, for the page-top gradient; null when none are known. */
    readonly artworkPalette: (
      path: string,
    ) => Effect.Effect<ArtworkPalette | null, LibraryStoreError>;
    /** The recent searches, newest first. */
    readonly listRecentSearches: Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
    /** Keeps a text searched (see Core's `rememberRecent`); returns the list, newest first. */
    readonly rememberSearch: (
      query: string,
    ) => Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
    /** Keeps an artist, album or song opened from Search; returns the list, newest first. */
    readonly rememberOpened: (
      result: OpenedResult,
    ) => Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
    /** Takes one row off the recent searches; returns the list, newest first. */
    readonly removeRecentSearch: (
      entry: RecentSearch,
    ) => Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
    /** Clears the recent searches; returns them for `restoreRecentSearches`. */
    readonly clearRecentSearches: Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
    /** Undo of a clear; returns the recent searches after it, newest first. */
    readonly restoreRecentSearches: (
      cleared: readonly RecentSearch[],
    ) => Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
    /** Recognized songs, newest first: Recognize's matches, on this phone only. */
    readonly listRecognizedSongs: Effect.Effect<readonly RecognizedSongRow[], LibraryStoreError>;
    /** Keeps a match (Core's `writeRecognizeMatch` text); returns Recognized songs after it. */
    readonly keepRecognizedSong: (
      match: string,
      at: number,
      trackId: number | null,
    ) => Effect.Effect<readonly RecognizedSongRow[], LibraryStoreError>;
    /** A row's Remove; returns the match it removed, for `restoreRecognizedSongs`. */
    readonly removeRecognizedSong: (
      id: number,
    ) => Effect.Effect<readonly RemovedRecognizedSong[], LibraryStoreError>;
    /** Clear history; returns the matches it removed, for `restoreRecognizedSongs`. */
    readonly clearRecognizedSongs: Effect.Effect<
      readonly RemovedRecognizedSong[],
      LibraryStoreError
    >;
    /** Undo of either; returns Recognized songs after it. */
    readonly restoreRecognizedSongs: (
      removed: readonly RemovedRecognizedSong[],
    ) => Effect.Effect<readonly RecognizedSongRow[], LibraryStoreError>;
    /**
     * Keeps a found first-release date for a song without one; the song's file (null for a
     * missing song) when it went in, so the date is written there once (`releaseTagDate`).
     */
    readonly saveReleaseDate: (
      id: number,
      date: string,
    ) => Effect.Effect<{ readonly path: string | null } | null, LibraryStoreError>;
    /**
     * Keeps a release date the owner typed as the song's, whatever it had (null clears it, so
     * the lookup can find one again); the song's file (null for a missing song), for the date
     * to replace the file's too (`writeReleaseDateTag`). Null when the song is gone.
     */
    readonly saveTypedReleaseDate: (
      id: number,
      date: string | null,
    ) => Effect.Effect<{ readonly path: string | null } | null, LibraryStoreError>;
    /** A page of the playlists' undated streamed videos whose release answer's key isn't kept yet. */
    readonly unkeyedReleaseVideos: (
      after: string,
    ) => Effect.Effect<ReturnType<typeof selectUnkeyedReleaseVideos>, LibraryStoreError>;
    readonly keepReleaseVideos: (
      rows: Parameters<typeof keepReleaseVideos>[1],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** A page of the playlists' undated streamed songs due for a release lookup. */
    readonly dueStreamedSongs: (
      at: Parameters<typeof selectDueStreamedSongs>[1],
    ) => Effect.Effect<ReturnType<typeof selectDueStreamedSongs>, LibraryStoreError>;
    /** What a release lookup's progress counts of the streamed songs it didn't read. */
    readonly streamedReleaseKeys: (
      at: Parameters<typeof countStreamedReleaseKeys>[1],
    ) => Effect.Effect<ReturnType<typeof countStreamedReleaseKeys>, LibraryStoreError>;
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
    /** A playlist with its YT Music entries and its Library songs in [scope]. */
    readonly playlistGraveyard: (
      id: number,
    ) => Effect.Effect<
      readonly (PlaylistEntryRow & { readonly removedAt: number })[],
      LibraryStoreError
    >;
    /** What a playlist's menu opens from (#1644): its Graveyard, and whether it has anything to download. */
    readonly playlistMenuFacts: (
      id: number,
    ) => Effect.Effect<PlaylistMenuFactsRow, LibraryStoreError>;
    /** Whether every song of an album is a file here and one was downloaded: its menu's Remove Downloads. */
    readonly albumAllDownloaded: (id: number) => Effect.Effect<boolean, LibraryStoreError>;
    /** A list's files, each with the reasons it could have to stay (Core's `downloadsRemoval`). */
    readonly listDownloads: (
      list: DownloadsOf,
    ) => Effect.Effect<readonly DownloadedFile[], LibraryStoreError>;
    /** Every playlist's menu facts (#2252): only playlists with a Graveyard or downloads. */
    readonly playlistsMenuFacts: Effect.Effect<
      ReadonlyMap<number, PlaylistMenuFactsRow>,
      LibraryStoreError
    >;
    readonly getPlaylist: (
      id: number,
      scope?: TrackScope,
    ) => Effect.Effect<PlaylistDetail | null, LibraryStoreError>;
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
    /** Brings a playlist's mosaic back; returns its image's files (original too) to delete. */
    readonly removePlaylistImage: (
      id: number,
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
    /** Undo of an add: the entries [itemIds] it made leave the playlist, past the Graveyard. */
    readonly undoPlaylistAdd: (
      playlistId: number,
      itemIds: readonly number[],
    ) => Effect.Effect<void, LibraryStoreError>;
    readonly restoreGraveyardItem: (
      playlistId: number,
      itemId: number,
    ) => Effect.Effect<void, LibraryStoreError>;
    readonly forgetGraveyardItems: (
      playlistId: number,
      itemId?: number,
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
    /**
     * Stores the video a search found on the song [songId], known only from its plays (#2472),
     * merging the song that video already has; resolves to the song it is now.
     */
    readonly linkSongVideo: (
      songId: number,
      videoId: string,
    ) => Effect.Effect<number, LibraryStoreError>;
    /** Makes the playlist hold exactly [songs], in that order (an import's Replace). */
    readonly replacePlaylistSongs: (
      playlistId: number,
      songs: readonly PlaylistSong[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Every track's id and file path, for matching an imported playlist's entries. */
    readonly trackPaths: Effect.Effect<
      readonly { readonly id: number; readonly path: string }[],
      LibraryStoreError
    >;
    /** Every track with what a BlackPlayer stats import matches its rows by. */
    readonly importTracks: Effect.Effect<readonly BlackPlayerTrack<number>[], LibraryStoreError>;
    /** Each track's BlackPlayer plays already in the history, in no order. */
    readonly importedPlays: Effect.Effect<readonly ImportedPlays<number>[], LibraryStoreError>;
    /** Adds plays imported from BlackPlayer to the history: counted, and marked as imported. */
    readonly saveImportedPlays: (
      plays: readonly BlackPlayerPlay<number>[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** The recording key of every song ever played (Core's `recordingKey`), files gone or not. */
    readonly playedRecordingKeys: Effect.Effect<readonly string[], LibraryStoreError>;
    /** The plays, stars and downloads Core's taste profile is derived from (`db/taste.ts`). */
    readonly tasteHistory: Effect.Effect<TasteHistory, LibraryStoreError>;
    /** Constant-size stamp of writes to what the taste reads (`db/tastePages.ts#watchTasteSources`). */
    readonly tasteRevision: Effect.Effect<string, LibraryStoreError>;
    /**
     * Re-files an upgrade's credits, keys its songs and their titles, and starts the taste
     * sources' write stamp: once, after the first screen settles, not while the layer builds.
     */
    readonly startupUpkeep: Effect.Effect<void, LibraryStoreError>;
    /**
     * Keys the artists from before follow keys (#1552) in slices, taking [turn] between them;
     * until then the follow cards' read checks the rows not keyed yet by name.
     */
    readonly keyFollowArtists: (
      turn: () => Promise<void>,
    ) => Effect.Effect<void, LibraryStoreError>;
    /**
     * Keys the playlist entries from before match titles (#1661) in slices, taking [turn] between
     * them; until then a download's link reads the entries not keyed yet as well.
     */
    readonly keyPlaylistMatchTitles: (
      turn: () => Promise<void>,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** The ids of every starred track. */
    readonly favoriteTrackIds: Effect.Effect<readonly number[], LibraryStoreError>;
    /**
     * Stars (or unstars) the tracks; those starred already keep when they were starred.
     * A star removes its song's dislike: the keys of the dislikes removed come back, and the
     * stars an unstar took off, for `restoreStars`.
     */
    readonly setFavorites: (
      trackIds: readonly number[],
      on: boolean,
    ) => Effect.Effect<FavoritesSet, LibraryStoreError>;
    /** Undo of an unstar: the songs [unstarred] are starred again since when they were. */
    readonly restoreStars: (
      unstarred: readonly UnstarredSong[],
    ) => Effect.Effect<RestoredStars, LibraryStoreError>;
    /** Starred tracks, most recently starred first, for Library › Favorites. */
    readonly listFavorites: Effect.Effect<readonly FavoriteRow[], LibraryStoreError>;
    /**
     * Library › Favorites: starred tracks and favorites without a file in one list,
     * most recently starred first (Core's `favoriteEntries`).
     */
    readonly listFavoriteEntries: Effect.Effect<
      readonly FavoriteEntry<FavoriteRow>[],
      LibraryStoreError
    >;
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
    /**
     * Stars songs the Library hasn't as favorites without a file (Core's
     * `NewFavoriteWithoutFile`), synced with the Wave account; each star moves
     * to the Library song once a download or scan brings it in (`saveBatch`).
     */
    readonly addFavoritesWithoutFile: (
      favorites: readonly NewFavoriteWithoutFile[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Every favorite without a file starred, newest star first. */
    readonly listFavoritesWithoutFile: Effect.Effect<
      readonly FavoriteWithoutFile[],
      LibraryStoreError
    >;
    /**
     * Unstars the favorites without a file [ids] (`yt:<videoId>` or a recording key), and gives
     * the stars it took off, for `restoreStars`.
     */
    readonly removeFavoritesWithoutFile: (
      ids: readonly string[],
    ) => Effect.Effect<readonly UnstarredSong[], LibraryStoreError>;
    /**
     * Keeps [songs] as disliked (Core's `DislikedSong`), each by its
     * `dislikeKey`; one disliked already keeps when it was.
     */
    readonly setDislikes: (
      songs: readonly Omit<DislikedSong, "dislikedAt">[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Forgets the dislikes kept under [keys]; returns those it removed, for `restoreDislikes`. */
    readonly removeDislikes: (
      keys: readonly string[],
    ) => Effect.Effect<readonly DislikedSong[], LibraryStoreError>;
    /** Undo of a removal: the songs [removed] are disliked again since when they were. */
    readonly restoreDislikes: (
      removed: readonly DislikedSong[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Every dislike kept, the newest first. */
    readonly listDislikes: Effect.Effect<readonly DislikedSong[], LibraryStoreError>;
    /** Every dislike with its Library song and saved cover, as Disliked songs lists them. */
    readonly listedDislikes: Effect.Effect<readonly ListedDislike<SongRow>[], LibraryStoreError>;
    /** The Library's songs the dislikes are about, each with its video (Core's `dislikedSongs` reads them). */
    readonly dislikedTracks: Effect.Effect<readonly DislikedTrack[], LibraryStoreError>;
    /** Song [trackId]'s file with its bitrate and size; null when gone or without a file. */
    readonly songFile: (trackId: number) => Effect.Effect<SongFile | null, LibraryStoreError>;
    /** Every Library file with its length, bitrate and size (Core's `qualityDowngradeSongs` weighs them). */
    readonly qualityFiles: Effect.Effect<readonly QualityFile[], LibraryStoreError>;
    /** The Tracks recorded as having no better copy in [direction]. This phone only. */
    readonly noBetterCopies: (
      direction: QualityDirection,
    ) => Effect.Effect<readonly number[], LibraryStoreError>;
    /** Records songs as having no better copy (Core's `noBetterCopies`), each once. */
    readonly rememberNoBetterCopies: (
      songs: readonly NoBetterCopy[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Library song [trackId] as its replacement takes it; null when gone or without a file. */
    readonly replacedTrack: (
      trackId: number,
    ) => Effect.Effect<ReplacedTrack | null, LibraryStoreError>;
    /**
     * A replacement's new file takes over Track [trackId] in place, keeping its id, favorites,
     * plays, playlist entries and recording key; "gone" when the Track was removed meanwhile.
     */
    readonly replaceTrackFile: (
      trackId: number,
      track: IndexedTrack,
      artworkRows: readonly IndexedArtwork[],
    ) => Effect.Effect<ReplacedFile, LibraryStoreError>;
    /**
     * Records that the files [paths] must go (`schema.fileDeletions`); the app's
     * `finishFileDeletions` deletes them. The swap records its old file itself.
     */
    readonly recordFileDeletions: (
      paths: readonly string[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** The files still recorded for deletion, oldest first; a file a Track holds is dropped from them. */
    readonly pendingFileDeletions: Effect.Effect<readonly string[], LibraryStoreError>;
    /** Clears the records of the files [paths]: deleted, or missing. */
    readonly forgetFileDeletions: (
      paths: readonly string[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /**
     * Notes that Deezer doesn't have the album of the music video downloaded as a song at [path]
     * (Core's `videoAlbumNotFound`): Fix Song asks no more.
     */
    readonly videoAlbumNotFound: (path: string) => Effect.Effect<void, LibraryStoreError>;
    /** The files the check for songs left twice pairs (Core's `replacementDuplicates`, `downloadDuplicates`). */
    readonly duplicateCheckFiles: Effect.Effect<readonly DuplicateCheckFile[], LibraryStoreError>;
    /**
     * Puts a song a replacement left twice back to one (`fixReplacementDuplicate`): the second
     * Track hands its history to the kept one and goes, the other file's deletion is recorded.
     * False when the Library changed meanwhile.
     */
    readonly fixReplacementDuplicate: (
      fix: DuplicateFixToApply,
    ) => Effect.Effect<boolean, LibraryStoreError>;
    /**
     * Library Health's Keep the Best, before the trash request (`mergeDuplicateGroups`): each
     * copy that goes hands its plays, star and playlist entries to the one that stays. A group
     * changed since the page read it is left out. Nothing leaves the Library.
     */
    readonly mergeDuplicateGroups: (
      groups: readonly DuplicateGroupToMerge[],
    ) => Effect.Effect<DuplicateGroupsMerged, LibraryStoreError>;
    /** Puts back what `mergeDuplicateGroups` moved, when Android kept the files. */
    readonly undoDuplicateMerges: (
      moved: readonly MovedHistory[],
    ) => Effect.Effect<void, LibraryStoreError>;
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
    /**
     * The Home tab: Recently Added, Recently Played, Most Played and
     * Favorites, of the songs in [scope] (Auto's: those with a file).
     */
    readonly home: (scope?: TrackScope) => Effect.Effect<HomeSections, LibraryStoreError>;
    /** Home's Recently Added: only songs entering or leaving the library change it. */
    readonly homeAdded: Effect.Effect<Pick<HomeSections, "recentlyAdded">, LibraryStoreError>;
    /** Home's Recently played (the latest plays' contexts) and Most Played (the all-time play totals). */
    readonly homePlays: Effect.Effect<HomePlays, LibraryStoreError>;
    /** Home's Favorites: stars change it. */
    readonly homeFavorites: Effect.Effect<Pick<HomeSections, "favorites">, LibraryStoreError>;
    /** The songs played in the mix [mix], each once, in the order they played: what its Recently played card plays again. */
    readonly contextSongs: (mix: PlayContext) => Effect.Effect<RecentSong[], LibraryStoreError>;
    /** The play recorded last, to pick back up when JS restarts while the player kept going. */
    readonly latestPlay: Effect.Effect<RecordedPlay | null, LibraryStoreError>;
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
    /**
     * Each track's counted plays within [window] (tracks still in the library),
     * in no order; with [trackIds], only those tracks'.
     */
    readonly trackPlayTotals: (
      window: StatsWindow,
      trackIds?: readonly number[],
    ) => Effect.Effect<readonly PlayTotals[], LibraryStoreError>;
    /**
     * Each song's counted plays within [window], streamed songs included, in
     * no order: a streamed song the Library has (by video id or recording
     * key) is that Library song's entry.
     */
    readonly songPlayTotals: (
      window: StatsWindow,
    ) => Effect.Effect<readonly SongPlayTotals[], LibraryStoreError>;
    readonly visibleArtwork: (
      input: Parameters<typeof songArtwork>[1],
    ) => Effect.Effect<ReturnType<typeof songArtwork>, LibraryStoreError>;
    /** The streamed songs [videoIds] as their latest plays had them, by video id. */
    readonly streamedSongsByIds: (
      videoIds: readonly string[],
    ) => Effect.Effect<ReadonlyMap<string, YtAlbumSong>, LibraryStoreError>;
    /**
     * Counted plays within [window] per album and credited artist (deleted
     * songs included; a collaboration in a row for each artist it credits), in
     * no order; Core's `albumPlayTotals` / `artistPlayTotals` group them.
     */
    readonly playedEntityTotals: (
      window: StatsWindow,
      limits?: PlayedEntityLimits,
    ) => Effect.Effect<PlayedEntityTotals, LibraryStoreError>;
    /** `playedEntityTotals`' artists, sharing Stats' replay when the windows match. */
    readonly playedArtistTotals: (
      window: StatsWindow,
      limit?: number,
    ) => Effect.Effect<PlayedEntityTotals["artists"], LibraryStoreError>;
    /** What the owner keeps (Library songs and playlists), for a light listener's follow suggestions. */
    readonly keptArtistSongs: Effect.Effect<KeptSongs<PlayedArtist>, LibraryStoreError>;
    readonly playedArtistSongs: (
      artistId: number,
      now: number,
    ) => Effect.Effect<PlayedArtistSongs, LibraryStoreError>;
    /**
     * What a Recap of [window] is computed from (Core's `recap`): its songs',
     * albums' and artists' counted plays, streamed plays included and credited
     * as Stats credits them, the songs' genres and the artists' first plays.
     */
    readonly recapPlays: (
      window: StatsWindow,
      includeStreamedGenres?: boolean,
    ) => Effect.Effect<RecapPlays, LibraryStoreError>;
    readonly creditedPlayTotals: (
      window: StatsWindow,
    ) => Effect.Effect<readonly CreditedPlayTotals[], LibraryStoreError>;
    /**
     * What the kept play totals owe (#1349: an upgrade's history, a changed
     * Library's credits) as steps for the scheduler's slices, each one
     * transaction at most; done once nothing is owed. A step's failure is
     * thrown from the steps.
     */
    readonly keptTotalsSteps: Effect.Effect<Generator<void, true>>;
    /** The albums with these ids, in no particular order; albums no longer in the library are left out. */
    readonly albumsByIds: (
      ids: readonly number[],
    ) => Effect.Effect<readonly AlbumRow[], LibraryStoreError>;
    /** The artists with these ids, in no particular order; artists without songs are left out. */
    readonly artistsByIds: (
      ids: readonly number[],
    ) => Effect.Effect<readonly ArtistRow[], LibraryStoreError>;
    /** The album and artist rows behind links to them, read ahead of a tap (`db/links.ts`). */
    readonly linkRows: (ids: LinkIds) => Effect.Effect<LinkRows, LibraryStoreError>;
    /**
     * The artists of [names] and the albums credited to them, found by index, and the album
     * [albumId] when given (`db/links.ts`).
     */
    readonly namedRows: (
      names: readonly string[],
      albumId?: number | null,
    ) => Effect.Effect<NamedRows, LibraryStoreError>;
    /**
     * The whole history's listening summed in one row, from the all-time play
     * totals (`play_totals`); Core's `summedListeningTotals` reads it.
     */
    readonly listeningSums: Effect.Effect<ListeningSums, LibraryStoreError>;
    /** Changes after every committed listening write, including progress and each sync page. */
    readonly listeningHistoryVersion: Pick<ExternalStore<number>, "get" | "subscribe">;
    /**
     * The lowest play id the history writes since `listeningHistoryVersion` was [version] may
     * have changed (#1622): 0 when any may have (a sync, or a version too old to tell),
     * `Number.MAX_SAFE_INTEGER` when they only added plays after every play on record, null
     * when nothing was written.
     */
    readonly listeningHistoryChangedFrom: (version: number) => number | null;
    /**
     * Lets SQLite refresh its planner statistics, sampling a bounded number of rows: those
     * it lacks once Wave has `opened` (after migrations), and those this session's reads
     * made stale when `leaving` for the background (`optimizeDatabase`).
     */
    readonly optimize: (when: "opened" | "leaving") => Effect.Effect<void, LibraryStoreError>;
    /** Legacy whole-history quarter sums, retained as a semantic control; UI uses bounded pages. */
    readonly countedListening: Effect.Effect<readonly CountedListening[], LibraryStoreError>;
    /** At most 512 raw events per indexed read, with Core's historical quarter-hour projection. */
    readonly countedListeningPage: (
      after: number,
    ) => Effect.Effect<CountedListeningPage, LibraryStoreError>;
    /** Candidate catalog songs due for local mood feature lookup. */
    readonly pendingDjMoodSongs: (
      after: string,
      now: number,
      requested?: readonly string[],
    ) => Effect.Effect<DjMoodLookupPage, LibraryStoreError>;
    /** Keeps feature matches permanently and misses for their retry window. */
    readonly keepDjMoodFeatures: (
      writes: readonly DjMoodFeatureWrite[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Cached ReccoBeats features by YouTube video id. */
    readonly djMoodFeatures: (
      videoIds: readonly string[],
    ) => Effect.Effect<
      ReadonlyMap<string, import("@wave/core").DjAudioFeatures>,
      LibraryStoreError
    >;
    /** Cached ReccoBeats features of every candidate catalog song, by YouTube video id (#1584). */
    readonly djCatalogMoodFeatures: () => Effect.Effect<
      ReadonlyMap<string, import("@wave/core").DjAudioFeatures>,
      LibraryStoreError
    >;
    /** Trusted Library recordings due for an idle lookup, prioritizing current demand. */
    readonly menuSoundGaps: (
      ids: readonly number[],
      videos: readonly string[],
    ) => Effect.Effect<ReturnType<typeof menuSoundGaps>, LibraryStoreError>;
    readonly missingMenuSound: (
      ids: readonly number[],
      videos: readonly string[],
      playlists: readonly number[],
    ) => Effect.Effect<boolean, LibraryStoreError>;
    readonly rememberSoundStreams: (
      songs: CatalogPage["songs"],
    ) => Effect.Effect<void, LibraryStoreError>;
    readonly pendingDjLibraryMoodSongs: (
      afterTrackId: number,
      now: number,
      demand?: { readonly paths: readonly string[]; readonly videos: readonly string[] },
    ) => Effect.Effect<readonly DjLibraryMoodSong[], LibraryStoreError>;
    /** Keeps Library songs' feature matches for their ISRC, and misses for their retry window. */
    readonly keepDjLibraryMoodFeatures: (
      writes: readonly DjLibraryMoodFeatureWrite[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Library songs' cached ReccoBeats features, by Track id as Core's candidates name it. */
    readonly streamTransitionProfiles: () => Effect.Effect<
      ReadonlyMap<string, import("@wave/core").TransitionSound>,
      LibraryStoreError
    >;
    readonly transitionProfiles: () => Effect.Effect<
      ReadonlyMap<string, import("@wave/core").TransitionSound>,
      LibraryStoreError
    >;
    readonly djLibraryMoodFeatures: () => Effect.Effect<
      ReadonlyMap<string, import("@wave/core").DjAudioFeatures>,
      LibraryStoreError
    >;
    /** Library tags and cached streamed answers by ranking id; pass the Fix songs online setting. */
    readonly songGenres: (
      ids: readonly (number | string)[],
      includeStreamedGenres?: boolean,
    ) => Effect.Effect<readonly RecapSongGenre[], LibraryStoreError>;
    /**
     * When each of these artists had their first counted play ever, deleted
     * songs included, in no order; artists never played are left out.
     */
    readonly artistFirstPlays: (
      ids: readonly number[],
    ) => Effect.Effect<readonly ArtistFirstPlay[], LibraryStoreError>;
    /**
     * What [artistId]'s page needs for its stats block (Core's `artistStats`),
     * read from that artist's songs and their plays alone: the songs in the
     * library whose credit names them, those songs' all-time listening
     * (deleted songs included) and their counted plays up to [now].
     */
    readonly artistPlays: (
      artistId: number,
      now: number,
    ) => Effect.Effect<ArtistPlays, LibraryStoreError>;
    /** The artists whose photo is due for a lookup now (Core's `artistPhotoLookups`). */
    readonly artistPhotoLookups: Effect.Effect<readonly ArtistPhotoLookup[], LibraryStoreError>;
    /** Records how an artist's photo lookup went, by artist key. */
    readonly recordArtistPhoto: (
      artistKey: string,
      record: ArtistPhotoRecord,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Every downloaded artist photo. */
    readonly listArtistPhotos: Effect.Effect<readonly ArtistPhotoRow[], LibraryStoreError>;
    /** Forgets every artist photo and miss (the files are deleted by the caller). */
    readonly clearArtistPhotos: Effect.Effect<void, LibraryStoreError>;
    /** What YouTube Music last answered for an artist's page section, by artist key; null for nothing. */
    readonly ytArtist: (
      artistKey: string,
    ) => Effect.Effect<YtArtistSaved<NativeYtSong> | null, LibraryStoreError>;
    /** Saves YouTube Music's answer for an artist's page section, replacing the last one. */
    readonly saveYtArtist: (
      artistKey: string,
      saved: YtArtistSaved<NativeYtSong>,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Records that the owner changed the synced preference [key] on this phone, now. */
    readonly stampPreference: (key: string) => Effect.Effect<void, LibraryStoreError>;
    /** Records that the owner saved, changed or deleted ([deleted]) the Look [id] on this phone, now. */
    readonly stampLook: (id: string, deleted: boolean) => Effect.Effect<void, LibraryStoreError>;
    /** Stamps the saved Looks of [ids] that have no stamp yet (kept before Looks synced). */
    readonly stampLooksKept: (ids: readonly string[]) => Effect.Effect<void, LibraryStoreError>;
    /**
     * Syncs the Library with the Wave account signed in (`syncCycle`): pulls,
     * pushes what changed here, and pulls again after a push. Fails where a
     * request failed; what was done by then stays done.
     */
    readonly syncWithAccount: (
      input: Omit<SyncCycleInput, "db" | "splits" | "historyChanged">,
    ) => Effect.Effect<SyncCycleResult, LibraryStoreError>;
    /**
     * Signed out: the Library leaves the account (the next sign-in joins
     * anew) and its missing songs go (`signOut`).
     */
    readonly leaveAccount: Effect.Effect<void, LibraryStoreError>;
    /**
     * Syncs the collaborative playlist [playlistId] alone, for its page in sight
     * (`syncCollaborativePlaylist`): nothing for an ordinary playlist.
     */
    readonly syncCollaborativePlaylist: (
      input: Omit<SyncCycleInput, "db" | "splits" | "historyChanged">,
      playlistId: number,
    ) => Effect.Effect<SyncCycleResult, LibraryStoreError>;
    /** The playlist [playlistId] was opened: its changed mark goes, on this device. */
    readonly markCollaborationSeen: (playlistId: number) => Effect.Effect<void, LibraryStoreError>;
    /** The playlists that became the member's own copy and whose page hasn't said so yet. */
    readonly privateCopyNotices: Effect.Effect<readonly number[], LibraryStoreError>;
    /** The page of [playlistId] said once that it is now the member's own copy. */
    readonly dismissPrivateCopyNotice: (
      playlistId: number,
    ) => Effect.Effect<void, LibraryStoreError>;
    /**
     * The playlist here of the collaborative playlist [syncId] (an invite just joined); null
     * while no pull has brought it.
     */
    readonly joinedPlaylistId: (syncId: string) => Effect.Effect<number | null, LibraryStoreError>;
    /** The invites the account received, newest first, each with its playlist's preview. */
    readonly receivedInvites: Effect.Effect<readonly InvitePreview[], LibraryStoreError>;
    /** The invite to the playlist [syncId] was answered: it leaves at once. */
    readonly forgetReceivedInvite: (syncId: string) => Effect.Effect<void, LibraryStoreError>;
    /**
     * Keeps [invites] as the received invites of [account] (the background check pulled them),
     * in place of the ones held; true when that changed them. Nothing is kept while the Library
     * hasn't joined [account]: its sync pulls them once it has.
     */
    readonly keepReceivedInvites: (
      account: string,
      invites: readonly PlaylistInvite[],
    ) => Effect.Effect<boolean, LibraryStoreError>;
    /**
     * What the Lyrics view saved for a non-D song's video (Core's
     * `SavedLyrics`): lyrics it found online, or a miss; null for nothing.
     */
    readonly savedLyrics: (videoId: string) => Effect.Effect<SavedLyrics | null, LibraryStoreError>;
    /** Saves [saved] for [videoId], replacing what was saved before. This phone only. */
    readonly keepSavedLyrics: (
      videoId: string,
      saved: SavedLyrics,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Drops what was saved for [videoIds] (their lyrics are in a file now). */
    readonly forgetSavedLyrics: (
      videoIds: readonly string[],
    ) => Effect.Effect<void, LibraryStoreError>;
    /**
     * What the Lyrics view's online search for the Library track [trackId]
     * goes by, and when it last found nothing; null for no such track.
     */
    readonly lyricsSearchTrack: (
      trackId: number,
    ) => Effect.Effect<LyricsSearchTrack | null, LibraryStoreError>;
    /** Remembers that the search for [trackId] found nothing at [checkedAt]; null forgets it. This phone only. */
    readonly keepLyricsMiss: (
      trackId: number,
      checkedAt: number | null,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** A page of existing Library files whose lyrics have not been indexed yet. */
    readonly lyricsIndexPage: (
      afterId: number,
      limit: number,
    ) => Effect.Effect<readonly LyricsIndexTarget[], LibraryStoreError>;
    /** Current file and has-lyrics flag for a track changed by a scan or tag write. */
    readonly lyricsIndexTarget: (
      trackId: number,
    ) => Effect.Effect<LyricsIndexTarget | null, LibraryStoreError>;
    /** A bounded page of indexed rows whose file/lyrics flag became stale. */
    readonly staleLyricsIndexPage: (
      afterId: number,
      limit: number,
    ) => Effect.Effect<readonly LyricsIndexTarget[], LibraryStoreError>;
    /** Track id currently using a file path, if any. */
    readonly lyricsTrackIdAtPath: (path: string) => Effect.Effect<number | null, LibraryStoreError>;
    /**
     * Stores timestamp-free lyrics and their searchable word positions, local to
     * this phone. Empty lyrics mark the file checked; null removes the song.
     */
    readonly keepLyricsSearchText: (
      trackId: number,
      lyrics: string | null,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** Indexed phrase candidates; Core finds their matching line and highlight ranges. */
    readonly searchLyrics: (
      query: string,
    ) => Effect.Effect<readonly LyricsCandidate[], LibraryStoreError>;
    /** Indexed saved streamed-song lyrics that may contain [query]. */
    readonly searchSavedLyrics: (
      query: string,
    ) => Effect.Effect<readonly SavedLyricsCandidate[], LibraryStoreError>;
    /** A bounded page of found saved lyrics still to backfill into Search. */
    readonly savedLyricsSearchIndexPage: (
      afterVideoId: string,
      limit: number,
    ) => Effect.Effect<readonly SavedLyricsCandidate[], LibraryStoreError>;
    /** Adds a pre-migration saved lyric to Search's word index. */
    readonly indexSavedLyricsSearchText: (
      candidate: SavedLyricsCandidate,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** The playlists' entries that aren't Library songs, with when each was added (Home's mixes). */
    readonly playlistedSongs: Effect.Effect<readonly MixPlaylistEntry[], LibraryStoreError>;
    /**
     * The videos of the songs streamed, in a playlist, or downloaded and
     * played or in a playlist: a mix's re-blend leaves its new songs among
     * them out (Core's `discoverMixKeep`).
     */
    readonly knownVideos: Effect.Effect<readonly string[], LibraryStoreError>;
    /**
     * Which of [videoIds] are among `knownVideos`, each once: the hits only,
     * each source asked through its index for just these (#1583).
     */
    readonly knownAmong: (
      videoIds: readonly string[],
    ) => Effect.Effect<readonly string[], LibraryStoreError>;
    /**
     * Adds what a radio or an artist page brought at [at] to the candidate
     * catalog (Core's `catalogSeen`), and takes out what leaves
     * (`catalogLeaving`). This phone only.
     */
    readonly addCandidates: (
      page: CatalogPage,
      at: number,
    ) => Effect.Effect<void, LibraryStoreError>;
    /** The candidate catalog: every song with the radios that brought it. */
    /** ti-compatible taste projections for the subsequent #593 source migration. */
    /** Artist identity only; unused orphan identities cannot affect the song mapper. */
    readonly tasteArtistsPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof tasteArtistsPage>, LibraryStoreError>;
    readonly tastePlaysPage: (
      after: GraphPlayCursor,
    ) => Effect.Effect<ReturnType<typeof tastePlaysPage>, LibraryStoreError>;
    readonly tasteFavoritesPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof tasteFavoritesPage>, LibraryStoreError>;
    /** The favorites without a file, with their songs' artists: bounded by the account's favorites. */
    readonly tasteFavoritesWithoutFile: Effect.Effect<
      ReturnType<typeof tasteFavoritesWithoutFile>,
      LibraryStoreError
    >;
    readonly tasteDownloadsPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof tasteDownloadsPage>, LibraryStoreError>;
    /** A page of the streamed plays' kept totals (`streamed_totals`), by rowid. */
    readonly mixStreamedPlaysPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof mixStreamedPlaysPage>, LibraryStoreError>;
    /** A page of the Library's credits as written, by track id, to split streamed credits with. */
    readonly mixCreditNamesPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof mixCreditNamesPage>, LibraryStoreError>;
    readonly mixPlaylistedPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof mixPlaylistedPage>, LibraryStoreError>;
    readonly mixCreditPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof mixCreditPage>, LibraryStoreError>;
    readonly mixSongsPage: (
      after: number,
      options?: { readonly genres?: boolean },
    ) => Effect.Effect<ReturnType<typeof mixSongsPage>, LibraryStoreError>;
    readonly mixArtistsPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof mixArtistsPage>, LibraryStoreError>;
    readonly mixHistoryPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof mixHistoryPage>, LibraryStoreError>;
    readonly graphRadioPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof graphRadioPage>, LibraryStoreError>;
    readonly graphCatalogPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof graphCatalogPage>, LibraryStoreError>;
    readonly mixCatalogPage: (
      after: number,
    ) => Effect.Effect<ReturnType<typeof mixCatalogPage>, LibraryStoreError>;
    /**
     * Home's mix build reads each source whole, one read a source, off the JS
     * thread (#1351): the same rows, in the same order, as all of its pages.
     */
    readonly mixSongs: Effect.Effect<ReturnType<typeof mixSongs>, LibraryStoreError>;
    readonly mixArtists: Effect.Effect<ReturnType<typeof mixArtists>, LibraryStoreError>;
    /**
     * `mixSongs` and `mixArtists` in the song list's and the artist list's orders, ordered by
     * SQLite (#1588): Home's mix inputs take them as they come.
     */
    readonly mixSongsInOrder: Effect.Effect<ReturnType<typeof mixSongsInOrder>, LibraryStoreError>;
    readonly mixArtistsInOrder: Effect.Effect<
      ReturnType<typeof mixArtistsInOrder>,
      LibraryStoreError
    >;
    /** Each Library song's counted plays started by [now], summed (`mixHistoryPage`'s rows). */
    readonly mixPlayTotals: (
      now: number,
    ) => Effect.Effect<ReturnType<typeof mixPlayTotals>, LibraryStoreError>;
    /** The recording keys of the Library songs' plays, each once. */
    readonly mixPlayedRecordingKeys: Effect.Effect<readonly string[], LibraryStoreError>;
    readonly mixCredits: Effect.Effect<ReturnType<typeof mixCredits>, LibraryStoreError>;
    readonly mixStreamedPlays: Effect.Effect<
      ReturnType<typeof mixStreamedPlays>,
      LibraryStoreError
    >;
    readonly mixCreditNames: Effect.Effect<readonly string[], LibraryStoreError>;
    readonly mixPlaylisted: Effect.Effect<ReturnType<typeof mixPlaylisted>, LibraryStoreError>;
    /**
     * What a kept mix build reads again after a write (#1553): the plays of
     * the songs played, the entries of the playlists edited (null: every one).
     */
    readonly mixPlayTotalsOf: (
      now: number,
      trackIds: readonly number[],
    ) => Effect.Effect<ReturnType<typeof mixPlayTotalsOf>, LibraryStoreError>;
    readonly mixPlayedRecordingKeysOf: (
      trackIds: readonly number[],
    ) => Effect.Effect<readonly string[], LibraryStoreError>;
    readonly mixCreditsOf: (
      trackIds: readonly number[],
    ) => Effect.Effect<ReturnType<typeof mixCreditsOf>, LibraryStoreError>;
    readonly mixPlaylistedRowsOf: (
      playlistIds: readonly number[] | null,
    ) => Effect.Effect<ReturnType<typeof mixPlaylistedRowsOf>, LibraryStoreError>;
    /** The whole candidate catalog, and its radios, each as one page. */
    readonly mixCatalog: Effect.Effect<ReturnType<typeof mixCatalog>, LibraryStoreError>;
    readonly streamedSongGenres: (
      videoIds: readonly string[],
    ) => Effect.Effect<ReturnType<typeof streamedSongGenres>, LibraryStoreError>;
    /** The genre hints of the streams [videoIds], by video id: for the Genre mixes only. */
    readonly streamGenreHints: (
      videoIds: readonly string[],
    ) => Effect.Effect<ReadonlyMap<string, readonly string[]>, LibraryStoreError>;
    /**
     * What Magic Queue knows of the streams [videoIds]' genres, by video id (Core's
     * `StreamGenres`): their own, else their classification's hints.
     */
    readonly streamGenres: (
      videoIds: readonly string[],
    ) => Effect.Effect<ReadonlyMap<string, StreamGenres>, LibraryStoreError>;
    /**
     * Starts the genre classification's background pass on this phone's Library (#2105): every
     * read and write it makes waits for a free turn (`options.turn`).
     */
    readonly startGenres: (options: Omit<PhoneGenresOptions, "db">) => Effect.Effect<GenrePass>;
    readonly graphRadios: Effect.Effect<ReturnType<typeof graphRadios>, LibraryStoreError>;
    readonly graphSimilarPage: (
      after: string | null,
    ) => Effect.Effect<GraphPage<YtArtistSimilar, string>, LibraryStoreError>;
    readonly graphPlayPage: (
      after: GraphPlayCursor,
    ) => Effect.Effect<GraphPage<GraphPlay, GraphPlayCursor>, LibraryStoreError>;
    /** Every play as the artist graph reads it, in one read (Home's mix build, #1351). */
    readonly graphPlays: Effect.Effect<readonly GraphPlay[], LibraryStoreError>;
    /** The plays after [after] as the kept artist graph takes them in, in one read (#1587). */
    readonly graphPlaysAfter: (
      after: GraphPlayCursor,
    ) => Effect.Effect<ReturnType<typeof graphPlaysAfter>, LibraryStoreError>;
    /** The catalog songs [videoIds] with their radios, as a kept catalog reads them again (#1587). */
    readonly mixCatalogOf: (
      videoIds: readonly string[],
    ) => Effect.Effect<ReturnType<typeof mixCatalogOf>, LibraryStoreError>;
    readonly candidateCatalog: Effect.Effect<readonly CatalogSong[], LibraryStoreError>;
    /** How many radios brought each of [videoIds], grouped in one read (`radioPopularity`, #1582). */
    readonly candidateRadioCounts: (
      videoIds: readonly string[],
    ) => Effect.Effect<readonly RadioCount[], LibraryStoreError>;
    /**
     * Every saved YT Music artist page's artist with who "Fans might also
     * like", in the page's order (the artist graph's similar artists).
     */
    readonly ytArtistSimilar: Effect.Effect<readonly YtArtistSimilar[], LibraryStoreError>;
    /** The account's collaborative playlists on this device, as their menu reads and writes them. */
    readonly collaborations: CollaborationStore<LibraryStoreError>;
  }
>()("@wave/mobile/library/LibraryStore") {}

/**
 * A settle step's size: summing or crediting 2 songs, seeding 250 of an
 * upgrade's plays, or counting again 24 days a write to the history marked
 * owed, one transaction each. At 12,000 songs on the desktop each
 * takes under 8 ms (`bench/keptPlayTotals.ts`).
 */
const KEPT_TOTALS_STEP = { songs: 2, plays: 250, days: 24 };
/** The block log's name for the steps that sum the play history while the kept totals settle. */
const PLAY_TOTALS_FALLBACK = "play totals fallback";
/** The block log's name for a read's own steps: its replay's (`backgroundWork.ts`). */
const LIBRARY_READ_REPLAY = "Library read replay";

/** A synchronous write on the JS thread, named for the block log (`runLibraryWrite`). */
const writeAttempt = <A>(operation: string, run: () => A): Effect.Effect<A, LibraryStoreError> =>
  Effect.try({
    try: () => runLibraryWrite(operation, run),
    catch: (cause) => new LibraryStoreError({ operation, cause }),
  });

const now = () => performance.now();

const make = Effect.gen(function* () {
  const db = yield* ClientDatabase;
  // Library reads leave the JS thread on the read connections (#1348).
  const { reads, initializeReleaseAnswers } = yield* SqliteDriver;
  // Release-answer migration is cache upkeep. Keep it off Library construction so a KV or
  // SQLite migration failure cannot prevent the Library from starting; a failure retries next launch.
  if (reads !== undefined) initializeReleaseAnswers?.(db, reads);
  // Callers asking for the same read at once share one replay (#1452).
  const replays = reads === undefined ? undefined : sharedReplays(reads, now);

  // A read on this connection, on the JS thread: tests and desktop benches, the reads
  // that must finish in their task (`SyncLibraryReads`) and the few that can't replay.
  const readHere = <A>(
    operation: string,
    run: (db: LibraryDatabase) => A,
    rows?: (result: A) => number,
  ): A => timeLibraryRead(operation, () => run(db), rows);

  const readOffThread = async <A>(
    replay: NonNullable<typeof replays>,
    operation: string,
    run: (db: LibraryDatabase) => A,
    rows: ((result: A) => number) | undefined,
    wait: ReplayWait | undefined,
  ): Promise<A> => {
    let replayed: ReplayedRead<A>;
    try {
      replayed = await replay(run, wait);
    } catch (cause) {
      // The synchronous read is the reference: it gives the result, or the error, it
      // always did. A read that can't replay is named once in the app log.
      if (cause instanceof NotReplayable) readsHere(operation, cause);
      return readHere(operation, run, rows);
    }
    heldLibraryRead(operation, replayed.heldMs, replayed.value, rows);
    return replayed.value;
  };

  // A read whose working out is Core's steps (#1451): off the thread, the statements
  // replay, then the steps run in replay slices named [slice] in the block log, so the work
  // holds the thread no longer than its rows' mapping. On this connection, the read and its
  // steps run whole.
  const readSteppedOffThread = async <R, A>(
    replay: NonNullable<typeof replays>,
    operation: string,
    slice: string,
    read: (db: LibraryDatabase) => R,
    steps: (read: R) => Generator<void, A>,
    rows: ((result: A) => number) | undefined,
    wait: ReplayWait | undefined,
  ): Promise<A> => {
    let replayed: ReplayedRead<R>;
    try {
      replayed = await replay(read, wait);
    } catch (cause) {
      if (cause instanceof NotReplayable) readsHere(operation, cause);
      return readHere(operation, (here) => finishSteps(steps(read(here))), rows);
    }
    const worked = await finishReplaySteps(steps(replayed.value), now, slice, wait);
    heldLibraryRead(operation, replayed.heldMs + worked.heldMs, worked.value, rows);
    return worked.value;
  };

  // A read on this connection ([here]) in the tests, the desktop benches and the reads that
  // must finish in their task (`SyncLibraryReads`), else replayed off the thread ([offThread]):
  // a background job's (`BackgroundReads`) waiting out a menu press before each JS step (#1652).
  const readBoundary = <A>(
    operation: string,
    here: () => A,
    offThread: (replay: NonNullable<typeof replays>, wait: ReplayWait | undefined) => Promise<A>,
  ): Effect.Effect<A, LibraryStoreError> =>
    Effect.flatMap(Effect.service(SyncLibraryReads), (sync) =>
      sync || replays === undefined
        ? Effect.try({
            try: here,
            catch: (cause) => new LibraryStoreError({ operation, cause }),
          })
        : Effect.flatMap(Effect.service(BackgroundReads), (background) =>
            Effect.tryPromise({
              try: () => offThread(replays, background ? backgroundReadWait : undefined),
              catch: (cause) => new LibraryStoreError({ operation, cause }),
            }),
          ),
    );
  // Every read shares this boundary: [run] reads through the database it's handed, which
  // each read names `db` too, so the main connection is out of its reach.
  // Row counts are inspected only on the slow path; named bundles count the rows
  // they actually returned.
  const attempt = <A>(
    operation: string,
    run: (db: LibraryDatabase) => A,
    rows?: (result: A) => number,
  ): Effect.Effect<A, LibraryStoreError> =>
    readBoundary(
      operation,
      () => readHere(operation, run, rows),
      (replay, wait) => readOffThread(replay, operation, run, rows, wait),
    );
  // `attempt` for a read whose working out runs in steps (`readSteppedOffThread`).
  const attemptStepped = <R, A>(
    operation: string,
    slice: string,
    read: (db: LibraryDatabase) => R,
    steps: (read: R) => Generator<void, A>,
    rows?: (result: A) => number,
  ): Effect.Effect<A, LibraryStoreError> =>
    readBoundary(
      operation,
      () => readHere(operation, (d) => finishSteps(steps(read(d))), rows),
      (replay, wait) => readSteppedOffThread(replay, operation, slice, read, steps, rows, wait),
    );
  // One read function per input (#1589): a replay fetches ahead what the same function read
  // last time, so a read made anew on each call ran each of its statements in a pass of its own.
  const keptReads = <I, A>(
    keyOf: (input: I) => string,
    make: (input: I) => (db: LibraryDatabase) => A,
  ) => {
    const made = new Map<string, (db: LibraryDatabase) => A>();
    return (input: I): ((db: LibraryDatabase) => A) => {
      const key = keyOf(input);
      const kept = made.get(key);
      if (kept !== undefined) {
        made.delete(key);
        made.set(key, kept);
        return kept;
      }
      const read = make(input);
      made.set(key, read);
      if (made.size > 8) made.delete(made.keys().next().value!);
      return read;
    };
  };
  const playedEntitiesRead = keptReads(
    ({ window, limit, albums }: { window: StatsWindow; limit: number; albums: boolean }) =>
      `${window.from}:${window.to}:${limit}:${albums}`,
    ({ window, limit, albums }) =>
      (db) =>
        playedTotalsRead(db, window, albums, limit, limit),
  );
  const recapRead = keptReads(
    (input: { window: StatsWindow; includeStreamedGenres: boolean }) =>
      `${input.window.from}:${input.window.to}:${input.includeStreamedGenres}`,
    ({ window, includeStreamedGenres }) =>
      (db) =>
        recapPlays(db, window, includeStreamedGenres),
  );
  // Home and Stats can start the same ranking a few ticks apart. Only a running read
  // can absorb that clock skew. A completed sliding window may already have lost a play.
  const JOIN_SKEW_MS = 1_000;
  type TotalsRead = Effect.Effect<PlayedEntityTotals, LibraryStoreError>;
  type Ranking = { read: TotalsRead; period: string; to: number; pending: boolean };
  const playedTotalsCache = new Map<string, Ranking>();
  const memoizedPlayedTotals = (
    window: StatsWindow,
    { albums = Infinity, artists = Infinity }: PlayedEntityLimits = {},
  ): TotalsRead =>
    Effect.gen(function* () {
      // The mix builder and follow suggestions use a separate, open-ended artist window.
      const withAlbums = albums > 0 || window.to !== EVERY_PLAY.to;
      const limit = Math.max(withAlbums ? STATS_SEE_ALL : 0, albums, artists);
      const stamp = writesNow();
      const duration = window.from === null ? "all" : window.to - window.from;
      const period = `${duration}:${stamp}:${withAlbums}:${limit}`;
      const key = `${period}:${window.from}:${window.to}`;
      let ranking = playedTotalsCache.get(key);
      if (ranking === undefined && stamp !== null) {
        for (const running of playedTotalsCache.values()) {
          if (
            running.pending &&
            running.period === period &&
            Math.abs(running.to - window.to) <= JOIN_SKEW_MS
          ) {
            ranking = running;
            break;
          }
        }
      }
      if (ranking === undefined) {
        const read = attemptStepped(
          withAlbums ? "sum up played albums and artists" : "sum up played artists",
          PLAY_TOTALS_FALLBACK,
          playedEntitiesRead({ window, limit, albums: withAlbums }),
          playedTotalsSteps,
        );
        // Publish before starting. A failed or interrupted read must never block a retry.
        const shared: TotalsRead = yield* Effect.cached(
          Effect.onExit(read, (exit) =>
            Effect.sync(() => {
              const current = playedTotalsCache.get(key);
              if (current?.read !== shared) return;
              if (Exit.isSuccess(exit)) current.pending = false;
              else playedTotalsCache.delete(key);
            }),
          ),
        );
        ranking = { read: shared, period, to: window.to, pending: true };
      }
      // A join is not a result for the joining window. Keep only the original exact key.
      if (stamp !== null && ranking.to === window.to) {
        playedTotalsCache.delete(key);
        playedTotalsCache.set(key, ranking);
        if (playedTotalsCache.size > 8)
          playedTotalsCache.delete(playedTotalsCache.keys().next().value!);
      }
      const result = yield* ranking.read;
      return {
        albums: albums < result.albums.length ? result.albums.slice(0, albums) : result.albums,
        artists:
          artists < result.artists.length ? result.artists.slice(0, artists) : result.artists,
      };
    });
  const playlistOpeningRead = keptReads(
    ({ id, scope }: { readonly id: number; readonly scope: TrackScope | undefined }) =>
      `${id}:${scope}`,
    ({ id, scope }) =>
      (db) =>
        readPlaylistOpening(db, id, scope),
  );
  const playlistOpeningSummaryRead =
    (
      opened: OpenedPlaylist | null,
    ): ((db: LibraryDatabase) => ReturnType<typeof finishPlaylistOpening>) =>
    (db) =>
      finishPlaylistOpening(db, opened);
  // The Library's credits and their splitter, kept between saves.
  const splits = creditSplits();
  // Every write on this connection and others, as SQLite counts them: a scan's cleanup
  // (`filesGone`) with nothing written since the last one has nothing left to do.
  const writes = () => databaseWrites(db);
  // The song list as last read, with the writes it was read after (#1588): Home's mix inputs
  // take it while nothing was written since, rather than read every song again.
  let songList: { readonly at: string; readonly songs: readonly SongRow[] } | null = null;
  const writesNow = (): string | null => {
    try {
      return writes();
    } catch {
      return null;
    }
  };
  // Null until this process cleans up: a save before it started may have left something.
  let prunedAt: string | null = null;
  // The taste sources' write stamp, made on its first read or by the upkeep, whichever is first.
  let tasteWatched = false;
  const watchTaste = Effect.try({
    try: () => {
      if (tasteWatched) return;
      watchTasteSources(db);
      tasteWatched = true;
    },
    catch: (cause) => new LibraryStoreError({ operation: "watch the taste sources", cause }),
  });
  // After the upgrade that brought credits in, the Library is re-filed under each credited
  // artist from the tags already stored (no rescan); after the one that brought Wave accounts
  // in, every song (and its plays) gets its recording key and its titles. All three stay in the
  // opening: matching a song and recovering downloads read them, and once done they cost under
  // 3 ms together (the first title pass after its update is the one slow run).
  yield* Effect.try({
    try: () => relinkCreditsIfUnlinked(db, splits),
    catch: (cause) => new LibraryStoreError({ operation: "split artist credits", cause }),
  });
  yield* Effect.try({
    try: () => keyRecordings(db),
    catch: (cause) => new LibraryStoreError({ operation: "key the Library's songs", cause }),
  });
  // Every file and play has its song (#2468): the migration links them all, and this links
  // whatever a write left without one: a pass over the files and an indexed read otherwise.
  // A pull's plays left unlinked (the app closed before its sync linked them) link in one
  // commit, not one per statement.
  yield* Effect.try({
    try: () => db.transaction((tx) => linkSongs(tx)),
    catch: (cause) => new LibraryStoreError({ operation: "link the Library's songs", cause }),
  });
  // Every playlist item has its song (#2475): triggers link most as they're written, and this
  // links the rest (a video or listed song no song had yet), an indexed read once each has one.
  yield* Effect.try({
    try: () => linkPlaylistItemSongs(db),
    catch: (cause) => new LibraryStoreError({ operation: "link playlist items' songs", cause }),
  });
  yield* Effect.tryPromise({
    try: () => backfillRecordingTitles(db),
    catch: (cause) => new LibraryStoreError({ operation: "key recording titles", cause }),
  });
  // The taste sources' write stamp used to be made while the first `appRuntime` use built this
  // layer, on the JS thread before the first screen (#1359): a startup job makes it once the
  // first screen settles (`app/_layout.tsx`, "libraryUpkeep"), or the first taste read does.
  let upkept = false;
  /** When this session last pruned the candidate catalog (`catalogPruneDue`). */
  let catalogPrunedAt: number | null = null;
  const startupUpkeep = Effect.gen(function* () {
    if (upkept) return;
    upkept = true;
    yield* watchTaste;
  });

  const listeningHistoryVersion = makeExternalStore(0);
  // The lowest play id each recent history write may have changed, by the version it made
  // (`listeningHistoryChangedFrom`, #1622); 0: any play.
  const historyChanges: { readonly version: number; readonly from: number }[] = [];
  const historyChanged = (from = 0) => {
    historyChanges.push({ version: listeningHistoryVersion.get() + 1, from });
    if (historyChanges.length > 64) historyChanges.shift();
    listeningHistoryVersion.update((value) => value + 1);
  };
  const listeningHistoryChangedFrom = (version: number): number | null => {
    if (version >= listeningHistoryVersion.get()) return null;
    if (historyChanges.length === 0 || historyChanges[0]!.version > version + 1) return 0;
    let from = Number.MAX_SAFE_INTEGER;
    for (const change of historyChanges)
      if (change.version > version) from = Math.min(from, change.from);
    return from;
  };
  /** A history write; [from]: the lowest play id it may change, from its result. */
  const historyWrite = <A>(operation: string, run: () => A, from: (result: A) => number) =>
    writeAttempt(operation, run).pipe(
      Effect.tap((result) => Effect.sync(() => historyChanged(from(result)))),
    );

  /** The lowest of the plays [ids]; past every play when there are none. */
  const lowestPlay = (ids: readonly number[]): number =>
    ids.reduce((lowest, id) => Math.min(lowest, id), Number.MAX_SAFE_INTEGER);

  // Favorites' Last played (#2406): the history's part of the last read, kept while
  // [playsVersion] stands. A counted play's end, a removal, an import and plays written elsewhere
  // (a pull) move it on.
  let playsVersion = 0;
  let countedPlays: { readonly version: number; readonly plays: FavoritePlays } | null = null;
  let lastFavoritePlays: FavoritePlays | undefined;
  const countedPlaysListeners = new Set<() => void>();
  const countedPlaysChanged = (): void => {
    playsVersion++;
    for (const listener of countedPlaysListeners) listener();
  };
  const readFavoritePlays = Effect.suspend(() => {
    const version = playsVersion;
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
        if (version === playsVersion) countedPlays = { version, plays: counted };
        lastFavoritePlays = plays;
        return plays;
      },
    );
  });

  return LibraryStore.of({
    followShowCache: attempt("read shows", (db) => readFollowShows(db)),
    saveFollowShows: (row) => writeAttempt("save shows", () => saveFollowShows(db, row)),
    markShowNotified: (id) =>
      writeAttempt("claim show", () => markShowNotified(db, id, Date.now())).pipe(
        Effect.tap((claimed) => Effect.sync(() => claimed && followSaved())),
      ),
    followReleaseCache: attempt("read follow release cache", (db) => readFollowReleases(db)),
    saveFollowReleases: (key, releases, checkedAt, deezerId) =>
      writeAttempt("save follow releases", () =>
        saveFollowReleases(db, key, releases, checkedAt, deezerId),
      ),
    releaseDeezerIds: attempt("read release Deezer ids", (db) => readReleaseDeezerIds(db)),
    hideFollowRelease: (key) =>
      writeAttempt("hide follow release", () => hideFollowRelease(db, key, Date.now())).pipe(
        Effect.tap(() => Effect.sync(followSaved)),
      ),
    followReleaseListening: (releases) =>
      attempt("read release listening", (db) => followReleaseListening(db, releases)),
    listFollows: attempt("list follows", (db) => selectFollows(db)),
    countFollows: attempt("count follows", (db) => countFollows(db)),
    getFollow: (name) => attempt("read follow", (db) => selectFollow(db, name)),
    setFollow: (target, level) =>
      writeAttempt("follow artist", () => saveFollow(db, target, level, Date.now())).pipe(
        Effect.tap((changed) => Effect.sync(() => changed && followSaved())),
        Effect.asVoid,
      ),
    unfollow: (name) =>
      writeAttempt("unfollow artist", () => removeFollow(db, name, Date.now())).pipe(
        Effect.tap(() => Effect.sync(followSaved)),
      ),
    restoreFollow: (follow) =>
      writeAttempt("restore follow", () => restoreFollow(db, follow, Date.now())).pipe(
        Effect.tap((changed) => Effect.sync(() => changed && followSaved())),
        Effect.asVoid,
      ),
    dismissedFollowSuggestions: attempt("read dismissed suggestions", (db) =>
      selectDismissedFollowSuggestions(db),
    ),
    dismissFollowSuggestion: (key) =>
      writeAttempt("dismiss suggestion", () => dismissFollowSuggestion(db, key, Date.now())).pipe(
        Effect.tap(() => Effect.sync(followSaved)),
      ),
    undoFollowSuggestionDismissal: (key) =>
      writeAttempt("undo suggestion dismissal", () =>
        undoFollowSuggestionDismissal(db, key, Date.now()),
      ).pipe(Effect.tap(() => Effect.sync(followSaved))),
    listeningHistoryVersion,
    listeningHistoryChangedFrom,
    optimize: (when) => writeAttempt("optimize the database", () => optimizeDatabase(db, when)),
    ensureDefaultRoot: (path) =>
      writeAttempt("set up scan roots", () => ensureDefaultRoot(db, path)),

    listRoots: attempt("list music folders", (db) => listRoots(db)),

    addRoot: (path, drop) => writeAttempt("add a music folder", () => addRoot(db, path, drop)),

    removeRoot: (path) =>
      writeAttempt("remove a music folder", () => removeRootSync(db, splits, path)),

    excludedFolders: attempt("read excluded folders", (db) => excludedFolders(db)),

    saveBatch: (tracks, artworkRows, moves = [], options) =>
      writeAttempt("save scanned tracks", () =>
        saveBatch(db, splits, tracks, artworkRows, moves, Date.now(), options),
      ).pipe(Effect.tap(() => Effect.sync(() => publishSavedRecordings(tracks)))),

    saveTagEdit: (tracks, artworkRows) =>
      writeAttempt("save written tags", () => {
        const paths = tracks.map((track) => track.path);
        const before = selectFiledUnder(db, paths);
        const saved = saveBatch(db, splits, tracks, artworkRows, [], Date.now(), {
          linkEntries: false,
        });
        db.transaction((tx) => pruneLeftBy(tx, splits, paths, before));
        return saved;
      }).pipe(Effect.tap(() => Effect.sync(() => publishSavedRecordings(tracks)))),

    // The whole Library's link reads off the JS thread and matches in steps; its write runs the
    // whole link again only if playlists' entries changed in between (#1436). It keeps the
    // revision it left, so a later process's scan that changed nothing doesn't link (#1529).
    linkPlaylistEntries: Effect.gen(function* () {
      const revision = yield* attempt("read the playlists' revision", (db) =>
        selectPlaylistEntriesRevision(db),
      );
      const found = yield* attemptStepped(
        "read playlist entries to link",
        LIBRARY_READ_REPLAY,
        (db) => readPlaylistLinks(db),
        playlistLinkSteps,
        ({ links, drops }) => links.length + drops.length,
      );
      return yield* writeAttempt("link playlist entries", () =>
        db.transaction((tx) => {
          const changed =
            selectPlaylistEntriesRevision(tx) === revision
              ? writePlaylistLinks(tx, Date.now(), found)
              : linkPlaylistEntries(tx, Date.now());
          markPlaylistsLinked(tx);
          return changed;
        }),
      );
    }),

    // A download's link reads the entries sharing a title with its songs, and those not keyed
    // yet: off the JS thread and in steps, as the scan's, with only the write on it (#1650). Inside the save's
    // transaction it held the thread for seconds on the weak phone. It doesn't mark the
    // playlists linked: the rest of the Library wasn't matched.
    linkDownloadedEntries: (trackIds) =>
      trackIds.length === 0
        ? Effect.succeed(0)
        : Effect.gen(function* () {
            const revision = yield* attempt("read the playlists' revision", (db) =>
              selectPlaylistEntriesRevision(db),
            );
            const found = yield* attemptStepped(
              "read playlist entries to link",
              LIBRARY_READ_REPLAY,
              (db) => readPlaylistLinks(db, trackIds),
              playlistLinkSteps,
              ({ links, drops }) => links.length + drops.length,
            );
            return yield* writeAttempt("link a download's playlist entries", () =>
              db.transaction((tx) =>
                selectPlaylistEntriesRevision(tx) === revision
                  ? writePlaylistLinks(tx, Date.now(), found)
                  : linkPlaylistEntries(tx, Date.now(), trackIds),
              ),
            );
          }),

    playlistEntriesKeyed: attempt("read whether playlist entries are keyed", (db) =>
      playlistEntriesKeyed(db),
    ),

    playlistLinkRevisions: attempt("read the playlists' revision", (db) =>
      selectPlaylistLinkRevisions(db),
    ),

    warmCreditSplits: Effect.suspend(() =>
      splits.known !== null
        ? Effect.void
        : attemptStepped(
            "read the Library's credits",
            LIBRARY_READ_REPLAY,
            (db) => readLibraryCredits(db),
            (credits) => warmCreditSplitsSteps(splits, credits),
          ),
    ),

    hasUnscannedRoot: (roots) =>
      attempt("read which folders were scanned", (db) => hasUnscannedRoot(db, roots)),

    markScanned: (roots, at) =>
      writeAttempt("record the scan", () => {
        if (roots.length === 0) return;
        const pruned = prunedAt !== null && prunedAt === writes();
        markScanned(db, roots, at);
        // When a scan ends: nothing the cleanup reads, so the Library stays cleaned up.
        if (pruned) prunedAt = writes();
      }),

    countTracks: attempt("count tracks", (db) => countTracks(db)),

    countLibrary: attempt("count the library", (db) => libraryCounts(db)),
    measureScale: attempt("measure the library", (db) => libraryScale(db)),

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
    matchingSong: (song) => attempt("read matching song", (db) => selectMatchingSong(db, song)),
    matchingSongs: (songs) =>
      attempt("read matching songs", (db) => selectMatchingSongs(db, songs)),
    downloadsToForget: (jobs) => {
      const operation = "read downloaded files";
      return readBoundary(
        operation,
        () => readHere(operation, (db) => selectDownloadsToForget(db, jobs)),
        async (replay, wait) => {
          const { value } = await finishReplaySteps(
            downloadRecoverySteps(jobs),
            now,
            LIBRARY_READ_REPLAY,
            wait,
          );
          return readSteppedOffThread(
            replay,
            operation,
            LIBRARY_READ_REPLAY,
            value.read,
            value.match,
            undefined,
            wait,
          );
        },
      );
    },
    partyFiles: attempt("read the local party catalogue", selectPartyFiles),
    listSongs: Effect.suspend(() => {
      const at = writesNow();
      return Effect.tap(
        attempt("list songs", (db) => listSongs(db)),
        (songs) =>
          Effect.sync(() => {
            songList = at === null ? null : { at, songs };
          }),
      );
    }),

    songsAddedSince: (from) =>
      attempt("read the songs added lately", (db) => songsAddedSince(db, from)),
    albumsSongs: (albumIds) =>
      attempt("read the songs of new releases' albums", (db) => albumsSongs(db, albumIds)),
    madeForYouListening: (today, forgottenBefore) =>
      attempt(
        "read Made for you's listening",
        (db) => madeForYouListening(db, today, forgottenBefore),
        (result) => result.length,
      ),
    smartPlaylistSongs: (today, names = false) =>
      attempt(
        "read the songs for smart playlists' rules",
        (db) => smartPlaylistSongs(db, today, names),
        (result) => result.length,
      ),
    smartRuleNames: (field) =>
      attempt(
        "read the names for a smart playlist rule's values",
        (db) => smartRuleNames(db, field),
        (result) => result.length,
      ),
    madeForYouThrowbacks: (now) =>
      attempt(
        "read Throwbacks' plays",
        (db) => {
          const oldestPlayAt = oldestCountedPlayAt(db);
          return { oldestPlayAt, plays: throwbackPlays(db, throwbackWindows(now, oldestPlayAt)) };
        },
        (result) => result.plays.length,
      ),
    madeForYouRows: (ids) => attempt("read Made for you's songs", (db) => madeForYouRows(db, ids)),

    listSongOrder: (sort) =>
      attempt(
        "order songs",
        (db) => selectSongOrder(db, sort),
        (result) => result.ids.length,
      ),

    songFindTexts: attempt("read songs to find", (db) => selectSongFindTexts(db)),

    songSummaries: (ids) => attempt("read songs", (db) => selectSongSummaries(db, ids)),

    songsWithIds: (ids) => attempt("read songs", (db) => selectSongsWithIds(db, ids)),

    songsWritten: (names) => attempt("read songs", (db) => selectSongsWritten(db, names)),

    listLibraryLookupSongs: attempt("list songs to look up", (db) => selectLibraryLookupSongs(db)),

    listLibraryHealthSongs: attempt("count Library health", (db) => selectLibraryHealthSongs(db)),

    libraryHealthSongsWithIds: (ids) =>
      attempt("count Library health again", (db) => selectLibraryHealthSongs(db, ids)),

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

    duplicateCopyDetails: (ids) =>
      attempt("read duplicate copies", (db) => selectDuplicateCopyDetails(db, ids)),

    listSongGenres: attempt("list song genres", (db) => selectSongGenres(db)),

    nowPlayingSong: (target) =>
      attempt("read the Now Playing song", (db) => selectNowPlayingSong(db, target)),

    trackDetails: (id) => attempt("read the playing track", (db) => trackDetails(db, id)),
    artworkPalette: (path) => attempt("read a cover's colours", (db) => artworkPalette(db, path)),

    listAlbums: attempt("list albums", (db) => selectAlbums(db, undefined)),

    listAlbumsPage: (page) =>
      attempt("list albums", (db) => selectAlbums(db, undefined, page, "files")),

    artistNamesForLink: (after) =>
      attempt("read artist link names", (db) => selectArtistNamesForLink(db, after)),

    listArtists: attempt("list artists", (db) => listArtistsSync(db)),

    listArtistsPage: (page) =>
      attempt("list artists", (db) => selectArtists(db, { page, scope: "files" })),

    listArtistSongsPage: (id, page) =>
      attempt("list the artist's songs", (db) => selectArtistSongs(db, id, page, "files")),

    listPlaylistEntriesPage: (id, page) =>
      attempt("list the playlist's songs", (db) => selectPlaylistEntries(db, id, page, "files")),

    artistCovers: (ids) => attempt("load artist covers", (db) => selectArtistCovers(db, ids)),

    listGenres: attempt("list genres", (db) => listGenres(db)),

    getAlbum: (id, scope) =>
      attempt(
        "open the album",
        (db) => selectAlbumDetail(db, id, scope),
        (result) => (result === null ? 0 : 1 + result.tracks.length),
      ),

    getArtist: (id, scope) =>
      attempt(
        "open the artist",
        (db) => selectArtistDetail(db, id, scope),
        (result) =>
          result === null
            ? 0
            : 1 + result.albums.length + result.appearsOn.length + result.songs.length,
      ),

    openGenre: (id, sort) =>
      attempt(
        "open the genre",
        (db) => selectGenreOpening(db, id, sort),
        (result) => (result === null ? 0 : 1 + result.songs.length),
      ),

    genreOrderSlice: (id, sort, cursor) =>
      attempt(
        "order the genre",
        (db) => selectGenreOrderSlice(db, id, sort, cursor),
        (result) => result?.ids.length ?? 0,
      ),
    genreFindTexts: (id, after) =>
      attempt(
        "read the genre's songs to find",
        (db) => selectGenreFindTexts(db, id, after),
        (result) => result.texts.length,
      ),

    getGenre: (id) =>
      attempt(
        "read the genre's songs",
        (db) => getGenreSync(db, id),
        (result) => (result === null ? 0 : 1 + result.songs.length),
      ),

    collectionSongIds: (kind, id) =>
      attempt(
        "read the songs to check the playlists for",
        (db) =>
          kind === "album"
            ? selectAlbumSongIds(db, id)
            : kind === "artist"
              ? selectArtistSongIds(db, id)
              : selectGenreSongIds(db, id),
        (ids) => ids.length,
      ),

    knownFiles: (roots) => attempt("read the library index", (db) => selectKnownFiles(db, roots)),
    skippedFiles: (roots) =>
      attempt("read skipped voice notes", (db) => selectSkippedFiles(db, roots)),
    skipFiles: (files) =>
      writeAttempt("skip voice notes", () => skipFiles(db, splits, files, Date.now())),
    unskipFiles: (paths) =>
      writeAttempt("forget skipped voice notes", () => unskipFiles(db, paths)),

    indexedFiles: (paths) => attempt("read missing files", (db) => indexedFiles(db, paths)),

    orderVanishedFiles: (paths) =>
      attempt("order missing files", (reader) => orderVanishedFiles(reader, paths)),
    filesGone: (paths, more = false) =>
      writeAttempt("update songs whose files are gone", () => {
        if (paths.length === 0 && prunedAt === writes()) return;
        // Prune once, after the last group. An interrupted scan leaves cleanup
        // due even when the next scan finds no further missing paths.
        if (more) {
          db.transaction((tx) => leaveFiles(tx, paths, Date.now()));
          prunedAt = null;
          return;
        }
        filesGone(db, splits, paths, Date.now());
        prunedAt = writes();
      }),

    removeSongs: (trackIds) =>
      writeAttempt("remove songs from the library", () =>
        removeSongs(db, splits, trackIds, Date.now()),
      ),
    inPlaylists: (trackIds) =>
      attempt("read whether songs are in playlists", (db) => selectInPlaylists(db, trackIds)),
    listDownloadMembers: (scope) =>
      attempt("read download list membership", (db) => selectListDownloadMembers(db, scope)),
    missingSongs: (trackIds) =>
      attempt("read missing songs", (db) => selectMissingSongs(db, trackIds)),
    albumsMissingSongs: (albumIds) =>
      attempt("read albums' missing songs", (db) => selectAlbumsMissingSongs(db, albumIds)),
    albumSongCounts: (albumIds) =>
      attempt("read albums' song counts", (db) => selectAlbumSongCounts(db, albumIds)),

    addExcludedFolder: (path, drop) =>
      writeAttempt("exclude a folder", () => addExcludedFolder(db, path, drop)),

    removeExcludedFolder: (path) =>
      writeAttempt("include a folder again", () => {
        removeExcludedFolder(db, path);
      }),

    playableSongIds: attempt("read Home seed ids", (db) => selectPlayableSongIds(db)),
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
    songArtists: (ids) => attempt("read Home's seeds' artists", (db) => selectSongArtists(db, ids)),

    songsByIds: (ids) =>
      attempt("read queued songs", (db) => selectPlayableSongs(db, ids).filter(songHasFile)),
    albumLoudness: (id) => attempt("read the album loudness", (db) => selectAlbumLoudness(db, id)),
    songLoudness: (ids) => attempt("read the songs' loudness", (db) => selectSongLoudness(db, ids)),
    songsToMeasure: (ids) =>
      attempt("read the songs to measure", (db) => selectSongsToMeasure(db, ids)),
    beatSource: (path, tail, method) =>
      attempt("read a Smart Crossfade window", (db) => beatSource(db, path, tail, method)),
    keepBeatEdge: (source, result) =>
      writeAttempt("save a Smart Crossfade window", () => keepBeatEdge(db, source, result)),
    saveMeasurement: (song, measurement) =>
      writeAttempt("save a song's measurement", () => saveMeasurement(db, song, measurement)),
    libraryGains: attempt("read the Library's gains", (db) => selectLibraryGains(db)),
    libraryToMeasure: (method) =>
      attempt("read the Library's songs to measure", (db) => selectLibraryToMeasure(db, method)),
    saveMeasurements: (measured) =>
      writeAttempt("save the songs' measurements", () => saveMeasurements(db, measured)),

    leavingSong: (id) => attempt("read the song leaving", (db) => selectLeavingSong(db, id)),
    leavingSongs: (ids) => attempt("read the songs leaving", (db) => selectLeavingSongs(db, ids)),
    videoIds: (ids) => attempt("read the songs' video ids", (db) => selectVideoIds(db, ids)),
    recordingKeys: (ids) =>
      attempt("read the songs' recording keys", (db) => selectRecordingKeys(db, ids)),
    songWithVideo: (videoId) =>
      attempt("read the song of a video", (db) => {
        const id = selectSongWithVideo(db, videoId);
        return id === null ? null : (selectSongsWithIds(db, [id])[0] ?? null);
      }),
    songsWithVideos: (videoIds) =>
      attempt("read the songs of videos", (db) => selectSongsWithVideos(db, videoIds)),
    recordingTracks: (keys) =>
      attempt("read the songs of recordings", (db) => selectRecordingTracks(db, keys)),
    orbitTracks: (ids) =>
      attempt("read the public orbit's songs", (db) => selectOrbitTracks(db, ids)),
    countedPlays: (ids) =>
      attempt("read the songs' counted plays", (db) => selectCountedPlays(db, ids)),
    songCountedPlays: (trackIds) =>
      attempt("read the songs' counted plays", (db) => songCountedPlays(db, trackIds)),
    songPlayedBefore: (play) =>
      attempt("read whether a song was played before", (db) => songPlayedBefore(db, play)),
    shuffleSongs: (trackIds) =>
      attempt("read the songs' artists, genres and albums", (db) => shuffleSongs(db, trackIds)),
    shuffleAdders: (itemIds) =>
      attempt("read who added the playlist's songs", (db) => shuffleAdders(db, itemIds)),

    loadPlayback: attempt("read the saved queue", (db) => loadPlayback(db)),

    saveQueue: (write, songs) =>
      writeAttempt("save the queue", () => savePlayback(db, write, Date.now(), songs)),
    savedQueueSongs: attempt("read the queue's saved songs", loadQueueSongs),

    savePosition: (positionMs) =>
      writeAttempt("save the playback position", () =>
        savePlayback(db, { positionMs }, Date.now()),
      ),

    listRecentSearches: attempt("read recent searches", (db) => listRecentSearches(db)),

    rememberSearch: (query) =>
      writeAttempt("save the search", () => rememberSearch(db, query, Date.now())),

    rememberOpened: (result) =>
      writeAttempt("save the opened result", () => rememberOpened(db, result, Date.now())),

    removeRecentSearch: (entry) =>
      writeAttempt("remove the recent search", () => removeRecentSearch(db, entry)),

    clearRecentSearches: writeAttempt("clear recent searches", () => clearRecentSearches(db)),

    restoreRecentSearches: (cleared) =>
      writeAttempt("restore recent searches", () => restoreRecentSearches(db, cleared)),

    listRecognizedSongs: attempt("read recognized songs", (db) => listRecognizedSongs(db)),

    keepRecognizedSong: (match, at, trackId) =>
      writeAttempt("keep the recognized song", () => {
        keepRecognizedSong(db, match, at, trackId);
        return listRecognizedSongs(db);
      }),

    removeRecognizedSong: (id) =>
      writeAttempt("remove the recognized song", () => removeRecognizedSong(db, id)),

    clearRecognizedSongs: writeAttempt("clear recognized songs", () => clearRecognizedSongs(db)),

    restoreRecognizedSongs: (removed) =>
      writeAttempt("restore recognized songs", () => {
        restoreRecognizedSongs(db, removed);
        return listRecognizedSongs(db);
      }),

    saveReleaseDate: (id, date) =>
      writeAttempt("save release date", () => saveReleaseDate(db, id, date)),
    saveTypedReleaseDate: (id, date) =>
      writeAttempt("save typed release date", () => saveTypedReleaseDate(db, id, date)),
    unkeyedReleaseVideos: (after) =>
      attempt("read streamed songs to key for release dates", (db) =>
        selectUnkeyedReleaseVideos(db, after),
      ),
    keepReleaseVideos: (rows) =>
      writeAttempt("key streamed songs for release dates", () => keepReleaseVideos(db, rows)),
    dueStreamedSongs: (at) =>
      attempt(
        "read streamed songs due for a release date",
        (db) => selectDueStreamedSongs(db, at),
        (due) => due.songs.length,
      ),
    streamedReleaseKeys: (at) =>
      attempt("count streamed songs' release dates", (db) => countStreamedReleaseKeys(db, at)),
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

    playlistGraveyard: (id) =>
      attempt("read the playlist graveyard", (db) => selectPlaylistGraveyard(db, id)),

    playlistMenuFacts: (id) =>
      attempt("read the playlist menu's facts", (db) => selectPlaylistMenuFacts(db, id)),

    albumAllDownloaded: (id) =>
      attempt("read whether an album is downloaded", (db) => albumAllDownloaded(db, id)),
    listDownloads: (list) =>
      attempt("read a list's downloads", (db) => selectListDownloads(db, list)),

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
          playlistOpeningSteps,
        ),
        (opened) =>
          attempt("open the playlist", playlistOpeningSummaryRead(opened), (result) =>
            result === null ? 0 : 1 + result.items.length,
          ),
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

    restoreGraveyardItem: (playlistId, itemId) =>
      writeAttempt("restore a Graveyard song", () =>
        restoreGraveyardItem(db, playlistId, itemId, Date.now()),
      ),
    forgetGraveyardItems: (playlistId, itemId) =>
      writeAttempt("forget Graveyard songs", () =>
        forgetGraveyardItems(db, playlistId, itemId, Date.now()),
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

    linkSongVideo: (songId, videoId) =>
      writeAttempt("store the video a song's search found", () =>
        linkSongVideo(db, songId, videoId),
      ),

    replacePlaylistSongs: (playlistId, songs) =>
      writeAttempt("replace the playlist's songs", () =>
        replacePlaylistSongs(db, playlistId, songs, Date.now()),
      ),

    trackPaths: attempt("read the library's files", (db) => selectTrackPaths(db)),

    importTracks: attempt("read the library's songs", (db) => selectImportTracks(db)),

    importedPlays: attempt("read the imported plays", (db) => importedPlays(db)),

    saveImportedPlays: (plays) =>
      // Imported plays are added after every play on record.
      historyWrite(
        "save the imported plays",
        () => saveImportedPlays(db, plays),
        () => Number.MAX_SAFE_INTEGER,
      ).pipe(Effect.tap(() => Effect.sync(countedPlaysChanged))),

    playedRecordingKeys: attempt("read the songs played", (db) => playedRecordingKeys(db)),

    tasteHistory: attempt(
      "read the taste history",
      (db) => tasteHistory(db),
      (result) => result.plays.length + result.favorites.length + result.downloads.length,
    ),

    tasteRevision: Effect.flatMap(watchTaste, () =>
      attempt("read the taste source revision", (db) => tasteRevision(db)),
    ),
    startupUpkeep,
    keyFollowArtists: (turn) =>
      Effect.tryPromise({
        try: () => keyFollowArtists(db, turn),
        catch: (cause) => new LibraryStoreError({ operation: "key followed artists", cause }),
      }),
    keyPlaylistMatchTitles: (turn) =>
      Effect.tryPromise({
        try: () => keyPlaylistMatchTitles(db, turn).then(() => undefined),
        catch: (cause) => new LibraryStoreError({ operation: "key playlist match titles", cause }),
      }),

    favoriteTrackIds: attempt("read favorites", (db) => selectFavoriteTrackIds(db)),

    setFavorites: (trackIds, on) =>
      writeAttempt(on ? "add favorites" : "remove favorites", () =>
        setFavorites(db, trackIds, on, Date.now()),
      ),

    restoreStars: (unstarred) =>
      writeAttempt("restore favorites", () => restoreStars(db, unstarred, Date.now())),

    listFavorites: attempt("list favorites", (db) => listFavorites(db)),

    listFavoriteEntries: attempt("list favorites", (db) => listFavoriteEntries(db)),

    favoritePlays: readFavoritePlays,
    keptFavoritePlays: () => lastFavoritePlays,
    playsWrittenElsewhere: Effect.sync(countedPlaysChanged),
    onCountedPlaysChanged: (listener) => {
      countedPlaysListeners.add(listener);
      return () => countedPlaysListeners.delete(listener);
    },

    addFavoritesWithoutFile: (favorites) =>
      writeAttempt("keep favorites without a file", () =>
        addFavoritesWithoutFile(db, favorites, Date.now()),
      ),

    listFavoritesWithoutFile: attempt("read favorites without a file", (db) =>
      selectFavoritesWithoutFile(db),
    ),

    removeFavoritesWithoutFile: (ids) =>
      writeAttempt("unstar favorites without a file", () =>
        removeFavoritesWithoutFile(db, ids, Date.now()),
      ),

    setDislikes: (songs) => writeAttempt("keep dislikes", () => setDislikes(db, songs, Date.now())),

    removeDislikes: (keys) =>
      writeAttempt("forget dislikes", () => removeDislikes(db, keys, Date.now())),

    restoreDislikes: (removed) =>
      writeAttempt("restore dislikes", () => restoreDislikes(db, removed, Date.now())),

    listDislikes: attempt("read dislikes", (db) => selectDislikes(db)),
    listedDislikes: attempt("read listed dislikes", (db) => selectListedDislikes(db)),
    dislikedTracks: attempt("read the disliked songs' tracks", (db) => selectDislikedTracks(db)),

    songFile: (trackId) => attempt("read a song's file", (db) => selectSongFile(db, trackId)),
    qualityFiles: attempt("read the files' quality", (db) => selectQualityFiles(db)),
    noBetterCopies: (direction) =>
      attempt("read the songs with no better copy", (db) => selectNoBetterCopies(db, direction)),
    rememberNoBetterCopies: (songs) =>
      writeAttempt("remember the songs with no better copy", () =>
        rememberNoBetterCopies(db, songs),
      ),
    replacedTrack: (trackId) =>
      attempt("read a song to replace", (db) => selectReplacedTrack(db, trackId)),
    replaceTrackFile: (trackId, track, artworkRows) =>
      writeAttempt("replace a song's file", () =>
        replaceTrackFile(db, splits, trackId, track, artworkRows, Date.now()),
      ),
    recordFileDeletions: (paths) =>
      writeAttempt("record files to delete", () => recordFileDeletions(db, paths, Date.now())),
    pendingFileDeletions: attempt("read the files to delete", (db) => pendingFileDeletions(db)),
    forgetFileDeletions: (paths) =>
      writeAttempt("forget deleted files", () => forgetFileDeletions(db, paths)),
    videoAlbumNotFound: (path) =>
      writeAttempt("note a music video's album isn't on Deezer", () =>
        markVideoAlbumNotFound(db, path),
      ),
    duplicateCheckFiles: attempt("read the files a replacement may have left twice", (db) =>
      selectDuplicateCheckFiles(db),
    ),
    fixReplacementDuplicate: (fix) =>
      writeAttempt("put a song left twice back to one", () =>
        fixReplacementDuplicate(db, splits, fix, Date.now()),
      ).pipe(Effect.tap((fixed) => Effect.sync(() => fixed && countedPlaysChanged()))),
    mergeDuplicateGroups: (groups) =>
      writeAttempt("merge duplicate copies", () =>
        mergeDuplicateGroups(db, groups, Date.now()),
      ).pipe(
        Effect.tap((done) => Effect.sync(() => done.moved.length > 0 && countedPlaysChanged())),
      ),
    undoDuplicateMerges: (moved) =>
      writeAttempt("undo the merge of duplicate copies", () =>
        undoDuplicateMerges(db, moved, Date.now()),
      ).pipe(Effect.tap(() => Effect.sync(() => moved.length > 0 && countedPlaysChanged()))),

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
        Effect.tap((removed) => Effect.sync(() => removed.length > 0 && countedPlaysChanged())),
      ),
    restorePlays: (ids) =>
      historyWrite(
        "bring removed plays back",
        () => restorePlays(db, ids, Date.now()),
        () => lowestPlay(ids),
      ).pipe(Effect.tap(() => Effect.sync(countedPlaysChanged))),
    removedPlaysAmong: (ids) =>
      attempt("read which plays are removed", (db) => removedPlaysAmong(db, ids)),

    home: (scope) =>
      attempt(
        "read Home",
        (db) => homeSections(db, scope),
        (result) =>
          result.recentlyAdded.length +
          result.recentlyPlayed.length +
          result.mostPlayed.length +
          result.favorites.length,
      ),
    homeAdded: attempt(
      "read Recently Added",
      (db) => homeAdded(db),
      (result) => result.recentlyAdded.length,
    ),
    homePlays: attemptStepped(
      "read Home's plays",
      PLAY_TOTALS_FALLBACK,
      (db) => homePlaysRead(db),
      homePlaysSteps,
      (result) => result.recentlyPlayed.length + result.mostPlayed.length,
    ),
    homeFavorites: attempt(
      "read Home's favorites",
      (db) => homeFavorites(db),
      (result) => result.favorites.length,
    ),

    contextSongs: (mix) => attempt("read a mix's songs", (db) => contextSongs(db, mix)),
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

    trackPlayTotals: (window, trackIds) =>
      attempt("sum up song plays", (db) => trackPlayTotals(db, window, trackIds)),

    songPlayTotals: (window) => attempt("sum up song plays", (db) => songPlayTotals(db, window)),

    visibleArtwork: (input) => attempt("read visible artwork", (db) => songArtwork(db, input)),
    streamedSongsByIds: (videoIds) =>
      attemptStepped(
        "read streamed songs",
        LIBRARY_READ_REPLAY,
        (db) => streamedSongsRead(db, videoIds),
        ({ wanted, rows, snapshotSongs }) => streamedSongsSteps(wanted, rows, snapshotSongs),
      ),

    // While the kept totals settle these sum the history: the summing runs in steps.
    playedEntityTotals: memoizedPlayedTotals,
    playedArtistTotals: (window, limit) =>
      Effect.map(
        memoizedPlayedTotals(window, { albums: 0, artists: limit }),
        (totals) => totals.artists,
      ),
    keptArtistSongs: attempt("read the artists of kept songs", (db) => keptArtistSongs(db)),
    playedArtistSongs: (artistId, now) =>
      attemptStepped(
        "read the artist listening",
        LIBRARY_READ_REPLAY,
        (db) => playedArtistSongsRead(db, artistId, now),
        (read) => playedArtistSongsSteps(read, artistId, now),
      ),
    recapPlays: (window, includeStreamedGenres = true) =>
      attempt("sum up a Recap's plays", recapRead({ window, includeStreamedGenres })),
    creditedPlayTotals: (window) =>
      attempt("sum up album and artist plays", (db) => creditedPlayTotals(db, window)),
    keptTotalsSteps: Effect.sync(() => keptTotalsSteps(db, KEPT_TOTALS_STEP)),

    albumsByIds: (ids) => attempt("read ranked albums", (db) => albumsByIds(db, ids)),

    artistsByIds: (ids) =>
      attempt("read ranked artists", (db) => (ids.length === 0 ? [] : listArtistsSync(db, ids))),

    linkRows: (ids) =>
      attempt(
        "read linked rows",
        (db) => selectLinkRows(db, ids),
        (result) => Number(result.album !== null) + Number(result.artist !== null),
      ),

    namedRows: (names, albumId) =>
      attempt(
        "read the rows of tapped names",
        (db) => selectNamedRows(db, names, albumId),
        (result) => result.artists.length + result.albums.length,
      ),

    listeningSums: attempt("sum up listening", (db) => listeningSums(db)),

    countedListeningPage: (after) =>
      attempt(
        "read counted listening page",
        (db) => countedListeningPage(db, after),
        (page) => page.rows.length,
      ),
    countedListening: attempt("sum up counted listening", (db) => countedListening(db)),

    pendingDjMoodSongs: (after, now, requested) =>
      attempt(
        "read pending DJ mood songs",
        (db) => pendingDjMoodSongs(db, after, now, undefined, requested),
        // The page's songs, not the page: an empty one logged as "1 row" looked like a stuck song.
        (page) => page.songs.length + page.unreadable.length,
      ),
    keepDjMoodFeatures: (writes) =>
      writeAttempt("save DJ mood features", () => keepDjMoodFeatures(db, writes)),
    // One statement, its rows read as features in slices: thousands of candidates held JS
    // for seconds in a statement per 500 ids, each one a replay pass (#1532).
    djMoodFeatures: (videoIds) =>
      attemptStepped(
        "read DJ mood features",
        LIBRARY_READ_REPLAY,
        (db) => djMoodFeatureRows(db, videoIds),
        djMoodFeaturesSteps,
      ),
    // Joined in SQLite: the catalog's thousands of video ids aren't passed in (#1584).
    djCatalogMoodFeatures: () =>
      attemptStepped(
        "read DJ catalog mood features",
        LIBRARY_READ_REPLAY,
        djCatalogMoodFeatureRows,
        djMoodFeaturesSteps,
      ),
    menuSoundGaps: (ids, videos) =>
      attempt("read playlist menu sound", (db) => menuSoundGaps(db, ids, videos)),
    missingMenuSound: (ids, videos, playlists) =>
      attempt("read missing menu sound", (db) => missingMenuSound(db, ids, videos, playlists)),
    rememberSoundStreams: (songs) =>
      writeAttempt("remember verified streams", () => rememberSoundStreams(db, songs)),
    pendingDjLibraryMoodSongs: (afterTrackId, now, demand) =>
      attempt("read pending DJ Library mood songs", (db) =>
        pendingDjLibraryMoodSongs(db, afterTrackId, now, undefined, demand),
      ),
    keepDjLibraryMoodFeatures: (writes) =>
      writeAttempt("save DJ Library mood features", () => keepDjLibraryMoodFeatures(db, writes)),
    streamTransitionProfiles: () =>
      attemptStepped(
        "read Magic Queue stream profiles",
        LIBRARY_READ_REPLAY,
        djCatalogMoodFeatureRows,
        transitionFeatureSteps,
      ),
    transitionProfiles: () =>
      attemptStepped(
        "read Magic Queue sound profiles",
        LIBRARY_READ_REPLAY,
        (db) => djLibraryMoodFeatureRows(db, true),
        transitionFeatureSteps,
      ),
    djLibraryMoodFeatures: () =>
      attemptStepped(
        "read DJ Library mood features",
        LIBRARY_READ_REPLAY,
        djLibraryMoodFeatureRows,
        djMoodFeaturesSteps,
      ),
    songGenres: (ids, includeStreamedGenres = true) =>
      attempt("read the songs' genres", (db) => songGenres(db, ids, includeStreamedGenres)),

    artistFirstPlays: (ids) =>
      attempt("read the artists' first plays", (db) => artistFirstPlays(db, ids)),

    artistPlays: (artistId, now) =>
      attempt(
        "sum up the artist's plays",
        (db) => artistPlays(db, artistId, now),
        (result) => result.songIds.length + result.listening.length + result.songPlays.length,
      ),

    // The time is taken once: a replayed read must see the same statements on every pass.
    artistPhotoLookups: Effect.suspend(() => {
      const at = Date.now();
      return attempt("list artist photo lookups", (db) => selectArtistPhotoLookups(db, at));
    }),

    recordArtistPhoto: (artistKey, record) =>
      writeAttempt("record an artist photo", () => recordArtistPhoto(db, artistKey, record)),

    listArtistPhotos: attempt("list artist photos", (db) => selectArtistPhotos(db)),

    clearArtistPhotos: writeAttempt("clear artist photos", () => clearArtistPhotos(db)),

    ytArtist: (artistKey) =>
      attempt("read an artist's YT Music section", (db) =>
        selectYtArtist<NativeYtSong>(db, artistKey),
      ),

    saveYtArtist: (artistKey, saved) =>
      writeAttempt("save an artist's YT Music section", () => {
        saveYtArtist(db, artistKey, saved);
        artistGraphSourcesChanged("similar");
      }),

    stampPreference: (key) =>
      writeAttempt("record a preference change", () => stampPreference(db, key, Date.now())),

    stampLook: (id, deleted) =>
      writeAttempt("record a Look change", () => stampLook(db, id, deleted, Date.now())),

    stampLooksKept: (ids) =>
      writeAttempt("record the Looks kept", () => stampLooksKept(db, ids, Date.now())),

    syncWithAccount: (input) =>
      Effect.tryPromise({
        try: () => syncCycle({ ...input, db, splits, historyChanged: () => historyChanged() }),
        catch: (cause) => new LibraryStoreError({ operation: "sync with the Wave account", cause }),
      }),

    leaveAccount: writeAttempt("leave the Wave account", () => signOut(db, splits)),

    syncCollaborativePlaylist: (input, playlistId) =>
      Effect.tryPromise({
        try: () =>
          syncCollaborativePlaylist(
            { ...input, db, splits, historyChanged: () => historyChanged() },
            playlistId,
          ),
        catch: (cause) =>
          new LibraryStoreError({ operation: "sync a collaborative playlist", cause }),
      }),

    markCollaborationSeen: (playlistId) =>
      writeAttempt("mark a collaborative playlist seen", () =>
        markCollaborationSeen(db, playlistId),
      ),

    privateCopyNotices: attempt("read the private copy notices", (db) =>
      selectPrivateCopyNotices(db),
    ),

    dismissPrivateCopyNotice: (playlistId) =>
      writeAttempt("dismiss a private copy notice", () => dismissPrivateCopyNotice(db, playlistId)),

    joinedPlaylistId: (syncId) =>
      attempt(
        "read a joined playlist",
        (db) => selectCollaborations(db).find((held) => held.syncId === syncId)?.playlistId ?? null,
      ),

    receivedInvites: attempt("read the received invites", (db) => selectReceivedInvites(db)),

    forgetReceivedInvite: (syncId) =>
      writeAttempt("forget a received invite", () => {
        forgetReceivedInvite(db, syncId);
      }),

    keepReceivedInvites: (account, invites) =>
      writeAttempt("keep the received invites", () =>
        selectJoinedAccount(db) === account ? keepReceivedInvites(db, invites) : false,
      ),

    savedLyrics: (videoId) => attempt("read saved lyrics", (db) => selectSavedLyrics(db, videoId)),

    keepSavedLyrics: (videoId, saved) =>
      writeAttempt("save lyrics", () => {
        keepSavedLyrics(db, videoId, saved, Date.now());
        notifyLyricsSearchIndexChanged();
      }),

    forgetSavedLyrics: (videoIds) =>
      writeAttempt("forget saved lyrics", () => {
        forgetSavedLyrics(db, videoIds);
        notifyLyricsSearchIndexChanged();
      }),

    lyricsSearchTrack: (trackId) =>
      attempt("read the song's lyrics search", (db) => selectLyricsSearchTrack(db, trackId)),

    keepLyricsMiss: (trackId, checkedAt) =>
      writeAttempt("remember the lyrics search", () => keepLyricsMiss(db, trackId, checkedAt)),

    lyricsIndexPage: (afterId, limit) =>
      attempt("read a page of lyrics to index", (db) => selectLyricsIndexPage(db, afterId, limit)),

    lyricsIndexTarget: (trackId) =>
      attempt("read lyrics index target", (db) => selectLyricsIndexTarget(db, trackId)),

    staleLyricsIndexPage: (afterId, limit) =>
      attempt("read stale lyrics index rows", (db) =>
        selectStaleLyricsIndexPage(db, afterId, limit),
      ),

    lyricsTrackIdAtPath: (path) =>
      attempt("find lyrics index track", (db) => selectLyricsTrackIdAtPath(db, path)),

    keepLyricsSearchText: (trackId, lyrics) =>
      writeAttempt("index lyrics for Search", () => keepLyricsSearchText(db, trackId, lyrics)),

    searchLyrics: (query) =>
      attempt("search indexed lyrics", (db) => selectLyricsCandidates(db, query)),

    searchSavedLyrics: (query) =>
      attempt("search saved lyrics", (db) => selectSavedLyricsCandidates(db, query)),

    savedLyricsSearchIndexPage: (afterVideoId, limit) =>
      attempt("read saved lyrics to index", (db) =>
        selectSavedLyricsSearchIndexPage(db, afterVideoId, limit),
      ),

    indexSavedLyricsSearchText: (candidate) =>
      writeAttempt("index saved lyrics for Search", () => indexSavedLyrics(db, candidate)),

    playlistedSongs: attempt("read the playlists' songs", (db) => selectPlaylistedSongs(db)),

    knownVideos: attemptStepped(
      "read the videos the owner knows",
      LIBRARY_READ_REPLAY,
      (db) => knownVideoRows(db),
      uniqueVideosSteps,
    ),
    knownAmong: (videoIds) =>
      attempt("read which videos the owner knows", (db) => selectKnownAmong(db, videoIds)),

    addCandidates: (page, at) =>
      writeAttempt("add to the candidate catalog", () => {
        // What leaves is days old: pruned on the session's first add, then once an hour (#1581).
        const prune = catalogPruneDue(catalogPrunedAt, at);
        const added = addCandidates(db, page, at, { prune });
        if (prune) catalogPrunedAt = at;
        artistGraphSourcesChanged("catalog", added);
      }),

    mixStreamedPlaysPage: (after) =>
      attempt("read a mix streamed plays page", (db) => mixStreamedPlaysPage(db, after)),
    mixCreditNamesPage: (after) =>
      attempt("read a mix credit names page", (db) => mixCreditNamesPage(db, after)),
    mixPlaylistedPage: (after) =>
      attempt("read a mix playlist page", (db) => mixPlaylistedPage(db, after)),
    mixCreditPage: (after) => attempt("read a mix credit page", (db) => mixCreditPage(db, after)),
    tasteArtistsPage: (after) =>
      attempt("read a taste artist page", (db) => tasteArtistsPage(db, after)),
    tastePlaysPage: (after) => attempt("read a taste play page", (db) => tastePlaysPage(db, after)),
    tasteFavoritesPage: (after) =>
      attempt("read a taste favorite page", (db) => tasteFavoritesPage(db, after)),
    tasteFavoritesWithoutFile: attempt("read the taste favorites without a file", (db) =>
      tasteFavoritesWithoutFile(db),
    ),
    tasteDownloadsPage: (after) =>
      attempt("read a taste download page", (db) => tasteDownloadsPage(db, after)),
    mixSongsPage: (after, options) =>
      attempt("read a mix song page", (db) => mixSongsPage(db, after, options)),
    mixArtistsPage: (after) => attempt("read a mix artist page", (db) => mixArtistsPage(db, after)),
    mixHistoryPage: (after) =>
      attempt("read a mix history page", (db) => mixHistoryPage(db, after)),
    mixCatalogPage: (after) =>
      attempt("read a mix catalog page", (db) => mixCatalogPage(db, after)),
    mixSongs: attempt("read Home's mix songs", (db) => mixSongs(db)),
    mixArtists: attempt("read Home's mix artists", (db) => mixArtists(db)),
    mixSongsInOrder: Effect.suspend(() => {
      const list = songList;
      return list !== null && list.at === writesNow()
        ? attempt("read Home's mix song genres", (db) =>
            mixSongsOfList(db, list.songs as Parameters<typeof mixSongsOfList>[1]),
          )
        : attempt("read Home's mix songs by title", (db) => mixSongsInOrder(db));
    }),
    mixArtistsInOrder: attempt("read Home's mix artists by name", (db) => mixArtistsInOrder(db)),
    mixPlayTotals: (now) => attempt("read Home's mix play totals", (db) => mixPlayTotals(db, now)),
    mixPlayedRecordingKeys: attempt("read Home's mix played recordings", (db) =>
      mixPlayedRecordingKeys(db),
    ),
    mixCredits: attempt("read Home's mix credits", (db) => mixCredits(db)),
    mixStreamedPlays: attempt("read Home's mix streamed plays", (db) => mixStreamedPlays(db)),
    mixCreditNames: attempt("read Home's mix credit names", (db) => mixCreditNames(db)),
    mixPlaylisted: attempt("read Home's mix playlist entries", (db) => mixPlaylisted(db)),
    mixPlayTotalsOf: (now, trackIds) =>
      attempt("read Home's mix play totals of songs", (db) => mixPlayTotalsOf(db, now, trackIds)),
    mixPlayedRecordingKeysOf: (trackIds) =>
      attempt("read Home's mix played recordings of songs", (db) =>
        mixPlayedRecordingKeysOf(db, trackIds),
      ),
    mixCreditsOf: (trackIds) =>
      attempt("read Home's mix credits of songs", (db) => mixCreditsOf(db, trackIds)),
    mixPlaylistedRowsOf: (playlistIds) =>
      attempt("read Home's mix playlist entries of playlists", (db) =>
        mixPlaylistedRowsOf(db, playlistIds),
      ),
    mixCatalog: attempt("read Home's mix catalog", (db) => mixCatalog(db)),
    streamedSongGenres: (videoIds) =>
      attempt("read streamed song genres", (db) => streamedSongGenres(db, videoIds)),
    streamGenreHints: (videoIds) =>
      attempt("read streamed song genre hints", (db) => streamGenreHints(db, videoIds)),
    streamGenres: (videoIds) =>
      attempt("read streamed songs' genres for Magic Queue", (db) => streamGenres(db, videoIds)),
    startGenres: (options) => Effect.promise(() => startPhoneGenres({ ...options, db })),
    graphRadios: attempt("read Home's mix catalog radios", (db) => graphRadios(db)),
    graphRadioPage: (after) =>
      attempt("read a graph radio page", (db) => graphRadioPage(db, after)),
    graphCatalogPage: (after) =>
      attempt("read a graph catalog page", (db) => graphCatalogPage(db, after)),
    graphSimilarPage: (after) =>
      attempt("read a graph similar page", (db) => graphSimilarPage(db, after)),
    graphPlayPage: (after) => attempt("read a graph play page", (db) => graphPlayPage(db, after)),
    graphPlays: attempt("read Home's graph plays", (db) => graphPlays(db)),
    graphPlaysAfter: (after) =>
      attempt("read Home's graph plays since", (db) => graphPlaysAfter(db, after)),
    mixCatalogOf: (videoIds) =>
      attempt("read Home's mix catalog songs", (db) => mixCatalogOf(db, videoIds)),
    candidateCatalog: attempt("read the candidate catalog", (db) => selectCandidateCatalog(db)),
    candidateRadioCounts: (videoIds) =>
      attempt("read candidate radio counts", (db) => candidateRadioCounts(db, videoIds)),

    ytArtistSimilar: attempt("read the saved artist pages' similar artists", (db) =>
      selectYtArtistSimilar(db),
    ),
    collaborations: collaborationStore(
      db,
      (operation, cause) => new LibraryStoreError({ operation, cause }),
      attempt,
    ),
  });
});

export const layer = Layer.effect(LibraryStore, make).pipe(
  Layer.provide(databaseLayer),
  Layer.provide(sqliteDriverLayer),
);
