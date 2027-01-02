/** Reviewed declaration identities. Keep reasons specific; never allow directories. */
export interface Exception {
  readonly reason: string;
  /** Existing opening-path debt: remove this entry when this ticket lands. */
  readonly removeIn?: number;
  readonly capabilities?: readonly string[];
  readonly kind?: "opening" | "gesture";
  /** Reviewed fixed opening boundary, backed by behavioral settlement tests. */
  readonly deferred?: {
    readonly settlement: "screen" | "nowPlaying";
    readonly connectivity: "android";
    readonly tests: readonly string[];
  };
}
export const LIBRARY_SEEDS = [
  "library/playlistStore.ts#playlistRecommendationInput",
  "library/playlistRecommendationSource.ts#playlistRecommendationInput",
  "library/playlistRecommendationInputs.ts#sharePlaylistRecommendationInputs",
  "library/playlistRecommendationInputs.ts#observePlaylistRecommendationInputs",
  "library/songStore.ts#listSongs",
  "library/songStore.ts#matchingSong",
  "library/songStore.ts#matchingSongs",
  "library/mixStore.ts#mixSongs",
  "library/mixStore.ts#mixArtists",
  "library/mixStore.ts#mixSongsInOrder",
  "library/mixStore.ts#mixArtistsInOrder",
  "library/collectionStore.ts#listArtists",
  "library/tasteStore.ts#tasteHistory",
  "library/statsStore.ts#countedListening",
  "library/statsStore.ts#countedListeningPage",
  "@wave/client/db/stats.ts#countedListening",
  "@wave/client/db/stats.ts#countedListeningPage",
  "stats/Stats.ts#recaps",
  "@wave/client/db/taste.ts#tasteHistory",
  "library/hooks.ts#songs",
  "library/hooks.ts#artists",
  "library/hooks.ts#useArtists",
  "library/hooks.ts#useLoadedArtists",
  ...[
    "currentLibraryFinder",
    "currentLibraryFinderInSlices",
    "useLoadedLibraryFinder",
    "useBuiltLibraryFinder",
    "useLibraryFinder",
    "useLoadedInLibrary",
    "useInLibraryBetweenFrames",
  ].map((name) => `ytmusic/libraryFinder.ts#${name}`),
  "../../../packages/core/src/ytMusic.ts#libraryFinder",
  "../../../packages/core/src/ytMusic.ts#libraryFinderSteps",
  "../../../packages/core/src/ytMusic.ts#libraryImportFinderSteps",
  "../../../packages/core/src/playlistImport.ts#planLinkImportSteps",
  "../../../packages/core/src/playlistImport.ts#importLibraryIndexSteps",
  "../../../packages/core/src/ytArtist.ts#libraryArtistFinder",
];

export const NETWORK_SEEDS = [
  "global#fetch",
  ...[
    "searchSongs",
    "searchVideos",
    "searchArtists",
    "searchAlbums",
    "searchCommunityPlaylists",
    "homePlaylistShelves",
    "artist",
    "album",
    "playlist",
    "libraryPlaylists",
    "ownPlaylist",
    "createPlaylist",
    "editPlaylist",
    "radio",
    "artistRadio",
    "radioMore",
    "related",
    "cacheArtwork",
    "checkSession",
    "signIn",
  ].map((name) => `ytmusic/YtMusic.ts#${name}`),
  ...[
    "searchSongs",
    "searchVideos",
    "searchArtists",
    "searchAlbums",
    "searchCommunityPlaylists",
    "homePlaylistShelves",
    "artist",
    "playlist",
    "playlistMore",
    "libraryPlaylists",
    "ownPlaylist",
    "createPlaylist",
    "editPlaylist",
    "songRadio",
    "artistRadio",
    "startedRadio",
    "radioMore",
    "related",
    "cacheArtwork",
    "checkSession",
    "signIn",
    "schedulePreDownload",
  ].map((name) => `native/waveYtMusic.ts#${name}`),
  ...["album", "watchSong", "lyrics"].map((name) => `native/waveYtDownloads.ts#${name}`),
  // The sync service's routes, Genius and shows among them, sent with the session.
  "native/waveAccount.ts#request",
];

/** Whole-Library reads must state their actual trigger and frequency, beyond why they exist. */
export interface WholeLibraryException extends Exception {
  readonly howOften: string;
}
/** How often a visible page or menu that follows the shared Library finder builds it. */
const FOLLOWED_FINDER =
  "Once per shared Library query version while this visible page or menu follows it; unchanged renders reuse the finder.";

