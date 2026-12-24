/**
 * The Library store: one service, joined from a module per subject. A new operation goes in its
 * subject's module (playlists: `playlistStore.ts`), its type and its code together, reading and
 * writing through the helpers of `libraryStoreAccess.ts`. It goes here only while its subject
 * has no module yet.
 */
import {
  listSongs,
  listGenres,
  listArtistsSync,
  getGenreSync,
  countTracks,
  trackDetails,
  artworkPalette,
  albumsByIds,
} from "@wave/client/db/libraryQueries";
import {
  songHasFile,
  Database as ClientDatabase,
  SqliteDriver,
  databaseLayer,
  type AlbumDetail,
  type AlbumRow,
  type ArtistDetail,
  type ArtistRow,
  type GenreDetail,
  type GenreRow,
  type LibraryLookupSong,
  type PlayableSongRow,
  type SongRow,
  type TrackDetails,
  type PlayingSongAnswer,
  type PlayingSongTarget,
} from "@wave/client";
import { sqliteDriverLayer } from "./sqliteDriver.ts";
import {
  type ArtworkPalette,
  type PublicOrbitTrack,
  type MadeForYouListening,
  type MadeForYouThrowbacks,
  type PlayContext,
  type RadioCount,
  catalogPruneDue,
  throwbackWindows,
  type KeptSongs,
  type ShuffleSong,
  type YtSong,
  type ArtistFirstPlay,
  type TasteHistory,
  type LibrarySongSort,
  type CountedListening,
  type RecapSongGenre,
  type CreditedPlayTotals,
  type PlayTotals,
  type SongPlayTotals,
  type ListeningSums,
  EVERY_PLAY,
  STATS_SEE_ALL,
  type StatsWindow,
  type YtAlbumSong,
  type MixPlaylistEntry,
  type CatalogPage,
  type CatalogSong,
  type PlaylistFindText,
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
import { selectNowPlayingSong } from "@wave/client/db/nowPlayingSong";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import { selectAlbumDetail, selectAlbumSongIds, selectAlbums } from "@wave/client/db/albums";
import { selectGenreSongIds } from "@wave/client/db/genres";
import {
  selectArtistCovers,
  selectArtistDetail,
  selectArtistSongIds,
  selectArtistSongs,
  selectArtists,
  selectArtistNamesForLink,
} from "@wave/client/db/artists";
import {
  libraryCounts,
  libraryScale,
  type LibraryCounts,
  type LibraryScale,
} from "@wave/client/db/counts";
import { creditSplits, relinkCreditsIfUnlinked } from "@wave/client/db/credits";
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
  playedRecordingKeys,
  type HomePlays,
  type HomeSections,
} from "@wave/client/db/playHistory";
import { contextSongs, type RecentSong } from "@wave/client/db/recentlyPlayed";
import { listeningSums, selectCountedPlays, songCountedPlays } from "@wave/client/db/playTotals";
import { keptTotalsSteps } from "@wave/client/db/keptPlayTotals";
import { shuffleSongs } from "@wave/client/db/shuffleSongs";
import { tasteHistory } from "@wave/client/db/taste";
import {
  albumsSongs,
  madeForYouListening,
  madeForYouRows,
  oldestCountedPlayAt,
  songsAddedSince,
  throwbackPlays,
} from "@wave/client/db/madeForYou";
import { knownVideoRows, selectKnownAmong, selectPlaylistedSongs } from "@wave/client/db/mixKnown";
import { uniqueVideosSteps } from "@wave/client/db/videoPages";
import {
  addCandidates,
  candidateRadioCounts,
  selectCandidateCatalog,
} from "@wave/client/db/candidateCatalog";
import {
  selectPartyFiles,
  selectLibraryLookupSongs,
  selectLibraryHealthSongs,
  selectPlayableSongs,
  selectPlayableSongIds,
  selectSongGenres,
  selectSongWithVideo,
  selectOrbitTracks,
  selectRecordingTracks,
  selectSongArtists,
  selectVideoIds,
  type SongGenres,
  type TrackScope,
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
import { linkSongs } from "@wave/client/db/songs";
import { keyRecordings } from "@wave/client/db/sync";
import { selectYtArtistSimilar, type YtArtistSimilar } from "@wave/client/db/ytArtists";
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
import { playlistStore, type PlaylistStore } from "./playlistStore.ts";
import { followStore, type FollowStore } from "./followStore.ts";
import { favoriteStore, type FavoriteStore } from "./favoriteStore.ts";
import { playChanges, playStore, type PlayStore } from "./playStore.ts";
import { scanStore, type ScanStore } from "./scanStore.ts";
import { downloadStore, type DownloadStore } from "./downloadStore.ts";
import { accountStore, type AccountStore } from "./accountStore.ts";
import { lyricsStore, type LyricsStore } from "./lyricsStore.ts";
import { queueStore, type QueueStore } from "./queueStore.ts";
import { soundStore, type SoundStore } from "./soundStore.ts";
import { songDetailsStore, type SongDetailsStore } from "./songDetailsStore.ts";
import { artistPageStore, type ArtistPageStore } from "./artistPageStore.ts";
import {
  LIBRARY_READ_REPLAY,
  libraryStoreAccess,
  LibraryStoreError,
} from "./libraryStoreAccess.ts";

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
  ArtistPageStore;

export class LibraryStore extends Context.Service<
  LibraryStore,
  SubjectStores & {
    readonly countTracks: Effect.Effect<number, LibraryStoreError>;
    /** How many items each Library entry holds, for the Library tab. */
    readonly countLibrary: Effect.Effect<LibraryCounts, LibraryStoreError>;
    /** How big the Library is, for a perf build's run metadata (docs/performance/README.md). */
    readonly measureScale: Effect.Effect<LibraryScale, LibraryStoreError>;
    /** The streamed recording's Library row, including missing songs, without a Library read. */
    readonly matchingSong: (song: YtSong) => Effect.Effect<SongRow | null, LibraryStoreError>;
    /** Each of [songs]' `matchingSong`, in their order, in one read (a mix build's radio songs). */
    readonly matchingSongs: (
      songs: readonly YtSong[],
    ) => Effect.Effect<readonly (SongRow | null)[], LibraryStoreError>;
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
    /** Each of [albumIds]' song count, and its song when it holds one (Home's one-song albums). */
    readonly albumSongCounts: (
      albumIds: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, AlbumSongCount>, LibraryStoreError>;
    /**
     * The songs with these ids that can play, for the queue, in no particular
     * order; ids no longer indexed, and missing songs, are left out.
     */
    readonly songsByIds: (
      ids: readonly number[],
    ) => Effect.Effect<readonly PlayableSongRow[], LibraryStoreError>;
    /** All playable ids, without metadata or history, for Home's random Magic Queue grid. */
    readonly playableSongIds: Effect.Effect<readonly number[], LibraryStoreError>;
    /** The names of the artists each of the songs [ids] credits, by song id, for the same grid. */
    readonly songArtists: (
      ids: readonly number[],
    ) => Effect.Effect<ReadonlyMap<number, readonly string[]>, LibraryStoreError>;
    /** The YouTube video id each of the songs [ids] was downloaded from, by song id (those with one). */
    readonly videoIds: (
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
    /**
     * Each of the Library songs among [trackIds]' primary artist, genre and
     * album, by track id (those the Library has): what Even Shuffle orders by.
     */
    readonly shuffleSongs: (
      trackIds: readonly string[],
    ) => Effect.Effect<ReadonlyMap<string, ShuffleSong>, LibraryStoreError>;
    /** The playing track's links and artwork palette, for Now Playing; null once it's gone. */
    readonly nowPlayingSong: (
      target: PlayingSongTarget,
    ) => Effect.Effect<PlayingSongAnswer, LibraryStoreError>;
    readonly trackDetails: (id: number) => Effect.Effect<TrackDetails | null, LibraryStoreError>;
    /** A cover's colours by its artwork path, for the page-top gradient; null when none are known. */
    readonly artworkPalette: (
      path: string,
    ) => Effect.Effect<ArtworkPalette | null, LibraryStoreError>;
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

const make = Effect.gen(function* () {
  const db = yield* ClientDatabase;
  // Library reads leave the JS thread on the read connections (#1348).
  const { reads, initializeReleaseAnswers } = yield* SqliteDriver;
  // Release-answer migration is cache upkeep. Keep it off Library construction so a KV or
  // SQLite migration failure cannot prevent the Library from starting; a failure retries next launch.
  if (reads !== undefined) initializeReleaseAnswers?.(db, reads);
  const access = libraryStoreAccess(db, reads);
  const { attempt, attemptStepped, keptReads, writeAttempt, writes } = access;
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
  // The Library's credits and their splitter, kept between saves.
  const splits = creditSplits();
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

  const changes = playChanges();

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
    optimize: (when) => writeAttempt("optimize the database", () => optimizeDatabase(db, when)),

    countTracks: attempt("count tracks", (db) => countTracks(db)),

    countLibrary: attempt("count the library", (db) => libraryCounts(db)),
    measureScale: attempt("measure the library", (db) => libraryScale(db)),
    matchingSong: (song) => attempt("read matching song", (db) => selectMatchingSong(db, song)),
    matchingSongs: (songs) =>
      attempt("read matching songs", (db) => selectMatchingSongs(db, songs)),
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
    albumSongCounts: (albumIds) =>
      attempt("read albums' song counts", (db) => selectAlbumSongCounts(db, albumIds)),

    playableSongIds: attempt("read Home seed ids", (db) => selectPlayableSongIds(db)),
    songArtists: (ids) => attempt("read Home's seeds' artists", (db) => selectSongArtists(db, ids)),

    songsByIds: (ids) =>
      attempt("read queued songs", (db) => selectPlayableSongs(db, ids).filter(songHasFile)),
    videoIds: (ids) => attempt("read the songs' video ids", (db) => selectVideoIds(db, ids)),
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
    shuffleSongs: (trackIds) =>
      attempt("read the songs' artists, genres and albums", (db) => shuffleSongs(db, trackIds)),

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
  });
});

export const layer = Layer.effect(LibraryStore, make).pipe(
  Layer.provide(databaseLayer),
  Layer.provide(sqliteDriverLayer),
);