export const WHOLE_LIBRARY: Record<string, WholeLibraryException> = {
  "canvas/scenarios.tsx#targetFor": {
    howOften: "Once per canvas page load with a targeted ?state= scenario; never on the phone.",
    reason:
      "The browser canvas picks a scenario's target row with Core's canvasTarget; src/canvas never reaches an Android bundle (scripts/canvas/androidBundle.test.ts).",
    capabilities: ["library/collectionStore.ts#listArtists", "library/songStore.ts#listSongs"],
  },
  "canvas/scenarios.tsx#CANVAS_SCENARIOS": {
    howOften: "Once per canvas page load of ?state=sort-card-open; never on the phone.",
    reason:
      "The browser canvas's Sort scenario checks whether Songs has its Sort button; src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "canvas/selectionScenarios.ts#DRAG_SELECT_SCENARIOS": {
    howOften:
      "Once per canvas page load of a ?state=drag-check, drag-uncheck or drag-autoscroll; never on the phone.",
    reason:
      "The browser canvas checks whether Songs has rows to drag over (an empty Library shows its first run); src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "canvas/selectionScenarios.ts#DRAG_SELECT_PAGE_SCENARIOS": {
    howOften: "Once per canvas page load of ?state=drag-playlist; never on the phone.",
    reason:
      "The browser canvas builds the drag-select sample playlist from the Library's first songs; src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "canvas/selectionScenarios.ts#PLAYLIST_PRESENCE_SCENARIOS": {
    howOften: "Once per canvas page load of a ?state=playlist-* scenario; never on the phone.",
    reason:
      "The browser canvas builds Add to Playlist's sample playlists from the Library's first songs (and its longest title); src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "canvas/undoScenarios.ts#playlistReplaced": {
    howOften: "Once per canvas page load of ?state=undo-playlist-replaced; never on the phone.",
    reason:
      "The browser canvas replaces a playlist's songs with the Library's first ones; src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "canvas/undoScenarios.ts#djCleared": {
    howOften: "Once per canvas page load of ?state=undo-dj-cleared; never on the phone.",
    reason:
      "The browser canvas picks artists on DJ only when the Library has songs; src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "canvas/kindCards.tsx#showKindCards": {
    howOften: "Once per canvas page load of ?state=kind-cards; never on the phone.",
    reason:
      "The browser canvas draws the kind cards over the Library's albums, artists, songs and playlists; only the artist and song lists are whole-Library capabilities. src/canvas never reaches an Android bundle.",
    capabilities: ["library/collectionStore.ts#listArtists", "library/songStore.ts#listSongs"],
  },
  "canvas/artistInLibraryFixture.ts#canvasArtistPage": {
    howOften:
      "Once per canvas page load of an artist tabs scenario (?state=artist-tabs-in-library, yt-artist-tabs and the rest); never on the phone.",
    reason:
      "The browser canvas picks the streamed songs it adds to an artist's YT Music page from other artists' Library songs. src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "canvas/globalChartFixture.ts#canvasGlobalChart": {
    howOften:
      "Once per canvas page load with YT Music on and no chart kept (Global top's scenarios); never on the phone.",
    reason:
      "The browser canvas answers the native global chart read with a spread of the snapshot's songs, one per artist. src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "canvas/otherOrbitsFixture.ts#otherOrbitsFixture": {
    howOften: "Once per canvas page load of an ?state=other-orbits scenario; never on the phone.",
    reason:
      "The browser canvas picks the made-up people's songs from the Library's, one per album with a cover. src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "canvas/partyScenarios.ts#requestable": {
    howOften: "Once per canvas page load of a ?state=party-* scenario; never on the phone.",
    reason:
      "The browser canvas picks the songs its made-up guests request from the Library's, with covers and away from the queue. src/canvas never reaches an Android bundle.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "library/playlistSuggestionsVisit.ts#phoneHost": {
    howOften:
      "Once per settled visible playlist visit, whether or not the section ever mounts; source edits coalesce into one refresh, never while hidden.",
    reason:
      "The visit's renewal waits for screen settlement once and a refill for a free turn; either is aborted on loss of screen sight (including Now Playing), and reads the shared recommendation snapshot plus stepped Core ranking. Public behavior/work counts: playlistRecommendationVisit.test.ts and db/regressionSweep.test.ts.",
    capabilities: ["library/playlistRecommendationSource.ts#playlistRecommendationInput"],
  },
  "library/playlistRecommendationSource.ts#inputs": {
    howOften:
      "Once per shared snapshot version requested by a settled visit; retained for at most sixty idle seconds.",
    reason:
      "#633: the app's playlist inputs over the recommendation snapshot (Library, catalog, stars), read only once a settled visit asks; the Library's tracks are derived once per snapshot read. Membership/feedback are scoped to the requesting playlist. Real SQLite tests: playlistRecommendationInputs.test.ts.",
    capabilities: ["library/playlistRecommendationInputs.ts#sharePlaylistRecommendationInputs"],
  },
  "library/playlistRecommendationInputs.ts#observePlaylistRecommendationInputs": {
    howOften:
      "Once per source version while observed; changes share a pending read and idle snapshots expire after sixty seconds.",
    reason:
      "Desktop replays' and tests' copy of the app's recommendation snapshot: counts Library changes and catalog writes as source versions and releases both listeners on disposal. Each part is paged and kept for at most a lazy sixty-second idle time.",
    capabilities: ["library/playlistRecommendationInputs.ts#sharePlaylistRecommendationInputs"],
  },
  "library/startupJobs.ts#readImportDownloadInput": {
    howOften:
      "Once per resumed filled import download preparation, after startup settlement; never per download landing.",
    reason:
      "A kept filled import prepares download membership after settlement; source SQL is indivisible, indexing and per-entry matching yield. Actual store coverage: startupJobs.test.ts.",
    capabilities: [
      "../../../packages/core/src/ytMusic.ts#libraryImportFinderSteps",
      "library/songStore.ts#listSongs",
    ],
  },
  "library/ytLibraryImport.ts#buildLibraryIndex": {
    howOften:
      "At most once per playlist read (From YT Music or From Spotify, or a retry), and once per batch while the Library stays unchanged: shared by its playlists (#759) until the Library version moves (downloads landing bump it), dropped once no import reads.",
    reason:
      "A queued or explicitly retried library import builds its matching index on settled startup turns, in budgeted steps; never an opening read. Reuse across a batch is covered by importIndexCache.test.ts; source order and pause/retry semantics by startupJobs.test.ts and libraryImportResume.test.ts.",
    capabilities: ["../../../packages/core/src/playlistImport.ts#importLibraryIndexSteps"],
  },
  "stats/statsLive.ts#readListeningPages": {
    howOften:
      "Once per requested period and source version, in pages of at most 512 events per free turn.",
    reason:
      "The sole listening source seam reads at most 512 raw events by indexed keyset per cancellable free turn, shared by availability and explicit Recap stories. Core retains all local calendar policy. recapAvailability.test.ts verifies real SQL bounds and semantic equality.",
    capabilities: ["library/statsStore.ts#countedListeningPage"],
  },
  "stats/statsLive.ts#readRecapAvailability": {
    howOften:
      "Once per changed history/calendar version: every page on the first read, then only the pages a write may have touched (#1622), at most 512 events per free turn.",
    reason:
      "Recap availability keeps each history page's totals between reads and re-reads from the first page a write dropped, by the same indexed keyset per cancellable free turn. recapAvailabilityWrites.test.ts verifies the page reads per write and equality with a full read.",
    capabilities: ["library/statsStore.ts#countedListeningPage"],
  },
  "stats/recapAvailabilityLive.ts#getRecapAvailability": {
    howOften:
      "Once per changed history/calendar version after settlement or during background playback.",
    reason:
      "The player and Stats share one bounded Stats.recaps read, retaining qualifying periods for Home before release. Real store/cache tests verify zero return SQL, hidden coalescing, cancellation and stale-result rejection.",
    capabilities: ["stats/Stats.ts#recaps"],
  },
  "app/library/discover-mix/[id].tsx#DiscoverMixScreen": {
    howOften: FOLLOWED_FINDER,
    reason: "Visible mix page resolves streamed entries against Library files.",
    capabilities: ["ytmusic/libraryFinder.ts#useLibraryFinder"],
  },
  "nowPlaying/RelatedView.tsx#RelatedView": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Now Playing's Related screen, opened by the title's chevron or the playing song's card, lists a related song the Library has as the Library song (#971); it follows the finder only while the screen shows its answer.",
    capabilities: ["ytmusic/libraryFinder.ts#useLibraryFinder"],
  },
  "home/DiscoverMixActions.tsx#DiscoverMixActionsMenu": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Explicitly opened mix menu resolves downloads and playlist entries; not an always-mounted control.",
    capabilities: [
      "ytmusic/libraryFinder.ts#useLibraryFinder",
      "ytmusic/libraryFinder.ts#useLoadedInLibrary",
    ],
  },
  "home/DiscoverMixActions.tsx#openDiscoverMixActions": {
    howOften: "Once per explicit mix menu action; finder reads are shared per Library version.",
    reason:
      "Explicitly opened mix menu resolves downloads and playlist entries; not an always-mounted control.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "home/magicQueueSection.ts#startStreamedMagicQueueFrom": {
    howOften:
      "Once per Discover Magic Queue tile press; the indexed query returns one matching song.",
    reason:
      "The explicit start uses the indexed recording match to resolve its picked stream to a Library file before playback, while keeping the session seeded by the stream. The matchingSong.test.ts fixture checks the indexed query returns fewer than ten rows in a 1,000-track Library.",
    capabilities: ["library/songStore.ts#matchingSong"],
  },
  "madeForYou/globalChart.ts#readChartCopies": {
    howOften:
      "Once per kept global chart (at most weekly) when Home or Global top's page first reads it, and again after a Library change while either is in sight (at most every 1.5 s); and, with YT Music on, once when Android Auto first lists, opens or plays a smart playlist after a Library change, a new local day or a change of the other sources (`madeForYouNow` keeps its last answer otherwise).",
    reason:
      "Global top's 50 chart rows are matched to their Library recordings in one indexed read on match_title, like a mix build's radio songs, beside one read of the songs downloaded from those videos; the read returns at most a few rows per title, off the JS thread. Covered by the matchingSong.test.ts fixture's indexed-query bound.",
    capabilities: ["library/songStore.ts#matchingSongs"],
  },
  "home/mixBuildLibrary.ts#readMixBuildLibrary": {
    howOften:
      "Once per cold Home mix build (before the recommendation snapshot completes), and one radio-song match read per build's radios.",
    reason:
      "The cold mix build reads the Library's songs and artists whole, one read each off the JS thread (#1348, #1351), and matches all of a build's radio songs to their Library recordings in one indexed read; its steps take Home-only turns. Covered by library/databaseTests/homeMixReads.test.ts and home/mixBuildLibrary.test.ts.",
    capabilities: [
      "library/mixStore.ts#mixSongs",
      "library/mixStore.ts#mixArtists",
      "library/songStore.ts#matchingSongs",
    ],
  },
  "home/mixInputs.ts#readRows": {
    howOften:
      "On the first read of Home's mix inputs, and after a Library change (a scan, a deleted or edited song): plays and playlist edits keep the songs and artists read (#1553).",
    reason:
      "Home's mix inputs read each source whole, one read off the JS thread (#1348, #1351), so a build's read count doesn't grow with the Library; SQLite orders the songs and artists, and the song list read since the last write is taken with only its genre tags read (#1588); summing runs in 8 ms steps. Covered by library/databaseTests/homeMixReads.test.ts, keptMixInputs.test.ts and db/mixInputs.test.ts.",
    capabilities: ["library/mixStore.ts#mixSongsInOrder", "library/mixStore.ts#mixArtistsInOrder"],
  },
  "home/mixInputs.ts#readMixInputsAfter": {
    howOften:
      "With the songs and artists (`readRows`): the Library finder is kept until the Library changes (#1553).",
    reason:
      "The finder of the owner's known songs indexes the Library once, a song per step on Home's turns, and a play or a playlist edit keeps it. Covered by library/databaseTests/keptMixInputs.test.ts.",
    capabilities: ["../../../packages/core/src/ytMusic.ts#libraryFinderSteps"],
  },
  "playback/hooks.ts#playingIds": {
    howOften:
      "Once per current queue recording when playback identity is first read or that entry changes.",
    reason:
      "The targeted lookup resolves the current streamed song to its Library recording for playback identity; it reads one indexed match rather than the Library song list. Covered by playingIds.test.ts.",
    capabilities: ["library/songStore.ts#matchingSong"],
  },
  "home/discoverMixes.ts#useLibraryTracks": {
    howOften:
      "Once per shared songs-query version while a mix page or menu is visible; Home does not follow these rows.",
    reason:
      "Visible mix page and menu resolve Library tracks; Home's saved mixes blend without this hook.",
    capabilities: ["library/hooks.ts#songs"],
  },

  "library/BrowseLists.tsx#ArtistsList": {
    howOften:
      "Once per shared artists-query version while the Artists list is visible; unchanged renders reuse the rows.",
    reason: "Visible Library Artists list displays all artists.",
    capabilities: ["library/hooks.ts#useArtists"],
  },
  "library/followArtistSearch.ts#useFollowArtistSearch": {
    howOften:
      "Once per shared artists-query version while the Followed artists search is open; the finder is rebuilt only when that list changes, never per keystroke.",
    reason:
      "Following an artist searches the Library's artists by name before Deezer answers (#808). It shares the Artists list's query and builds one finder per list version; typing only asks the finder.",
    capabilities: ["library/hooks.ts#useArtists"],
  },
  "library/recognizedSelection.ts#useRecognizedSelection": {
    howOften:
      "Only while Recognized songs is selecting: the shared songs query, followed until the selection ends. Opening the page or a row's menu reads nothing.",
    reason:
      "A selected match acts as its Library song when there is one (#2668), so the bar needs the Library's songs and its finder once rows are checked. It shares the Songs list's query and the finder kept for those rows. recognizedSelection.test.ts covers that nothing is read before selecting.",
    capabilities: ["library/hooks.ts#songs"],
  },
  "library/hooks.ts#listArtists": {
    howOften:
      "Once per shared query source version while followed; all active readers share the result.",
    reason:
      "Shared query definitions, used by the visible Library lists and background search index.",
    capabilities: ["library/collectionStore.ts#listArtists"],
  },
  "library/hooks.ts#listSongs": {
    howOften:
      "Once per shared query source version while followed; all active readers share the result.",
    reason:
      "Shared query definitions, used by the visible Library lists and background search index.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "library/tasteStore.ts#tasteStore": {
    howOften:
      "Service construction registers effects without reading; callers determine each execution frequency.",
    reason: "The store implements taste history.",
    capabilities: ["@wave/client/db/taste.ts#tasteHistory"],
  },
  "library/statsStore.ts#statsStore": {
    howOften:
      "Service construction registers effects without reading; callers determine each execution frequency.",
    reason:
      "The store implements bounded counted-listening pages. Its legacy whole-history driver remains a compatibility/control capability only; production Stats callers must use the separately inventoried bounded seam.",
    capabilities: [
      "@wave/client/db/stats.ts#countedListening",
      "@wave/client/db/stats.ts#countedListeningPage",
    ],
  },
  "library/releaseDates.ts#generalInput": {
    howOften:
      "Once when automatic release lookup first needs the Library and again after a broad invalidation. Small changes read only the affected tracks.",
    reason:
      "The background release lookup (#939) covers every Library song, so it needs the whole list to find the songs due; a network or preference change reuses the kept list. Actual coverage: releaseDates.test.ts.",
    capabilities: ["library/songStore.ts#listSongs"],
  },
  "library/playlistImports.ts#listLibrary": {
    howOften: "Once per explicit playlist import or resumed import preparation.",
    reason: "An explicit playlist import matches entries against the Library before saving.",
    capabilities: ["library/songStore.ts#listSongs"],
  },

  "playback/ActionsMenu.tsx#usePlaylistDownloadEntries": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Visible playlist menu checks which entries are downloaded, and offers Downloaded only once the Library is read; created for a user action.",
    capabilities: [
      "ytmusic/libraryFinder.ts#useLoadedInLibrary",
      "ytmusic/libraryFinder.ts#useLoadedLibraryFinder",
    ],
  },
  "playback/itemActions.ts#useStreamedSongFinder": {
    howOften: FOLLOWED_FINDER,
    reason: "A visible selection/menu resolves streamed items for user actions.",
    capabilities: ["ytmusic/libraryFinder.ts#useLibraryFinder"],
  },
  "playback/actionTargets.ts#targetEntries": {
    howOften:
      "Once per chosen queue or playlist action; finder reads are shared per Library version.",
    reason:
      "A chosen queue or playlist action expands checked releases and then acquires the current finder. Selection sources and metadata-only bar planning never call it; Core's selectionEntries tests cover the reading order, matching and page order.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "playback/itemActions.ts#songMenuActions": {
    howOften:
      "Once per explicit song menu open (#1643); finder reads are shared per Library version.",
    reason:
      "A song's menu plans its entries once when it opens. Reversible controls update in place and each entry re-checks at tap time.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "playback/itemActions.ts#resolveSelectionTarget": {
    howOften: "Once per selection action press; finder reads are shared per Library version.",
    reason:
      "Only a selection bar's onPress acquires current Library matches before running its chosen song action. Entering selection uses the displayed metadata and disables finder, artist, link and missing-album reads.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "playback/rowSwipe.ts#runTrackSwipe": {
    howOften: "Once per completed swipe action; finder reads are shared per Library version.",
    reason:
      "A completed swipe resolves its one requested action; it does not subscribe while rows render.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },

  "library/openSongLink.ts#libraryFind": {
    howOften:
      "Once per song link opened (shared or tapped); finder reads are shared per Library version.",
    reason:
      "Opening a song link asks once whether the Library has the song as a file, so its Magic Queue starts from the file (#1054). Nothing follows the finder.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },

  "search/playSearchSong.ts#playSearchSong": {
    howOften:
      "Once per streamed song tapped in Search; finder reads are shared per Library version.",
    reason:
      "A tap on a streamed result asks whether the Library has it as a file, so its Magic Queue starts from the file (#958). Nothing follows the finder while rows render.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "search/openRecent.ts#librarySongNow": {
    howOften:
      "Once per tap or menu of a Library song among the recent searches whose saved id no longer names it; finder reads are shared per Library version.",
    reason:
      "A song a scan gave another id is found again by its names, so the tap plays it and never the song that has its id now (#2662). Showing the list reads nothing.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "search/openRecent.ts#recentSongNow": {
    howOften:
      "Once per tap or menu of a streamed song among the recent searches while YT Music is off; finder reads are shared per Library version.",
    reason:
      "With YT Music off the tap plays the Library's file of the song when it has one, as search does (#2662). Showing the list reads nothing.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "search/recentMenu.ts#songMenu": {
    howOften:
      "Once per explicit menu of a streamed song among the recent searches; finder reads are shared per Library version.",
    reason:
      "The menu is the Library's when it has the song, as the row's tap plays it (#3259). Showing the list reads nothing.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "search/playFromLyricLine.ts#isCurrent": {
    howOften:
      "Once per streamed lyric result's time tapped while a Library song plays; finder reads are shared per Library version.",
    reason:
      "The time seeks instead of starting a queue when its song already plays, and a row's tap plays a streamed song from the Library's file (playSearchSong), so it asks the same finder whether the playing file is that song (#2408). Nothing follows the finder while rows render.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },

  "search/searchIndex.ts#releasesOf": {
    howOften:
      "Once per artist/album rows the kept search index shows, built on first use; never per keystroke.",
    reason:
      "Search deliberately shares the lists and lazily builds lookups; its index is built in yielding background steps.",
    capabilities: ["../../../packages/core/src/ytArtist.ts#libraryArtistFinder"],
  },
  "search/searchIndex.ts#SOURCES": {
    howOften:
      "Each source once per session, then once per edit that reaches it; a scan batch or download patches its songs by id, and the other sources follow bursts at most once per 1.5 s throttle. Never per Search open, focus or keystroke.",
    reason:
      "Search's index is kept in memory for the session (#1354), and a restart with the Library unchanged keeps it (#2248): Core's createSearchIndexFollower decides each read, reads run off the JS thread (#1348), preparing only re-prepares rows whose text changed, in background slices, and a keystroke looks the query up by its first letters instead of scanning the Library.",
    capabilities: ["library/hooks.ts#artists", "library/hooks.ts#songs"],
  },
  "ytmusic/albumSection.ts#useYtAlbumSection": {
    howOften: FOLLOWED_FINDER,
    reason:
      "The album opening policy enables the shared finder only after local content and screen settlement, with a loaded online release. Its local rows and offline note draw independently. albumOpening.test.ts checks real-store work and row placement.",
    capabilities: ["ytmusic/libraryFinder.ts#useBuiltLibraryFinder"],
  },
  "ytmusic/artistPage.ts#useLibraryReleases": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Only a settled, usable-network YT artist page with a standing full answer activates the shared artist/album identities and song finder. Offline/loading/failure render without those reads. See ytArtistPageOpening.test.ts and detailOpening.test.ts.",
    capabilities: [
      "../../../packages/core/src/ytArtist.ts#libraryArtistFinder",
      "library/hooks.ts#useArtists",
    ],
  },
  "ytmusic/artistPage.ts#useSimilarArtists": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Only a settled artist page (YT Music's, or the Library's through useArtistKeptPage) that lists similar artists reads the Library's artists, to tell which Fans might also like tiles open a Library page. It runs offline too, where the shelf of a page seen before still shows. No request is made. See ytArtistPageOpening.test.ts, artistPageLookup.test.ts and similarArtistLinks.test.ts.",
    capabilities: [
      "../../../packages/core/src/ytArtist.ts#libraryArtistFinder",
      "library/hooks.ts#useLoadedArtists",
    ],
  },
  "ytmusic/artistPage.ts#useYtArtistPage": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Only a settled, usable-network YT artist page with a standing full answer activates the shared artist/album identities and song finder. Offline/loading/failure render without those reads. See ytArtistPageOpening.test.ts and detailOpening.test.ts.",
    capabilities: ["ytmusic/libraryFinder.ts#useLoadedLibraryFinder"],
  },
  "ytmusic/artistSection.ts#useDeferredArtistSection": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Online additions only: the artist opening policy gates this shared finder on local content, screen settlement, Online and a standing full answer. Library mode and missing, pending, partial or expired answers do not subscribe. See ytArtistOpening.test.ts and artistOpening.test.ts.",
    capabilities: ["ytmusic/libraryFinder.ts#useLoadedLibraryFinder"],
  },

  "playback/magicQueueRadio.ts#rankMagicRadios": {
    howOften:
      "Once per Magic Queue batch, and only when the recommendation snapshot hasn't indexed the Library's recordings yet (a cold session).",
    reason:
      "#1448: a cold batch indexes its playable songs once, a song per step on free turns, so each radio song looks up its title instead of matching the whole Library. Covered by Core's ytMusic finder tests and magicBatchSlices.test.ts.",
    capabilities: ["../../../packages/core/src/ytMusic.ts#libraryFinderSteps"],
  },
  "ytmusic/libraryFinder.ts#finderOver": {
    howOften:
      "Lazily on first lookup per rows identity; weakly cached while those rows remain reachable.",
    reason:
      "One shared finder implementation, built whole on first lookup or in steps between frames for a long list; following/building callers are inventoried separately.",
    capabilities: [
      "../../../packages/core/src/ytMusic.ts#libraryFinder",
      "../../../packages/core/src/ytMusic.ts#libraryFinderSteps",
    ],
  },
  "ytmusic/libraryFinder.ts#songsQuery": {
    howOften:
      "Query definition only; active hooks and current reads share results per Library version.",
    reason:
      "One shared finder implementation; following/building callers are inventoried separately.",
    capabilities: ["library/hooks.ts#songs"],
  },
  "ytmusic/libraryFinder.ts#useBuiltLibraryFinder": {
    howOften:
      "Follows the shared songs query only while active; one finder per rows identity, never per row.",
    reason:
      "#3358: an album's page waits for the finder to be built between frames instead of building it in a render as it opens. Covered by libraryFinder.test.ts.",
    capabilities: ["ytmusic/libraryFinder.ts#useLoadedLibraryFinder"],
  },
  "ytmusic/libraryFinder.ts#useInLibraryBetweenFrames": {
    howOften: FOLLOWED_FINDER,
    reason:
      "A long list asks about its songs in free turns, so opening it builds nothing in a render; its one caller is a visible playlist's download button.",
    capabilities: ["ytmusic/libraryFinder.ts#useLoadedLibraryFinder"],
  },
  "ytmusic/libraryFinder.ts#useLibraryFinder": {
    howOften:
      "Follows the shared songs query only while active; one finder per rows identity, never per row.",
    reason:
      "One shared finder implementation; following/building callers are inventoried separately.",
    capabilities: ["ytmusic/libraryFinder.ts#useLoadedLibraryFinder"],
  },
  "ytmusic/libraryFinder.ts#useLoadedInLibrary": {
    howOften:
      "Follows the shared songs query only while active; one finder per rows identity, never per row.",
    reason:
      "One shared finder implementation; following/building callers are inventoried separately.",
    capabilities: ["ytmusic/libraryFinder.ts#useLoadedLibraryFinder"],
  },
  "ytmusic/YtAlbumActions.tsx#YtAlbumActionsMenu": {
    howOften: FOLLOWED_FINDER,
    reason: "Explicit album menu resolves downloaded songs while the card is shown.",
    capabilities: [
      "ytmusic/libraryFinder.ts#useLibraryFinder",
      "ytmusic/libraryFinder.ts#useLoadedInLibrary",
    ],
  },
  "ytmusic/YtPlaylistHead.tsx#YtPlaylistActionsMenu": {
    howOften: FOLLOWED_FINDER,
    reason: "Explicit playlist menu resolves downloaded songs while the card is shown.",
    capabilities: ["ytmusic/libraryFinder.ts#useInLibraryBetweenFrames"],
  },
  "ytmusic/YtArtistActions.tsx#readSongs": {
    howOften: "Once per explicit artist menu action; finder reads are shared per Library version.",
    reason: "Explicit artist menu resolves its entries at action time.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },

  "ytmusic/YtDownloads.ts#forgetSettledFailures": {
    howOften:
      "Once per launch when failures exist; uses the current shared finder, built in background slices, never per journal event.",
    reason:
      "Download recovery runs on explicit/background work; the failed-download UI follows only while shown.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinderInSlices"],
  },
  "ytmusic/YtDownloads.ts#requeueThrottledFailures": {
    howOften:
      "Once per install migration, retried next launch on failure; uses the current shared finder, built in background slices.",
    reason:
      "Download recovery runs on explicit/background work; the failed-download UI follows only while shown.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinderInSlices"],
  },
  "ytmusic/YtDownloads.ts#useFailedDownloadsInput": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Download recovery runs on explicit/background work; the failed-download UI follows only while shown.",
    capabilities: ["ytmusic/libraryFinder.ts#useLoadedLibraryFinder"],
  },
  "recognize/recognizeDeps.ts#recognizeDeps": {
    howOften:
      "Once per recognized match after capture ends, from an explicitly opened card or tile tap; constructing the adapter and listening do not read the Library.",
    reason:
      "The card and tile share this adapter: resolution needs the Library before searching online, using the shared songs query. startRecognizeSession finishes capture once before resolving a match, so listening updates cannot trigger reads. resolveRecognition.test.ts covers one Library read per match and no online search for a Library match.",
    capabilities: ["library/hooks.ts#songs"],
  },
  "recognize/RecognizeCard.tsx#RecognizeCardContent": {
    howOften: "Once per shared Library version while a streamed result is visible.",
    reason:
      "The explicitly opened result card follows download membership only for a streamed result and rechecks identity before saving, so a completed download is not offered again or saved as a streamed duplicate.",
    capabilities: ["ytmusic/libraryFinder.ts#useLoadedInLibrary"],
  },
  "recognize/recognizedStar.ts#useRecognizedStarred": {
    howOften: FOLLOWED_FINDER,
    reason:
      "The explicitly opened result card and Genius result menu read a streamed song's star as Now Playing does, Library copy first, so the star shows what a tap would change.",
    capabilities: ["ytmusic/libraryFinder.ts#useLibraryFinder"],
  },
  "recognize/recognizedStar.ts#currentRecognizedStarred": {
    howOften:
      "Once per tile match settled and per star button tap on its notification; never while listening.",
    reason:
      "The notification's star button reads the song's star once, as its label, without a screen to follow the finder; finder reads are shared per Library version.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "recognize/recognizedStar.ts#starRecognized": {
    howOften:
      "Once per explicit star tap on the card, the Genius result menu or the match notification.",
    reason:
      "A streamed song with a Library copy stars that copy, so the star write resolves Library identity at tap time as starSongs does elsewhere.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "recognize/resolveRecognitionSave.ts#resolveRecognitionSave": {
    howOften:
      "Once per streamed match saved: Add to Playlist on the card or the Genius result menu. Never while listening.",
    reason:
      "It rechecks Library identity at save time, so a download completed during recognition is saved as the Library track and not as a stream.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "recognize/startRecognizeTile.ts#startRecognizeTile": {
    howOften:
      "Once per result notification tap for songs, unless the live lookup is reused. Registering callbacks and listening read nothing.",
    reason:
      "The result callback resolves a kept notification answer against current songs without another search; followRecognizeTile reuses an in-flight lookup when available. recognizeTile.test.ts covers saving and notification result reuse.",
    capabilities: ["library/hooks.ts#songs"],
  },
  "recognize/startRecognizeTile.ts#recognizeTileResult": {
    howOften:
      "Once per explicit result notification tap when the tile follower is unavailable; otherwise delegates to its result callback, which can reuse the live lookup.",
    reason:
      "Opening a kept notification result needs current Library identity after the runtime restarts. This fallback reads the shared songs query only for that explicit action and resolves the kept answer without searching, rather than subscribing during startup or listening.",
    capabilities: ["library/hooks.ts#songs"],
  },
  "search/GeniusHitActions.tsx#geniusHitLookup": {
    howOften:
      "Once per tap or long press on a Genius result in Search's Lyrics section (a tap while one resolves is ignored); showing the results reads nothing.",
    reason:
      "A tap and the menu both resolve the hit as Recognize resolves a match (resolveRecognition), which needs the Library before searching online, using the shared songs query. geniusHitMenu.test.ts covers no online search for a Library match.",
    capabilities: ["library/hooks.ts#songs"],
  },
  "search/GeniusHitActions.tsx#GeniusHitActionsMenu": {
    howOften: "Once per shared Library version while a streamed result's menu is open.",
    reason:
      "As Recognize's result card, the explicitly opened menu follows download membership only for a streamed result, so a completed download is not offered again.",
    capabilities: ["ytmusic/libraryFinder.ts#useLoadedInLibrary"],
  },
  "ytmusic/YtSongActions.tsx#runYtSongSwipe": {
    howOften:
      "Once per completed song swipe or Magic Queue slot tap in Now Playing; finder reads are shared per Library version.",
    reason:
      "Explicit song menus, completed swipes and the Magic Queue slot's tap on a streamed playing song resolve Library identity for their action.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "ytmusic/YtSongActions.tsx#runYtSongAction": {
    howOften:
      "Once per tap on a song entry of Recognize's result card or a Genius result's menu (#1845); finder reads are shared per Library version.",
    reason:
      "Those entries run a streamed song's menu entry as the menu does, so they resolve its Library identity at tap time, as the menu's own taps do.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "ytmusic/YtSongActions.tsx#ytSongMenuOnce": {
    howOften:
      "Once per explicit YT Music song menu open (#1643); finder reads are shared per Library version.",
    reason:
      "A streamed song's menu plans its entries once when it opens. Reversible controls update in place and each entry re-checks at tap time.",
    capabilities: ["ytmusic/libraryFinder.ts#currentLibraryFinder"],
  },
  "ytmusic/YtSongList.tsx#useYtAlbumDownloadButton": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Only nonempty online album songs after screen settlement activate this finder. Library album openings with no online answer start no cold follower.",
    capabilities: ["ytmusic/libraryFinder.ts#useBuiltLibraryFinder"],
  },
  "ytmusic/YtSongList.tsx#useYtPlaylistDownloadButton": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Visible online lists and their download buttons resolve local files between frames, once per list read; they are not the hidden Now Playing subtree.",
    capabilities: ["ytmusic/libraryFinder.ts#useInLibraryBetweenFrames"],
  },
  "ytmusic/YtSongList.tsx#useFavoritesDownloadButton": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Favorites' download button resolves its favorites without a file between frames, once per list read, as a playlist's does.",
    capabilities: ["ytmusic/libraryFinder.ts#useInLibraryBetweenFrames"],
  },
  "ytmusic/ytAlbumPage.ts#useYtAlbumPage": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Only a loaded YT Music album page after screen settlement follows the finder, to play the Library's file of each song it has; offline/loading pages render without acquiring it.",
    capabilities: ["ytmusic/libraryFinder.ts#useBuiltLibraryFinder"],
  },
  "ytmusic/ytPlaylistPage.tsx#useYtPlaylistPage": {
    howOften: FOLLOWED_FINDER,
    reason:
      "Only a loaded remote playlist after screen settlement follows the finder; offline/loading pages render without acquiring it.",
    capabilities: ["ytmusic/libraryFinder.ts#useLibraryFinder"],
  },
};
export const OPENING_REQUESTS: Record<string, Exception> = {
  "party/partySearch.ts#searchPartySongs": {
    kind: "gesture",
    reason:
      "Only a guest submitting the YouTube Music tab's search sends this request. Now Playing installs the listener. The host checks consent, connectivity, mobile data and the shared allowance before sending (#2445).",
  },
  "catalog/songArtwork.ts#useShownCover": {
    kind: "opening",
    reason:
      "Visible artwork recovery (#2539) waits for screen settlement and a cancellable free turn, checks Android connectivity and YT Music consent before each request and uses the shared search allowance for missing recordings. Only qualifying songs and albums persist artwork.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: [
        "apps/mobile/src/catalog/coverRecovery.test.ts",
        "apps/mobile/src/catalog/visibleArtwork.test.ts",
      ],
    },
  },
  "catalog/videoAlbumCovers.ts#useVideoAlbumCoverOf": {
    kind: "opening",
    reason:
      "A cover view drawing a video's thumbnail asks once for the square cover of the album the video is filed under (#2451): the watch page, then the album page (shared with album screens). Lookups run one at a time, newest first, each after the screen settles and on a free turn; at most 24 wait, and each checks YT Music, settlement and Android connectivity as it starts and before the album read. A video's answer is kept, so it's never asked again.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: ["apps/mobile/src/catalog/videoAlbumCoverLookups.test.ts"],
    },
  },
  "ytmusic/DownloadGroupControls.tsx#toggleDownloadGroup": {
    kind: "gesture",
    reason:
      "A tap on a download group's Pause or Resume (its controls, a page's menu or a playlist row's menu) resumes its downloads, whose queue may then search a song's recording; drawing the controls asks nothing.",
  },
  "recognize/RecognizeCard.tsx#openRecognize": {
    kind: "gesture",
    reason:
      "Recognize opens only on a tap: Search's button, the tile, the app shortcut, a match notification, or a Recognized songs row (#2576). A kept match reopens without searching (recognizeMatchResult); its card's actions and Listen Again ask only when chosen.",
  },
  "nowPlaying/playingSong.ts#deletePlayingSong": {
    kind: "gesture",
    reason:
      "A chosen Delete on the playing song (Now Playing's Download, a song menu's Delete) may stream it instead and cache its cover; opening the menu asks nothing.",
  },
  "library/removeListDownloads.ts#removeListDownloads": {
    kind: "gesture",
    reason:
      "Remove Downloads chosen in a playlist's or album's menu and confirmed (#2657) may stream the playing song instead of its deleted file and cache its cover; opening the menu asks nothing.",
  },
  "search/ytMusicSearch.ts#searchSongsOnly": {
    kind: "opening",
    reason:
      "Add Songs asks only YT Music's Songs endpoint after the query settles. Its hook checks Android connectivity before asking and waits for the shared Search allowance.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: ["apps/mobile/src/search/ytMusicSearch.test.ts"],
    },
  },
  "sync/askWaveService.ts#askWaveService": {
    kind: "opening",
    reason:
      "Home and a followed artist's page start the shows check only when one is due (checkDue). Each call waits for a settled turn, re-checks the switch and country, goes to the sync service's show routes only with a Wave account signed in, and fails without asking when Android says the phone is offline. A check costs at most three calls per artist (@wave/client's followShowsCheck.ts, which the phone gives this ask).",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: [
        "packages/client/src/follows/followChecks.test.ts",
        "packages/client/src/follows/showsCheck.test.ts",
      ],
    },
  },
  "stats/PlayedEntityViews.tsx#openOnlineAlbum": {
    kind: "gesture",
    reason:
      "A tap on a ranked or recently played online album resolves its missing browse id. Consent is checked before search and again before opening the page.",
  },
  "stats/PlayedEntityViews.tsx#usePlayedArtist": {
    kind: "opening",
    reason:
      "Visible online artist rows ask for their image after screen settlement, with execution-time YT consent and Android connectivity checks. In-flight name requests are shared; disabled entries show placeholders.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: ["apps/mobile/src/stats/playedEntityOpening.test.ts"],
    },
  },
  "playback/actionTargets.ts#targetEntries": {
    kind: "gesture",
    reason:
      "A chosen selection bar action reads the checked streamed releases. Rendering the page or bar never expands their tracklists; Core's selectionEntries tests cover matching and failure, mixedItems.test.ts that building the selection reads nothing.",
  },
  "playback/snapshotSongs.ts#findSnapshotSong": {
    kind: "gesture",
    reason:
      "A tap on a ranked or History song known only from its plays (#2472) searches YT Music for its recording in the shared Search allowance, then plays it; drawing the ranking asks nothing.",
  },
  "playback/actions.ts#dispatchWithYt": {
    kind: "gesture",
    reason:
      "A Play/Enqueue queue command saves the streamed tracks and caches their artwork; the command is not dispatched while a page renders.",
  },
  "share/songShare.ts#shareNowPlaying": {
    kind: "gesture",
    reason: "Now Playing Share opens the song-share card only after its Share button is pressed.",
  },
  "library/backgroundFill.ts#playlistOpened": {
    kind: "opening",
    reason:
      "The playlist screen passes its settlement boundary; playlistOpened ignores an unsettled call. Fill searches check Android before the allowance and again when their turn executes, through artistOpeningRequest.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: ["apps/mobile/src/ytmusic/detailOpening.test.ts"],
    },
  },
  "playback/actions.ts#playPage": {
    kind: "gesture",
    reason:
      "The page Play/Shuffle button or selected row starts this action; constructing the page does not play it.",
  },
  "playback/playTarget.ts#playTarget": {
    kind: "gesture",
    reason:
      "The Play/Shuffle choice in an explicitly opened menu runs playback, including caching streamed artwork.",
  },
  "library/tryAgainUnavailable.ts#tryAgainUnavailable": {
    kind: "gesture",
    reason: "Try Again for unavailable playlist entries searches only after its button is pressed.",
  },
  "ytmusic/YtDownloads.ts#runYtDownloadAction": {
    kind: "gesture",
    reason:
      "The album Download/Retry/Cancel button invokes this action; reading its progress never invokes it.",
  },
  "ytmusic/YtDownloads.ts#runYtPlaylistDownloadAction": {
    kind: "gesture",
    reason:
      "The playlist Download/Retry/Cancel button invokes this action after a press, not while its page mounts.",
  },
  "ytmusic/YtDownloads.ts#runFavoritesDownloadAction": {
    kind: "gesture",
    reason:
      "The Favorites Download/Retry/Cancel button and menu entries invoke this action after a press, not while the screen mounts.",
  },
  "ytmusic/DownloadGroupControls.tsx#cancelDownloadGroup": {
    kind: "gesture",
    reason:
      "A group's Cancel Downloads runs after a press and its alert; showing its progress line never runs it.",
  },
  "playback/itemActions.ts#itemActionPress": {
    kind: "gesture",
    reason:
      "A selected menu or selection-bar action runs here, after the user chooses it; rendering the action list does not run it.",
  },
  "playback/rowSwipe.ts#runTrackSwipe": {
    kind: "gesture",
    reason:
      "A committed row swipe dispatches its chosen action, including sharing or playback; mounted rows only construct callbacks.",
  },
  "library/promptForMusicFolder.ts#promptForMusicFolder": {
    kind: "gesture",
    reason:
      "The empty Library Add folder button opens a folder picker; choosing a folder starts the scan and background photo downloads.",
  },
  "library/playlistSuggestionRadios.ts#playlistSuggestionRadios": {
    kind: "opening",
    reason:
      "A visible settled playlist visit reads its drawn song radios. Execution-time Android connectivity is passed to the shared readers, so offline visits use cached pages. The shared setup does not read until this effect runs; each search and radio read has an eight-second limit.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: [
        "apps/mobile/src/library/playlistRecommendationVisit.test.ts",
        "apps/mobile/src/playback/songRadioReaders.test.ts",
        "apps/mobile/src/playback/songRadioSession.test.ts",
      ],
    },
  },
  "ytmusic/artistSection.ts#useDeferredArtistSection": {
    kind: "opening",
    reason:
      "Popular and Online share one artist reader: local content and screen settlement, Online selection, execution-time Android connectivity, the shared search allowance and current automatic Wi-Fi eligibility gate every opening/retry. Library selection, artist changes and leaving abort it; stale answers cannot publish. Saved Popular is local.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: [
        "packages/core/src/ytArtistOpening.test.ts",
        "apps/mobile/src/ytmusic/artistOpening.test.ts",
        "packages/core/src/ytPopularRead.test.ts",
        "apps/mobile/src/ytmusic/artistPopular.test.ts",
      ],
    },
  },
  "ytmusic/artistKeptPage.ts#useArtistKeptPage": {
    kind: "opening",
    reason:
      "The Library artist page's Fans might also like and About (#1280): one lookup of the artist's YouTube Music page per opening, only when Core's artistPageLookupDue says so (never looked up, no match a week ago, a failure a day ago, a kept page 30 days old) after local content and screen settlement. The Artists search takes a low-priority turn in the shared allowance; every request rechecks sight, settlement, the YT Music switch and Android connectivity when it runs, and leaving the page aborts it with nothing saved. Awards (#2048) then ask Wikidata's SPARQL endpoint (global fetch, ytmusic/wikidata.ts), then English Wikipedia's API for the awards list by its title (same file, #2062), at most once per opening, only when Core's artistAwardsLookupDue says so (a kept page whose own lookup isn't due; awards never looked up, no match a week ago, kept awards 30 days old, a failure a day ago), with the same checks before each request.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: [
        "packages/core/src/artistPageLookup.test.ts",
        "packages/core/src/wikidataAwards.test.ts",
      ],
    },
  },
  "ytmusic/artistKeptPage.ts#useYtArtistAwards": {
    kind: "opening",
    reason:
      "The YouTube Music artist page's Awards (#2043): Wikidata's SPARQL endpoint (global fetch, ytmusic/wikidata.ts), then English Wikipedia's API for the awards list (same file, #2062), at most once per opening, only when Core's ytArtistAwardsLookupDue says so (the page read and not being asked for, the screen settled, YT Music on, Android connectivity; awards never looked up, no match a week ago, kept awards 30 days old, a failure a day ago). Every request rechecks sight, settlement, the YT Music switch and connectivity when it runs, and leaving the page aborts it with nothing saved.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: [
        "packages/core/src/artistPageLookup.test.ts",
        "packages/core/src/wikidataAwards.test.ts",
      ],
    },
  },
  "ytmusic/albumSection.ts#useYtAlbumSection": {
    kind: "opening",
    reason:
      "The album opening policy gates artist/release asks and retries on local content and screen settlement. Each request checks Android at execution; local rows and offline notes need no finder or remote answer.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: [
        "packages/core/src/ytAlbumOpening.test.ts",
        "packages/core/src/ytArtistPageOpening.test.ts",
        "apps/mobile/src/ytmusic/albumOpening.test.ts",
        "apps/mobile/src/ytmusic/detailOpening.test.ts",
      ],
    },
  },
  "ytmusic/artistPage.ts#useYtArtistPage": {
    kind: "opening",
    reason:
      "A remote artist waits for screen settlement before asking and checks Android at execution. Its offline note renders immediately, including by-name openings with no saved answer or finder.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: [
        "packages/core/src/ytAlbumOpening.test.ts",
        "packages/core/src/ytArtistPageOpening.test.ts",
        "apps/mobile/src/ytmusic/albumOpening.test.ts",
        "apps/mobile/src/ytmusic/detailOpening.test.ts",
      ],
    },
  },
  "home/followedMix.ts#useFollowedMix": {
    kind: "opening",
    reason:
      "Followed artists mix draws the songs kept with each release at once. Only releases kept without songs are read, one at a time, after screen settlement; each YouTube Music album checks Android before its ask, and leaving the page stops the rest.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: ["apps/mobile/src/home/followedMix.test.ts"],
    },
  },
  "ytmusic/YtSongList.tsx#useYtListPage": {
    kind: "opening",
    reason:
      "Remote album/playlist reads and retries wait for screen settlement, except an album the player flies to: it is asked for on the way and its answer renders once landed (#3358). artistOpeningRequest checks Android at execution. Offline is rendered synchronously and unmount aborts the waiting effect.",
    deferred: {
      settlement: "screen",
      connectivity: "android",
      tests: [
        "packages/core/src/ytAlbumOpening.test.ts",
        "packages/core/src/ytArtistPageOpening.test.ts",
        "apps/mobile/src/ytmusic/albumOpening.test.ts",
        "apps/mobile/src/ytmusic/detailOpening.test.ts",
      ],
    },
  },
  "nowPlaying/useLyricsSearch.ts#useLyricsSearch": {
    kind: "gesture",
    reason:
      "LyricsView mounts only after selecting Lyrics; NowPlayingSheet starts on player and resets on hide. The explicit Lyrics search asks LRCLIB/YouTube, not the initial sheet opening.",
  },
  "nowPlaying/useGenius.ts#useGenius": {
    kind: "gesture",
    reason:
      "Genius is asked only in the explicitly selected Lyrics view showing lyrics, with Genius insights on and a Wave account signed in, and only while Now Playing is visible. Each sheet opening starts on player; the sync service's Genius routes and Google Translate are outside the three guarded hosts.",
  },
  "nowPlaying/useLyricsTranslation.ts#useLyricsTranslation": {
    kind: "gesture",
    reason:
      "Translation runs only in the explicitly selected Lyrics view with translation enabled. Each sheet opening starts on player; this Google Translate request is also outside the three guarded hosts.",
  },
  "playback/hooks.ts#usePlayPage": {
    kind: "gesture",
    reason:
      "Creates Play/Shuffle callbacks; network is reached only after the owner invokes a playback action.",
  },
  "ytmusic/YtDownloads.ts#downloadMissingSongs": {
    kind: "gesture",
    reason:
      "Queues a missing song only for an explicit Play/Download/Favorite action; rendering download status does not start it.",
  },
  "ytmusic/YtDownloads.ts#downloadYtSong": {
    kind: "gesture",
    reason:
      "Explicit Download/Favorite action queues a song; a screen opening only reads job status.",
  },
  "ytmusic/YtSongActions.tsx#run": {
    kind: "gesture",
    reason:
      "Completed swipe or chosen menu action; sharing/downloading is never called by row mount.",
  },
  "ytmusic/YtPlaylistHead.tsx#openYtPlaylistActions": {
    kind: "gesture",
    reason:
      "A YT Music playlist's ⋯ opens its menu; Magic Queue and downloads start only from a chosen entry.",
  },
  "ytmusic/YtAlbumActions.tsx#openFoundYtAlbumActions": {
    kind: "gesture",
    reason: "Album long-press/menu gesture reads the album to populate its action card.",
  },
  "stats/onlineAlbumActions.ts#findOnlineAlbum": {
    kind: "gesture",
    reason:
      "A streamed album's long press searches for its page, as its tap does, to open its menu.",
  },
  "library/ytLibraryImport.ts#readYtLibraryPlaylistAgain": {
    kind: "gesture",
    reason:
      "The playlist Refresh action retries its import; the status line only displays progress.",
  },
  "library/runtime.ts#startRescan": {
    kind: "gesture",
    reason: "Scan banner Retry starts the scan and background photo downloads only when pressed.",
  },
  "library/importPlaylistLink.tsx#openPlaylistImport": {
    kind: "gesture",
    reason:
      "Import playlist opens an explicit link-entry flow; importing starts only after a URL is submitted.",
  },
};

/** Bounded source walks still belong on cancellable background turns. Keep these
 * separate from whole-source debts so paging cannot silently return to an opening.
 */
export const TASTE_SOURCE_SEEDS = [
  "library/mixStore.ts#mixSongsPage",
  ...[
    "tasteArtistsPage",
    "tastePlaysPage",
    "tasteFavoritesPage",
    "tasteFavoritesWithoutFile",
    "tasteDownloadsPage",
    "tasteRevision",
  ].map((name) => `library/tasteStore.ts#${name}`),
];
export const TASTE_SOURCES: Record<string, Exception> = {
  "playback/tasteDerivation.ts#tasteLibraryRows": {
    reason:
      "The taste derivation seeks at most 128 songs and identity-only artists per turn; sorting/mapping of the copy uses canonical runSteps. Taste-source stamps discard writes. Covered by tasteDerivation.test.ts and tasteSnapshot.test.ts.",
    capabilities: ["library/mixStore.ts#mixSongsPage", "library/tasteStore.ts#tasteArtistsPage"],
  },
  "playback/tasteDerivation.ts#readTasteHistory": {
    reason:
      "Shared background taste walks chronological plays and raw favorite/download cursors, including empty decoded pages, at most 128 rows per turn; the favorites without a file, bounded by the account's favorites limit, are one read on their own turn. Covered by tasteDerivation.test.ts and db/mixInputs.test.ts.",
    capabilities: [
      "library/tasteStore.ts#tastePlaysPage",
      "library/tasteStore.ts#tasteFavoritesPage",
      "library/tasteStore.ts#tasteFavoritesWithoutFile",
      "library/tasteStore.ts#tasteDownloadsPage",
    ],
  },
  "playback/tasteDerivation.ts#tasteSnapshot": {
    reason:
      "Constant-size before/after stamps of taste-source writes protect yielding source walks without holding a transaction across scheduler turns; after three discarded walks the last runs in one task (ti's synchronous read), so a write storm can't livelock it. Covered by tasteSnapshot.test.ts and tasteDerivation.test.ts.",
    capabilities: ["library/tasteStore.ts#tasteRevision"],
  },
};

/**
 * Shared components per pattern (docs/spec.md, Performance rules 3, 4, 9 and 11). Each list
 * names exact owners; a new one fails `performanceGuards.test.ts` until it is reviewed here.
 */
export const SONG_ROW = "songs/SongRow.tsx#SongRow";
export const SONG_ROW_VIEW = "../../../packages/core/src/songRowView.ts#songRowView";
/** The only places a song row is drawn: the song list's renderer, the Queue, the previews. */
export const SONG_ROW_SITES: Record<string, Exception> = {
  "songs/useSongRows.tsx#useSongRows": {
    reason:
      "The song list's one renderer, behind SongList, SongPreview (the capped previews) and a dragged row's lifted copy.",
  },
  "nowPlaying/QueueView.tsx#HistoryRow": {
    reason:
      "Queue History is its own Legend List (sticky bar, faded covers) drawing rows from the song list model's queue source.",
  },
  "nowPlaying/QueueView.tsx#UpNextRow": {
    reason: "Up Next rows carry the Queue's remove control and drag, around the same song row.",
  },
  "nowPlaying/QueueView.tsx#UpNextRows": {
    reason: "The lifted copy of the Up Next row being dragged, drawn over the list.",
  },
  "canvas/kindCards.tsx#KindCards": {
    reason: "The browser canvas's kind cards: a few real Library rows, never on the phone.",
  },
  "canvas/listRows.tsx#showListRows": {
    reason:
      "The browser canvas's made-up rows of several lists, two of them songs, never on the phone.",
  },
  "canvas/songRows.tsx#showSongRows": {
    reason: "The browser canvas's made-up song rows, one of each shape, never on the phone.",
  },
  "settings/SampleSongRow.tsx#SampleSongRow": {
    reason:
      "Settings' one fixed fake song (Motion's and Touch's samples), not a list: no Library song, no store.",
  },
};
/** Core's song row view is computed once per song and state, by the song list's model. */
export const SONG_ROW_VIEW_SITES: Record<string, Exception> = {
  "songs/songListModel.ts#nativeSongRowPresentation": {
    reason:
      "The native playlist receives display primitives and raw cover paths from the same model.",
  },
  "songs/songListModel.ts#songRowPresentation": {
    reason: "The model's memoized presentation of one row: Core's view of its source and state.",
  },
  "songs/songListModel.ts#createSongListModel": {
    reason: "The model's row cache key: a source's key, without a presentation.",
  },
};
/** Per-screen song rows #715 and #716 replaced. None may be declared again. */
export const RETIRED_SONG_ROWS = [
  "TrackRow",
  "SwipeTrackRow",
  "SwipeSummaryRow",
  "SwipeYtSongRow",
  "YtSongRow",
  "RankedYtSongRow",
  "DiscoverSongRow",
  "UnsearchedSongRow",
  "UnavailableSongRow",
  "PlaylistItem",
];

/** Hooks that follow a whole set or a whole state object. A row follows none of them. */
export const WHOLE_SET_HOOKS = [
  "playback/hooks.ts#useCurrentPlayingIds",
  "playback/hooks.ts#usePlayback",
  "playback/hooks.ts#useQueue",
  ...[
    "useFavoriteIds",
    "useLiveFavoriteIds",
    "useFavoriteWithoutFileVideos",
    "useLiveFavoriteWithoutFileVideos",
  ].map((name) => `library/favorites.ts#${name}`),
  ...["useSongListDownloads", "useMissingSongDownloadStatuses", "useFailedDownloads"].map(
    (name) => `ytmusic/YtDownloads.ts#${name}`,
  ),
  "ytmusic/downloadingRows.ts#useDownloadingList",
  "library/hooks.ts#useScanProgress",
];
/** Whole stores a row may not name itself (a narrow hook may read them for it). */
export const WHOLE_STORES = [
  "playback/PlayHistory.ts#unavailableStreamedVideos",
  "ytmusic/downloadJournal.ts#journal",
  "playback/Queue.ts#queueState",
  "playback/queueTracks.ts#queueTracks",
  "playback/Player.ts#playbackState",
  "playback/Player.ts#positionState",
  "library/LibraryScan.ts#scanState",
];
/** Rows: components named `…Row`, and everything in the song row's module. */
export const isRow = (owner: string): boolean =>
  /#[A-Z]\w*Row$/.test(owner) || owner.startsWith("songs/SongRow.tsx#");

/** Core's `fileUri` builds file URIs; for artwork only the one helper calls it. */
export const FILE_URI = "../../../packages/core/src/fileUri.ts#fileUri";
export const ARTWORK_URI_BUILDERS: Record<string, Exception> = {
  "@wave/client/artworkUri.ts#artworkUri": {
    reason:
      "The one artwork helper (#726): picks thumbnail, medium or original and builds the URI, with one fallback order.",
  },
};
/** Beside that helper, in its module: what names an image the provider draws, not a file. */
export const DRAWN_ARTWORK_URI_BUILDERS: Record<string, Exception> = {
  "@wave/client/artworkUri.ts#mosaicUri": {
    reason: "A playlist's four covers as the one image the artwork provider draws (#2699).",
  },
};

/** Press targets: Wave's animated Press, and React Native's and Gesture Handler's own. */
export const PRESS_SEEDS = [
  "motion/Press.tsx#Press",
  ...["Pressable", "TouchableOpacity", "TouchableHighlight", "TouchableWithoutFeedback"].flatMap(
    (name) => [`react-native#${name}`, `react-native-gesture-handler#${name}`],
  ),
];
/**
 * Who presses without the shared buttons. An icon, text or pill button uses IconButton or
 * TextButton; the rest are controls whose face or gesture is their own (rows, tiles, links,
 * the cover, the tab bar) and say so.
 */
export const OWN_PRESS: Record<string, Exception> = {
  "motion/Press.tsx#AnimatedPressable": {
    reason: "Press itself: the animated Pressable every press target, shared or not, builds on.",
  },
  "components/IconButton.tsx#IconButton": {
    reason: "The shared icon button itself, which every icon target uses.",
  },
  "components/TextButton.tsx#TextButton": {
    reason: "The shared text button itself, on Press like every variant (#1682).",
  },
  "components/DisclosureSection.tsx#DisclosureSection": {
    reason:
      "Its own face: a settings row whose title, detail and chevron open or close its contents.",
  },
  "songs/SongRow.tsx#SongRow": {
    reason: "The one song row: row press, long-press menu, selection and swipe.",
  },
  "settings/FolderTree.tsx#Branch": {
    reason: "A folder's whole row, which opens the folders inside it; its button is an IconButton.",
  },
  "settings/LibraryHealthPage.tsx#ProblemRowFrame": {
    reason:
      "Library Health's problem rows, the Library's and the Playlists': count, name and line open the list, beside the row's own button.",
  },
  "settings/RepairLabel.tsx#RepairLabel": {
    reason:
      "Its own face: the label that fills as Wave repairs a problem, and tries again what is left.",
  },
  "settings/LibraryHealthPage.tsx#ZeroCategories": {
    reason: "Its own face: the clear category count expands or collapses the zero count rows.",
  },
  "settings/LibraryHealthDuplicates.tsx#DuplicateGroupRows": {
    reason:
      "A duplicate group's head opens it alone, and each copy's row chooses the copy that stays.",
  },
  "library/ArtistAwards.tsx#ArtistAwards": {
    reason:
      "Its own face: an award's two-line row with a chevron that opens and closes its wins in place.",
  },
  "library/HistoryMonthSelector.tsx#HistoryMonthSelector": {
    reason:
      "Its own face: the visible month title opens month selection beside previous and next controls.",
  },
  "library/PlaylistLanding.tsx#LandingShield": {
    reason: "No face: it covers the card while a cover lands, so any tap closes it.",
  },
  "library/PlaylistItems.tsx#AddSongsTile": {
    reason: "Its own face: a cover-sized square plus an Add Songs row label.",
  },
  "catalog/cards/CardParts.tsx#CardRow": {
    reason: "A card's whole row is the target, with selection and its long-press menu.",
  },
  "catalog/cards/CardParts.tsx#CardTile": {
    reason: "A card's whole tile is the target, with selection and its long-press menu.",
  },
  "catalog/cards/CardParts.tsx#StillPress": {
    reason: "An Orbit tile must reject a drag too short for the pager to take over (#3383).",
  },
  "catalog/EntryRow.tsx#EntryRow": {
    reason: "A Library entry row (label, count, line), the whole row a target.",
  },
  "catalog/UnavailableRow.tsx#UnavailableRow": {
    reason:
      "The shared artist, genre, album and search row with selection and its long-press menu.",
  },
  "catalog/GenreBarRow.tsx#GenreBarRow": {
    reason:
      "Library › Genres' row (a family's or a genre's name, count and size bar), with selection and its long-press menu.",
  },
  "catalog/PlaylistEntry.tsx#PlaylistEntry": {
    reason: "A playlist row, with selection and its long-press menu.",
  },
  "library/PickerCheckRow.tsx#PickerCheckRow": {
    reason: "The shared YT Music picker checkbox row, its checkbox and label form one target.",
  },
  "library/SongDetails.tsx#Value": {
    reason: "Song Details: a line's value on its right, body text with a chevron, 48 dp tall.",
  },
  "dj/DjScreen.tsx#DjScreen": {
    reason:
      "DJ's bottom bar summary: the Adjust choices' line and the adjustments icon as one target that opens the Adjust sheet.",
  },
  "settings/LookPreviewBar.tsx#LookPreviewBar": {
    reason:
      "The preview bar's Look: its mini screen over Preview and the name as one target that returns to where the preview started.",
  },
  "home/OtherOrbits.tsx#OrbitPicker": {
    reason:
      "The searchable person's row selects an orbit and closes the list with a tap on the photo or name.",
  },
  "home/OtherOrbits.tsx#PersonStrip": {
    reason:
      "A profile photo, selection ring and name form one target that switches the visible grid.",
  },
  "home/OtherOrbits.tsx#ListeningLineRow": {
    reason:
      "The Listening now line under a person's name (#2134): its waves and text as one target that plays the song, and whose long press opens the song's menu.",
  },
  "home/DjCard.tsx#DjCard": {
    reason:
      "The Home card's open surface; Play and Edit remain separate shared text buttons above it.",
  },
  "dj/DjSelection.tsx#SelectionMark": {
    reason:
      "A mark of DJ's Your selection row: the tile's picture with a remove badge, a tap unselects it.",
  },
  "dj/DjAdjust.tsx#DjAdjustScrim": {
    reason: "The scrim behind DJ's Adjust sheet: a tap anywhere on it closes the sheet.",
  },
  "home/UpcomingShows.tsx#TicketFace": {
    reason:
      "An Upcoming Shows ticket card: the whole card opens the tickets, and holding it tilts it.",
  },
  "search/ArtistCompletion.tsx#ArtistCompletion": {
    reason:
      "The rest of an artist's name inside Search's field (#3339): a run of the field's own text, set on its line, with no button's face.",
  },
  "search/LyricResultRows.tsx#LyricResultRow": {
    reason:
      "Search's Lyrics row for a Library or saved streamed match, with its matched line: a tap plays the song, a long press opens its menu.",
  },
  "search/LyricResultRows.tsx#GeniusLyricResultRow": {
    reason:
      "Search's Lyrics row for a Genius match: a tap resolves and plays the song (busy meanwhile), a long press opens its menu.",
  },
  "settings/SettingsPage.tsx#SettingsPageRow": {
    reason: "A Settings row opening a page, with its title and summary.",
  },
  "components/SwitchPress.tsx#SwitchPress": {
    reason:
      "A switch row, in Settings and on the Smart playlists card: the whole row toggles it and reads as one switch (#1681).",
  },
  "party/PartyQr.tsx#PartyQrCover": {
    reason: "The link field (#2616): the address cut to its width, with Copy at its end.",
  },
  "party/PartyRequests.tsx#RequestRow": {
    reason:
      "The request artwork and title share a hold for Decline and both swipe actions for TalkBack. Approve has its own IconButton (#2443).",
  },
  "overlay/titleChoices.tsx#LinkRow": {
    reason:
      "A title card's last row (Playlists' Smart playlists): label, live detail and chevron, opening another card in its place.",
  },
  "stats/CellGrid.tsx#CellGrid": {
    reason: "Habits' squares, far smaller than a target: a tap opens the nearest one.",
  },
  "catalog/TitledSection.tsx#TitledSection": {
    reason: "A section's whole title line, with a chevron at its end, opens the section's page.",
  },
  "stats/MostListened.tsx#MostListened": {
    reason: "A ranked day, month or year with its time: the row opens Listening History there.",
  },
  "stats/GenreShares.tsx#GenreShares": {
    reason: "A genre family's name, share and bar as one target that opens its page.",
  },
  "stats/ListeningCurve.tsx#ListeningCurve": {
    reason: "The web chart distinguishes a tap into History from inspecting a point by dragging.",
  },
  "stats/BarChart.tsx#BarChart": {
    reason: "Stats' chart: one press over all its bars opens the bar under the finger.",
  },
  "stats/GenrePodium.tsx#GenrePodium": {
    reason: "Stats' genre podium: a bar or its name opens that genre's page.",
  },
  "stats/RecapStories.tsx#RecapStories": {
    reason: "The poster changes viewing mode on tap and each segment selects a page.",
  },
  "stats/RecapEntry.tsx#RecapCard": { reason: "Home's Recap banner opens that Recap." },
  "stats/RecapEntry.tsx#RecapTile": { reason: "A Recap's tile on Stats opens that Recap." },
  "stats/StatsPageCards.tsx#PageCard": {
    reason: "A whole card of Stats, a page's title over a fact from it, opens that page.",
  },
  "chrome/TabBar.tsx#TabFace": {
    reason: "A tab bar control: selected state and the long press that edits the tab bar.",
  },
  "nowPlaying/ArtistStack.tsx#ArtistStack": {
    reason: "Overlapping portraits and the scrolling artist credit open the same picker.",
  },
  "nowPlaying/ArtistStack.tsx#Picker": {
    reason: "Artist rows receive the expanding portraits and the surrounding scrim dismisses them.",
  },
  "nowPlaying/CoverPress.tsx#CoverPress": {
    reason:
      "Now Playing's cover with Cover gestures on: a tap plays or pauses, a double-tap favorites, a hold opens the song's menu.",
  },
  "nowPlaying/HeldQueueList.tsx#HeldQueueList": {
    reason:
      "A view over the Queue as its order changes: a tap or a long press goes to the row in sight there.",
  },
  "nowPlaying/LyricsView.tsx#SyncedLine": {
    reason:
      "A synced lyric line is the target: a tap seeks to it, a long press opens its Genius annotations.",
  },
  "nowPlaying/LyricsView.tsx#UnsyncedLyrics": {
    reason:
      "Each unsynced line is a target that selects it to share; otherwise a line with Genius highlights long-presses to its annotations.",
  },
  "nowPlaying/PlayerView.tsx#MetaLink": {
    reason: "Now Playing's artist and album links: text with the link role.",
  },
  "nowPlaying/PlayingFrom.tsx#PlayingFrom": {
    reason:
      "The two lines over the player that name what the song plays from and open its page (#2803): text with the link role.",
  },
  "catalog/AlbumBackCover.tsx#ArtistLine": {
    reason: "An album page's artist line is a link to the artist.",
  },
  "catalog/AlbumBackCover.tsx#PageCover": {
    reason: "An album's cover opens it at full width: the artwork is the control's face.",
  },
  "catalog/PlaylistHead.tsx#PlaylistHead": {
    reason: "The playlist's cover opens its image card: the artwork is the control's face.",
  },
  "collaboration/CollaborationScreen.tsx#CollaborationScreen": {
    reason:
      "Invite People and End Collaboration / Leave Playlist are full-width rows, not buttons.",
  },
  "collaboration/CollaborationScreen.tsx#MemberRow": {
    reason: "A member's row: the owner's long press opens the card with Remove.",
  },
  "library/collaborativePlaylists.tsx#CollaborativeMembers": {
    reason: "The members line under a playlist's name opens its Collaboration screen.",
  },
  "collaboration/LibraryInvites.tsx#InviteRow": {
    reason: "An invite's row: its mosaic and lines open the invite's preview.",
  },
  "catalog/CardChoiceRow.tsx#CardChoiceRow": {
    reason: "A card's Body choice row with its check cell, like a menu row (#1708).",
  },
  "nowPlaying/TrackHeader.tsx#TrackHeader": {
    reason: "The Queue's playing-song header (artwork, title, artist) returns to the player.",
  },
  "nowPlaying/RelatedView.tsx#RelatedHeader": {
    reason: "Related's title, playing song and cover, one row that returns to the player (#2683).",
  },
  "nowPlaying/ScreenPages.tsx#QueueEdgeMark": {
    reason:
      "The mark on the player's right edge that opens the Queue (#1292): its face is a thin bar, not a glyph or text.",
  },
  "playback/MiniPlayer.tsx#MiniPlayerSong": {
    reason:
      "The mini player's song (cover, title and artist) opens Now Playing, with its accessibility actions; its own part since #1533.",
  },
  "nowPlaying/SongButtons.tsx#DownloadButton": {
    reason:
      "While it waits or downloads it has no tap, only a slot's long press (#800), and its face is a progress bar.",
  },
  "components/CompactTitle.tsx#CompactTitleLine": {
    reason: "The page's title beside Back: a line of text whose tap returns the list to the top.",
  },
  "components/TitleLongPress.tsx#TitlePress": {
    reason: "A screen title whose long press runs its action; it has the header role.",
  },
  "overlay/OverlayHost.tsx#OverlayCard": {
    reason: "The backdrop around an overlay card dismisses it.",
  },
  "overlay/MenuArtwork.tsx#MenuArtwork": {
    reason: "The heading artwork itself opens its full-screen preview.",
  },
  "overlay/MenuRow.tsx#MenuRow": {
    reason:
      "A long-press menu's list row (icon, label, hairline), light so a menu opens fast; the list's one highlight shows the entry under a sliding finger (#1646).",
  },
  "share/LyricCardPreview.tsx#FittedCard": {
    reason: "The lyrics card preview itself: a tap changes its colour.",
  },
  "songs/SongList.tsx#DiscHead": {
    reason:
      "A multi-disc album's disc head: its body-size title is a heading whose long press opens the disc's menu, as its ⋯ IconButton does (#2393).",
  },
  "share/ShareDestinations.tsx#ShareDestinations": {
    reason:
      "A share destination: a filled circle with its icon or a spinner, and its label and note below.",
  },
  "components/SegmentedControl.tsx#SegmentedControl": {
    reason:
      "The one segmented control (#1682): radio or tab roles, the track's long-press highlight.",
  },
  "components/UnderlinedTabs.tsx#UnderlinedTabs": {
    reason:
      "Underlined tabs (#3091) measure each target to reveal the selection and follow the Home grid swipe.",
  },
  "log/ErrorScreen.tsx#Action": {
    reason: "The error screen draws outside the app's providers, with React Native's views only.",
  },
  "app/(tabs)/index.tsx#HomeContent": {
    reason: "Developer-only (__DEV__) link to the glass spike under Home.",
  },
  "app/dev/glass.tsx#GlassSpikeScreen": { reason: "Developer-only glass spike screen's controls." },
};

/**
 * #1350: background work takes its turns from the one scheduler (`lib/backgroundWork.ts`, with
 * `lib/stepped.ts`'s slices and `lib/recommendationWork.ts`'s frame-paced turns over it), which
 * keeps slices within 8 ms and holds them while a tap's transition runs. These modules defer work
 * on their own, by file, and say why that isn't background work or why it can't move yet.
 */
export const OWN_DEFERRALS: Record<string, { readonly reason: string }> = {
  "library/listJump.ts": {
    reason: "A jump's native scroll waits, within the same turn, for the rows React draws there.",
  },
  "perf/phoneLegendList.ts": {
    reason: "Desktop tests only: the frames of the phone it stands for, never in the app.",
  },
  "motion/flight.ts": {
    reason:
      "A tapped flight takes off once every end its page's one commit lays out has landed, and flies home after the commit that shows its source again (#3308): both within the tap's own turn, with no work of their own. The scheduler would hold them for the very transition they draw.",
  },
  "motion/PageArrival.tsx": {
    reason:
      "Gives up a page's flight whose copies aren't drawn in time (#3358), once the news already owed to this thread is heard. The scheduler would leave the page unseen until the phone is quiet.",
  },
  "nowPlaying/playerMorph.tsx": {
    reason: "gathers one layout pass's events into a single measure before the next frame draws",
  },
  "chrome/tabScreens.tsx": {
    reason:
      "A tab can freeze again only after the native screen commits its inactive state (#2232). The microtask updates that UI flag after the commit so a hidden tab need not stay live behind queued background jobs.",
  },
  "lib/leavingScreen.ts": {
    reason:
      "The leaving screen's release (#1605) waits one microtask so a navigation step superseded in the same turn hands its screen over instead of releasing it; its 2 s cap is a plain timer. Neither is background work.",
  },
  "library/artistLookup.ts": {
    reason:
      "A tapped artist link's or menu's own lookup: the owner waits for it, so it yields between pages without queuing behind background work.",
  },
  "ytmusic/listDownloadProgressStore.ts": {
    reason:
      "Coalesces a list's download progress into one update per microtask for its rows: UI state, no work of its own.",
  },
  "@wave/client/db/offThreadReads.ts": {
    reason:
      "A Library read's replay yields a new task between its 8 ms steps of mapping rows (#1435): a screen waits for the read, so it gives frames and touches their turn without queuing behind background work.",
  },
  "@wave/client/db/matchingSong.ts": {
    reason:
      "The one-time recording-title backfill the Library store starts; its turn moves to the scheduler with the store's asynchronous reads (#1348), which own that file's caller.",
  },
};

/**
 * The background jobs the ticket names (#1350), each of which must take its turns from the
 * scheduler: these modules import it, or are handed its turns by a caller that does.
 */
export const BACKGROUND_JOBS: Record<string, { readonly turns: string }> = {
  "playback/MagicQueue.ts": { turns: "lib/backgroundWork" },
  "playback/magicQueueRadio.ts": { turns: "lib/backgroundWork" },
  "library/LibraryScan.ts": { turns: "lib/backgroundWork" },
  "library/runtime.ts": { turns: "lib/backgroundWork" },
  "sync/waveSyncLive.ts": { turns: "lib/backgroundWork" },
  "home/followReleases.ts": { turns: "lib/backgroundWork" },
  "home/playNewReleases.ts": { turns: "lib/backgroundWork" },
  "home/magicQueueSection.ts": { turns: "lib/backgroundWork" },
  "home/discoverMixes.ts": { turns: "lib/recommendationWork" },
  "home/recommendationSnapshot.ts": { turns: "lib/recommendationWork" },
  "playback/TasteProfile.ts": { turns: "lib/recommendationWork" },
  "updates/appUpdates.ts": { turns: "lib/backgroundWork" },
  "search/searchIndex.ts": { turns: "lib/backgroundWork" },
  "library/readyScreens.ts": { turns: "lib/backgroundWork" },
  "library/ytLibraryImport.ts": { turns: "lib/backgroundWork" },
  "library/playlistImports.ts": { turns: "lib/backgroundWork" },
  "library/lyricsSearchIndex.ts": { turns: "lib/backgroundWork" },
};

/**
 * What bounds each collection a module keeps for the session (Performance
 * rules, 12; #1358), checked by `memoryGuards.test.ts`. A cache of pages or
 * answers is bounded by count (`knownPages` or an LRU); the rest are bounded by
 * what they mirror (the Library, the bar, the jobs going on). The heavy caches
 * that open screens from memory (#1352's kept queries, #1353's Home snapshot,
 * Search's index) are bounded in their own modules and documented in
 * docs/performance/1358-frozen-tabs-memory.md.
 * In playlists.ts, recentSongs keys databases weakly. Each database keeps
 * the last two playlists (OPENED_KEPT), evicting the least recently opened.
 */
export const MODULE_COLLECTIONS: Record<string, { readonly bound: string }> = {
  "catalog/drawnLately.ts#drawn": {
    bound: "the 150 picture addresses drawn last, the oldest dropped for the next",
  },
  "selection/checkClock.ts#landings": {
    bound: "one call per mounted row or tile moving into or out of selection, emptied as they land",
  },
  "nowPlaying/playerCarry.tsx#carries": {
    bound: "one entry each for Now Playing's cover, title and artist, while the player draws them",
  },
  "motion/flight.ts#covers": {
    bound: "one entry per page flying home, dropped once its copy covers it or the flight ends",
  },
  "motion/flightTiming.ts#openings": {
    bound: "one entry per page a flight is opening, dropped as it arrives, gives up or ends",
  },
  "motion/flightTiming.ts#homes": {
    bound: "one entry per page flying home, dropped as it arrives or the flight ends",
  },
  "motion/pageFlight.ts#stacks": {
    bound: "one entry per stack opened over the tabs, the last STACKS_KEPT of them",
  },
  "party/acceptedRequest.ts#places": {
    bound: "one entry per waiting party request drawn, dropped as the party's waiting list changes",
  },
  "nowPlaying/playerMorph.tsx#playerViews": {
    bound: "one entry per part Now Playing shares with the mini player, eight at most",
  },
  "lib/backgroundWorkTurns.ts#waiting": {
    bound:
      "tasks scheduled before the shared scheduler is installed, drained on installation or removed by their cancel function",
  },
  "library/playlistHealth.ts#seen": {
    bound: "one mark per live playlist, dropped at the next count once it's deleted",
  },
  "library/playlistHealth.ts#editedTracks": {
    bound: "the Library songs edited since the last count, emptied at the next, 2 s after a change",
  },
  "library/playlistHealth.ts#writing": {
    bound: "the video ids whose gone mark is being written now, each removed once its write ends",
  },
  "library/playlistHealth.ts#seenFailures": {
    bound:
      "the download journal's failed jobs that said a video is gone, read afresh on each change",
  },
  "library/findLyricsAndGenre.ts#instrumentals": {
    bound: "the instrumentals one Library Health run found, emptied as the run ends",
  },
  "library/lyricsAndGenre.ts#albumSearches": {
    bound: "the answers of the 24 album searches used last (ALBUM_SEARCHES_KEPT)",
  },
  "library/libraryHealth.ts#patchIds": {
    bound:
      "the Track ids a Fix Songs run wrote in the last second (PATCH_EVERY_MS), emptied each time they're read again",
  },
  "playback/snapshotSongs.ts#found": {
    bound:
      "the videos at most 32 tapped songs known only from their plays were found as this session (FOUND_KEPT), the oldest dropped first",
  },
  "home/NativeHomeViewport.tsx#published": {
    bound:
      "the last menu plan of at most 1,024 Home cards (PUBLISHED_PLANS), the least recently published dropped first",
  },
  "stats/recapFields.ts#drawn": {
    bound: "at most 6 turned Recap fields (three fields under two themes), oldest dropped first",
  },
  "stats/recapFields.ts#drawing": {
    bound: "at most the three Recap fields being drawn, each removed once it settles",
  },
  "dj/soundDemand.ts#paths": {
    bound: "at most 160 Fix Songs paths, cleared on each pass and when online lookups stop",
  },
  "dj/soundDemand.ts#songs": {
    bound: "at most 160 stream descriptions, cleared on each pass and on opt-out",
  },
  "dj/soundDemand.ts#videos": {
    bound: "at most 160 playback and radio video ids, cleared on each pass and on opt-out",
  },
  "components/WaveMark.tsx#kept": {
    bound:
      "flow frames for at most 4 sizes (KEPT_SIZES), the oldest dropped first: Home's title waves and the Listening now lines'",
  },
  "canvas/expoShim.ts#modules": {
    bound:
      "one stand-in per native module declared in the app; lives only until the canvas page closes",
  },
  "canvas/kvStore.ts#items": {
    bound: "the app's declared setting keys in memory; discarded when the canvas page closes",
  },
  "components/textVariants.ts#cache": {
    bound:
      "one entry per variant, weight, tone and tabular choice the code names: at most a few hundred, fixed by the source",
  },
  "home/homePull.ts#offers": {
    bound:
      "one entry per Home row that can refresh (Magic Queue, Artist mixes, Genre mixes), removed when the row leaves Home",
  },
  "home/homePull.ts#live": {
    bound: "one count per Home row that can refresh, deleted when its last drawn copy leaves Home",
  },
  "home/otherOrbitsStore.ts#lookedUp": {
    bound:
      "the kept Other orbits songs with neither a Library cover nor a video: at most 9 per person served, each added once a launch",
  },
  "home/ytAlbumSongCounts.ts#asked": {
    bound:
      "the YT Music albums Home shows whose count is being read now, each removed when its read ends",
  },
  "nowPlaying/QueueView.tsx#NO_LIBRARY_ROWS": {
    bound: "an empty map shared as the no-rows value, never written",
  },
  "playback/mixedItems.ts#ownKinds": { bound: "the four item kinds, fixed" },
  "home/mixPreDownload.ts#shown": { bound: "one entry per Home mix section, a fixed few" },
  "catalog/composedMosaics.ts#composing": {
    bound: "one per playlist mosaic being drawn, removed once drawn or failed",
  },
  "catalog/songArtwork.ts#pending": {
    bound: "one per distinct visible cover and size being resolved, removed on settlement",
  },
  "home/mixArtistGenreLookup.ts#pending": {
    bound: "the genre builds' artists still to look up on Deezer, each removed once looked up",
  },
  "overlay/overlay.ts#enteredCards": {
    bound: "the cards open now whose entrance ended, each removed when its card closes",
  },
  "lib/networkMeter.ts#timingRuns": { bound: "runs being metered now, removed when each ends" },
  "nowPlaying/closedFollow.ts#behind": {
    bound: "one listener per mounted closed-player hook, removed on unmount",
  },
  "motion/menuRequest.ts#armed": {
    bound: "one id per anchored editor declared in code, removed when its screen opens it",
  },
  "motion/menuRequest.ts#pending": {
    bound: "one id per anchored editor declared in code, removed when its screen listens",
  },
  "lib/persistedSetting.ts#syncedSettings": {
    bound: "one per synced setting declared in code, a fixed few dozen",
  },
  "lib/persistedSetting.ts#pendingWrites": {
    bound: "writes waiting for their delay, one per setting at most",
  },
  "pageGradient/PageGradient.tsx#libraryPalettes": {
    bound: "the playing song's colours and the 7 before it (KEPT_PALETTES), the oldest dropped",
  },
  "pageGradient/PageGradient.tsx#loading": {
    bound: "playing songs whose colours are being read, removed as each read settles",
  },
  "pageGradient/coverPalette.ts#coverPalettes": {
    bound: "the colours of the last 32 covers opened (KEPT_COVERS), the oldest dropped",
  },
  "pageGradient/coverPalette.ts#coversLoading": {
    bound: "covers whose colours are being read, removed as each read settles",
  },
  "lib/radioDeadline.ts#checks": { bound: "radio deadlines running now, removed as each settles" },
  "stats/hooks.ts#statsQueries": {
    bound:
      "query descriptors, not rows: each ranking for the 4 periods at Stats' top 10 and See all, plus genres per period",
  },
  "lib/timing.ts#background": { bound: "one per named background kind registered in code" },
  "lib/timing.ts#nativeTransitions": {
    bound: "native stack transitions in flight, removed at their end",
  },
  "library/backgroundFill.ts#opened": {
    bound: "one timestamp per playlist opened this run, at most the Library's playlists",
  },
  "library/collaborativePlaylists.tsx#EMPTY": { bound: "an empty map that is never written" },
  "library/PlaylistViewportExperiment.tsx#NO_FACTS": {
    bound: "an empty map that is never written",
  },
  "library/PlaylistViewportExperiment.tsx#anchors": {
    bound: "at most 64 playlists' resting rows, the oldest dropped first",
  },
  "ytmusic/listDownloadProgress.ts#NO_LINES": { bound: "an empty map that is never written" },
  "library/collaborativePlaylists.tsx#shownMembers": {
    bound: "one per collaborative playlist here; pruned on each read",
  },
  "library/favorites.ts#writing": { bound: "stars with writes in flight, removed when written" },
  "library/favorites.ts#knownStars": {
    bound: "a boolean per song starred or unstarred this run, at most the Library's songs",
  },
  "library/favorites.ts#knownWithoutFile": {
    bound: "a boolean per song starred without a file this run, at most the songs touched",
  },
  "library/follows.ts#artists": {
    bound: "a store of one follow row per artist page opened this run, tiny each",
  },
  "library/followsSaved.ts#knownShows": {
    bound: "one timestamp per artist followed for shows at the last calendar check or sync pull",
  },
  "library/genreOpening.ts#made": { bound: "MADE_KEPT (64) query declarations, oldest let go" },
  "library/pagedSongs.ts#orderQueries": {
    bound: "one query declaration per song sort, a fixed dozen",
  },
  "library/playlistImports.ts#finishing": { bound: "imports running now, removed when done" },
  "library/playlists.ts#undoable": {
    bound: "the playlists of the deletes whose toast shows, gone with it",
  },
  "library/playlists.ts#undoableImages": {
    bound: "the image removals whose toast shows, gone with it",
  },
  "library/playlists.ts#addedSinceReplace": {
    bound: "the playlists one import replaced and the entries it added, until its toast goes",
  },
  "library/releaseDates.ts#sortedIds": { bound: "the playlists sorted by Release date" },
  "library/releaseDates.ts#sortChosen": {
    bound: "playlists put on Release date since, removed once looked up",
  },
  "library/releaseDates.ts#playlistInputs": {
    bound: "the playlists on Release date; cleared or trimmed on each playlist change",
  },
  "library/releaseDates.ts#playlistTracks": {
    bound:
      "patchLimit (256) changed tracks; past it none is kept and every sorted playlist is read",
  },
  "library/sharedQueries.ts#definitions": {
    bound: "the queries the registry holds: kept screens, RECENT_SCREENS_KEPT (8) pushed ones",
  },
  "library/sharedQueries.ts#recentQueries": {
    bound: "RECENT_SCREENS_KEPT (8) pushed screens' queries, the oldest let go",
  },
  "library/songSort.ts#settings": { bound: "one setting per song list kind, a fixed few" },
  "library/ytExportRun.ts#queued": { bound: "exports pending or running, removed as they send" },
  "library/ytLibraryImport.ts#queuedAt": {
    bound: "playlists queued this import run, removed as each is read",
  },
  "log/slowLibraryReads.ts#namedHere": {
    bound: "one name per read kind written in code that stays on the JS thread",
  },
  "perf/perf.ts#metaSources": { bound: "one per perf metadata source registered in code" },
  "playback/orbitLibrary.ts#known": {
    bound: "knownPages(4) summaries' Library songs, each at most a summary's songs",
  },
  "playback/playingSearches.ts#asking": {
    bound: "searches going on for the queue's songs, removed as each settles",
  },
  "playback/playingSearches.ts#failedAt": {
    bound: "one timestamp per queued song whose search failed, at most the queue",
  },
  "playback/queueTracks.ts#requested": {
    bound: "the queue's track ids looked up once, cleared with a new queue",
  },
  "playback/trackLyrics.ts#cache": { bound: "CACHE_SIZE (16) tracks' lyrics, the oldest let go" },
  "search/knownYtSearches.ts#SEARCHES": { bound: "knownPages(24) online Search answers" },
  "settings/followCountry.ts#countries": {
    bound: "one country list per app language, two languages",
  },
  "library/followArtistSearch.ts#portraits": {
    bound: "knownPages(64) Deezer portrait URLs and misses for mounted follow rows",
  },
  "library/portraitCache.ts#entries": {
    bound: "At most 128 artist portrait addresses for seven days.",
  },
  "stats/PlayedEntityViews.tsx#artistImages": {
    bound: "knownPages(64) artist photo lookups (#1358: was unbounded)",
  },
  "sync/bringYourMusic.tsx#importing": { bound: "the two Library services, Spotify and YT Music" },
  "ytmusic/albumPages.ts#pages": {
    bound: "knownPages(YT_ALBUM_PAGES_KEPT = 24) YT Music album pages (#1358: was unbounded)",
  },
  "ytmusic/knownYtArtists.ts#ANSWERS": { bound: "knownPages(16) YT Music artist answers" },
  "ytmusic/knownYtPages.ts#LISTS": { bound: "knownPages(12) YT Music album and playlist pages" },
  "ytmusic/searchAllowance.ts#turns": { bound: "searches waiting their turn, removed as granted" },
  "ytmusic/YtDownloads.ts#awaitingFillIn": {
    bound: "imported files waiting for their fill-in, removed when answered",
  },
  "ytmusic/YtDownloads.ts#answering": { bound: "download decisions being answered now" },
  "ytmusic/YtDownloads.ts#recordedNoBetterCopyJobs": {
    bound: "replacement jobs with no better copy this launch, at most the downloads journal",
  },
  "ytmusic/YtDownloads.ts#removedReplacementFiles": {
    bound: "failed replacements' files this launch, at most the downloads journal",
  },
};
