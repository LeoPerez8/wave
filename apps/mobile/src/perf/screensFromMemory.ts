/**
 * #1352's reviewed list: every local screen's first frame draws from memory
 * (Fluidity, "Real content in that frame"). Each screen names the hooks its
 * first frame draws, and each hook says how its data is in memory before the
 * screen opens; `screensFromMemoryGuard.test.ts` checks both against the
 * source, and that no screen reads the Library from its own render.
 */

/** How a hook's data is in memory before its screen opens. */
export type InMemory =
  /**
   * A shared query `readyScreens.ts` keeps from startup, Home's among them
   * (`homeReady.ts`): [name] is its query.
   */
  | { readonly kind: "kept"; readonly name: string }
  /** Drawn from the Library's rows Search's index keeps (`libraryMemory.ts`): [name] is the lookup. */
  | { readonly kind: "rows"; readonly name: string }
  /** Kept for the session as last read, and read at startup: [name] is the kept value. */
  | { readonly kind: "session"; readonly name: string }
  /**
   * Kept among the pushed screens opened last (`keepRecentlyOpened`); [name] is
   * its query, which `readyScreens.ts` may also keep ahead. [reason] says why
   * the rest can't be kept from startup.
   */
  | { readonly kind: "recent"; readonly name: string; readonly reason: string }
  /** An external store held in memory for the session. */
  | { readonly kind: "store" }
  /**
   * Kept in memory like "kept" ([name] is its query, kept by `readyScreens.ts`
   * or `homeReady.ts`), and drawn at a cold start from Home's snapshot
   * (`homeSnapshot.ts`, `useSnapshotted`) until its first read answers (#1353).
   */
  | { readonly kind: "snapshot"; readonly name: string };

/** Each hook a covered screen draws, as `file#symbol`, and how it's in memory. */
export const MEMORY_SOURCES: Record<string, InMemory> = {
  "library/hooks.ts#useAlbums": { kind: "kept", name: "listAlbums" },
  "library/hooks.ts#useArtists": { kind: "kept", name: "listArtists" },
  "library/hooks.ts#useGenres": { kind: "kept", name: "listGenres" },
  "library/hooks.ts#usePlaylists": { kind: "kept", name: "listPlaylists" },
  "library/hooks.ts#useFavoriteEntries": { kind: "kept", name: "favoriteEntriesQuery" },
  "library/playlistSort.ts#useShownPlaylists": { kind: "kept", name: "playlistsLastPlayedQuery" },
  "stats/statsSongsRead.ts#useStatsSongs": {
    kind: "recent",
    name: "songListsQuery",
    reason:
      "Read once its card comes near the screen on Stats, or the page opens (#2959): its 12 months of plays are read once then, off the JavaScript thread, and drawn together.",
  },
  "stats/statsHabitsRead.ts#useStatsHabits": {
    kind: "recent",
    name: "query",
    reason:
      "A page of Stats reads nothing before it opens (#2903): this year's plays are read once then, or once the map of hours comes near the screen on Stats, off the JavaScript thread, and drawn together.",
  },
  "library/dislikes.ts#useDislikeCount": { kind: "store" },
  "library/recognizedSongs.ts#useRecognizedSongs": { kind: "store" },
  "library/libraryHealth.ts#useHealthCount": { kind: "store" },
  "library/libraryHealth.ts#useHealthView": { kind: "store" },
  "collaboration/invites.ts#useReceivedInvite": { kind: "store" },
  "library/hooks.ts#useLibraryCounts": { kind: "kept", name: "countLibrary" },
  // Library's counts and the listening sums, both kept; the follow count is a store read once.
  "library/nothingToShow.ts#useNothingToShow": { kind: "kept", name: "readListeningSums" },
  "library/hooks.ts#useScanRoots": { kind: "kept", name: "listRoots" },
  "library/hooks.ts#useLoadedScanRoots": { kind: "kept", name: "listRoots" },
  "library/hooks.ts#useLoadedExcludedFolders": { kind: "kept", name: "listExcludedFolders" },
  "library/hooks.ts#useHome": { kind: "kept", name: "readHomeAdded" },
  "library/pagedSongs.ts#useSongOrder": { kind: "kept", name: "songOrderQuery" },
  "library/pagedSongs.ts#usePagedSongs": { kind: "rows", name: "songSummariesInMemory" },
  "library/hooks.ts#useAlbum": { kind: "rows", name: "useMemoryAlbum" },
  "library/hooks.ts#useArtist": { kind: "rows", name: "useMemoryArtist" },
  "library/hooks.ts#usePlaylist": {
    kind: "recent",
    name: "playlistQuery",
    reason:
      "PLAYLISTS_AHEAD playlists are kept from startup; keeping every playlist's entries would break Performance rule 12's bound.",
  },
  "library/playlistTimeline.ts#usePlaylistTimeline": {
    kind: "recent",
    name: "playlist-timeline:",
    reason:
      "Ordered history is specific to a playlist and can span many versions. Keep only recently viewed queries.",
  },
  "library/playlistTimeline.ts#useHiddenPlaylistTimelineActions": {
    kind: "recent",
    name: "playlist-timeline-hidden:",
    reason:
      "Ordered history is specific to a playlist and can span many versions. Keep only recently viewed queries.",
  },
  "library/playlistTimeline.ts#useCurrentPlaylistTimelineSongs": {
    kind: "recent",
    name: "playlist-timeline-current:",
    reason:
      "Ordered history is specific to a playlist and can span many versions. Keep only recently viewed queries.",
  },
  "library/playlistTimeline.ts#usePlaylistTimelineVersions": {
    kind: "recent",
    name: "playlist-timeline-versions:",
    reason:
      "Ordered history is specific to a playlist and can span many versions. Keep only recently viewed queries.",
  },
  "library/playlistTimeline.ts#usePlaylistTimelineVersionEntries": {
    kind: "recent",
    name: "playlist-timeline-version-entries:",
    reason:
      "Ordered history is specific to a playlist and can span many versions. Keep only recently viewed queries.",
  },
  "library/hooks.ts#usePlaylistGraveyard": {
    kind: "recent",
    name: "playlist-graveyard",
    reason:
      "A playlist's removed entries, one per playlist and seldom opened: kept once opened, not for every playlist at startup.",
  },
  "madeForYou/takenOutReads.ts#useTakenOutSongs": {
    kind: "recent",
    name: "smart-taken-out",
    reason:
      "A smart playlist's songs taken out, seldom opened and read by the keys its setting holds: kept once opened, not at startup.",
  },
  "library/GenreSongList.tsx#useGenreOpening": {
    kind: "recent",
    name: "genreOpeningQuery",
    reason:
      "GENRES_AHEAD genre openings are kept from startup; a Library has hundreds of genres, past Performance rule 12's bound.",
  },
  "collaboration/collaborativePlaylists.tsx#useCollaborations": {
    kind: "kept",
    name: "listCollaborations",
  },
  "library/collaborativePlaylists.tsx#usePrivateCopyNotice": { kind: "kept", name: "noticesQuery" },
  "library/dislikedSongList.ts#useDislikedSongList": { kind: "session", name: "keptList" },
  "library/useListeningHistory.ts#useListeningHistory": { kind: "session", name: "keptHead" },
  // Stats' opening period and its See all, kept like the Library's pages (#1352).
  "stats/hooks.ts#useStatsListening": { kind: "kept", name: "statsOpeningQueries" },
  "stats/songStatsQuery.ts#useSongStats": {
    kind: "recent",
    name: "songStatsQuery",
    reason:
      "One song's plays, any of the Library's: the header draws from memory, the figures are read as the page opens and kept once opened.",
  },
  "stats/hooks.ts#useTopSongs": { kind: "kept", name: "statsOpeningQueries" },
  "stats/hooks.ts#useTopAlbums": { kind: "kept", name: "statsOpeningQueries" },
  "stats/hooks.ts#useTopArtists": { kind: "kept", name: "statsOpeningQueries" },
  "stats/hooks.ts#useStatsGenres": { kind: "kept", name: "statsOpeningQueries" },
  "stats/firstPlayRead.ts#useFirstListedPlay": {
    kind: "recent",
    name: "firstPlayQuery",
    reason:
      "One indexed row for the average on Time listened, which Stats' opening doesn't need: read as the page opens, and kept once opened.",
  },
  "stats/genreMonthsRead.ts#useGenreMonths": {
    kind: "recent",
    name: "genreMonthsQuery",
    reason:
      "Genres in 12 months, last on Stats' Genres page: read as the page opens, and kept once opened.",
  },
  "stats/discovery.ts#useDiscovery": {
    kind: "recent",
    name: "discoveryQuery",
    reason:
      "A page of Stats seldom opened, which #2903 says is read only once opened, or once its chart comes near the screen on Stats: kept after that, not at startup.",
  },
  "stats/taste.ts#useStatsTaste": {
    kind: "recent",
    name: "tasteQuery",
    reason:
      "Read once its card comes near the screen on Stats, or the page opens (#2959): every song heard is dated once then and kept after.",
  },
  "stats/taste.ts#useStatsDecade": {
    kind: "recent",
    name: "decadeQuery",
    reason:
      "One decade of the page before it, read as it opens and kept once opened; its title draws at once.",
  },
  "stats/taste.ts#useNeverPlayed": {
    kind: "recent",
    name: "neverPlayedQuery",
    reason:
      "A list Taste and Library opens, most of a large Library at times: read as it opens and kept once opened.",
  },
  "dj/DjScreen.tsx#useDjGrid": { kind: "session", name: "preparedDjOpening" },
  "updates/versionHistory.ts#useVersionHistory": { kind: "store" },
  // Home (#1353): its local sections are kept from startup and drawn from the snapshot at a cold start.
  "home/homeContent.ts#useHomeScreenContent": { kind: "snapshot", name: "readHomeAdded" },
  "home/mostPlayedOfAllTime.ts#useMostPlayedOfAllTime": {
    kind: "snapshot",
    name: "readMostPlayed",
  },
  "home/inYourOrbit.ts#useInYourOrbit": { kind: "snapshot", name: "mostListenedRecentlyQuery" },
  "home/fromYourLibrary.ts#useFromYourLibrary": {
    kind: "snapshot",
    name: "fromYourLibraryQuery",
  },
  "madeForYou/madeForYou.ts#useReleasesForYouPlaylist": { kind: "kept", name: "madeForYouQuery" },
  // Home's Made for you read, kept from startup with Home's own (`homeReady.ts`).
  "madeForYou/madeForYou.ts#useMadeForYou": { kind: "kept", name: "madeForYouQuery" },
  // The owner's smart playlist rules: synced settings, read from storage in the first frame.
  "madeForYou/smartRules.ts#useSmartRules": { kind: "store" },
  // Its pages for a cold start are stored by the start before (`openingPages`).
  "home/magicQueueSection.ts#useMagicQueueSection": { kind: "session", name: "keptPages" },
  // Kept on the phone as last built or read, and read from storage in the first frame.
  "home/discoverMixes.ts#useDiscoverMixes": { kind: "store" },
  "home/useHomeFollow.ts#useHomeFollow": { kind: "store" },
};

/** A covered screen: the files its first frame's hooks are called in, and those hooks. */
export interface ScreenFromMemory {
  /** Files besides the route that call [draws] (its screen component, its lists). */
  readonly via?: readonly string[];
  readonly draws: readonly string[];
}

const SECTION_LISTS: ScreenFromMemory = {
  via: [
    "library/SectionTab.tsx",
    "library/SectionList.tsx",
    "library/BrowseLists.tsx",
    "library/GenresList.tsx",
    "library/FavoritesList.tsx",
    "library/PlaylistsList.tsx",
    "library/SongsList.tsx",
    "library/playlistSort.ts",
  ],
  draws: [
    "library/hooks.ts#useAlbums",
    "library/hooks.ts#useArtists",
    "library/hooks.ts#useGenres",
    "library/hooks.ts#usePlaylists",
    "library/playlistSort.ts#useShownPlaylists",
    "library/hooks.ts#useFavoriteEntries",
    "library/pagedSongs.ts#useSongOrder",
    "library/pagedSongs.ts#usePagedSongs",
  ],
};

/** Settings pages that draw only settings and stores kept in memory. */
const SETTINGS_ONLY: ScreenFromMemory = { draws: [] };

export const SCREENS_FROM_MEMORY: Record<string, ScreenFromMemory> = {
  "app/(tabs)/index.tsx": {
    via: ["home/HomeSection.tsx", "home/HomeStats.tsx", "home/useReleaseMixes.tsx"],
    draws: [
      "home/homeContent.ts#useHomeScreenContent",
      "home/mostPlayedOfAllTime.ts#useMostPlayedOfAllTime",
      "home/inYourOrbit.ts#useInYourOrbit",
      "home/fromYourLibrary.ts#useFromYourLibrary",
      "madeForYou/madeForYou.ts#useReleasesForYouPlaylist",
      "stats/hooks.ts#useStatsListening",
      "library/nothingToShow.ts#useNothingToShow",
      "home/magicQueueSection.ts#useMagicQueueSection",
      "home/discoverMixes.ts#useDiscoverMixes",
      "home/useHomeFollow.ts#useHomeFollow",
    ],
  },
  "app/(tabs)/library.tsx": {
    via: ["library/LibraryShell.tsx"],
    draws: [
      "library/hooks.ts#useLibraryCounts",
      "library/nothingToShow.ts#useNothingToShow",
      "library/hooks.ts#useScanRoots",
      "library/hooks.ts#useHome",
    ],
  },
  "app/library/[section].tsx": SECTION_LISTS,
  "app/(tabs)/albums/index.tsx": SECTION_LISTS,
  "app/(tabs)/artists/index.tsx": SECTION_LISTS,
  "app/(tabs)/favorites/index.tsx": SECTION_LISTS,
  "app/(tabs)/genres/index.tsx": SECTION_LISTS,
  "app/(tabs)/playlists/index.tsx": SECTION_LISTS,
  "app/(tabs)/songs/index.tsx": SECTION_LISTS,
  "app/library/album/[id].tsx": {
    draws: ["library/hooks.ts#useAlbum"],
    via: ["library/libraryAlbumPage.ts"],
  },
  "app/library/artist/[id].tsx": {
    draws: ["library/hooks.ts#useArtist"],
    via: ["library/libraryArtistPage.ts"],
  },
  "app/library/artist/[id]/songs.tsx": {
    via: ["app/library/artist/[id].tsx", "library/libraryArtistPage.ts"],
    draws: ["library/hooks.ts#useArtist"],
  },
  "app/library/smart/[id].tsx": { draws: ["madeForYou/madeForYou.ts#useMadeForYou"] },
  // Its live "Now: 38 songs" line fills once every song's light row is read (kept at startup
  // while a playlist follows the owner's rules); the rows and the rest draw from the setting.
  "app/smart-rules/[id].tsx": {
    via: ["madeForYou/SmartRulesEditor.tsx"],
    draws: ["madeForYou/smartRules.ts#useSmartRules"],
  },
  "app/library/genre/[id].tsx": {
    via: ["library/GenreSongList.tsx"],
    draws: ["library/GenreSongList.tsx#useGenreOpening", "library/pagedSongs.ts#usePagedSongs"],
  },
  "app/library/playlist/[id].tsx": {
    via: ["library/libraryPlaylistPage.tsx", "library/collaborativePlaylists.tsx"],
    draws: [
      "library/hooks.ts#usePlaylist",
      "collaboration/collaborativePlaylists.tsx#useCollaborations",
      "library/collaborativePlaylists.tsx#usePrivateCopyNotice",
    ],
  },
  "app/library/playlist/[id]/add.tsx": {
    draws: ["library/hooks.ts#usePlaylist"],
  },
  "app/library/playlist/[id]/collaboration.tsx": {
    via: ["library/collaborativePlaylists.tsx"],
    draws: [
      "library/hooks.ts#usePlaylist",
      "collaboration/collaborativePlaylists.tsx#useCollaborations",
    ],
  },
  "app/library/playlist/[id]/invite.tsx": {
    via: ["library/collaborativePlaylists.tsx"],
    draws: ["collaboration/collaborativePlaylists.tsx#useCollaborations"],
  },
  "app/playlist-invite/[id].tsx": { draws: ["collaboration/invites.ts#useReceivedInvite"] },
  "app/(tabs)/albums/playlist/[id]/add.tsx": {
    via: ["app/library/playlist/[id]/add.tsx"],
    draws: ["library/hooks.ts#usePlaylist"],
  },
  "app/(tabs)/artists/playlist/[id]/add.tsx": {
    via: ["app/library/playlist/[id]/add.tsx"],
    draws: ["library/hooks.ts#usePlaylist"],
  },
  "app/(tabs)/favorites/playlist/[id]/add.tsx": {
    via: ["app/library/playlist/[id]/add.tsx"],
    draws: ["library/hooks.ts#usePlaylist"],
  },
  "app/(tabs)/genres/playlist/[id]/add.tsx": {
    via: ["app/library/playlist/[id]/add.tsx"],
    draws: ["library/hooks.ts#usePlaylist"],
  },
  "app/(tabs)/playlists/playlist/[id]/add.tsx": {
    via: ["app/library/playlist/[id]/add.tsx"],
    draws: ["library/hooks.ts#usePlaylist"],
  },
  "app/(tabs)/songs/playlist/[id]/add.tsx": {
    via: ["app/library/playlist/[id]/add.tsx"],
    draws: ["library/hooks.ts#usePlaylist"],
  },
  "app/library/playlist-timeline/[id].tsx": {
    draws: [
      "library/hooks.ts#usePlaylist",
      "library/hooks.ts#usePlaylistGraveyard",
      "library/playlistTimeline.ts#usePlaylistTimeline",
      "library/playlistTimeline.ts#useHiddenPlaylistTimelineActions",
    ],
  },
  "app/library/playlist-timeline/[id]/version.tsx": {
    draws: [
      "library/hooks.ts#usePlaylist",
      "library/playlistTimeline.ts#useCurrentPlaylistTimelineSongs",
      "library/playlistTimeline.ts#usePlaylistTimelineVersions",
      "library/playlistTimeline.ts#usePlaylistTimelineVersionEntries",
    ],
  },
  "app/library/playlist-graveyard/[id].tsx": { draws: ["library/hooks.ts#usePlaylistGraveyard"] },
  "app/library/smart-taken-out/[id].tsx": {
    draws: ["madeForYou/takenOutReads.ts#useTakenOutSongs"],
  },
  // The map of hours and Discovery's chart, last on the page, are read as they come near the screen.
  "app/library/stats/index.tsx": {
    via: ["stats/MostPlayed.tsx"],
    draws: [
      "stats/hooks.ts#useStatsListening",
      "stats/hooks.ts#useTopSongs",
      "stats/hooks.ts#useTopAlbums",
      "stats/hooks.ts#useTopArtists",
      "stats/hooks.ts#useStatsGenres",
    ],
  },
  "app/library/stats/time-listened.tsx": {
    draws: ["stats/hooks.ts#useStatsListening", "stats/firstPlayRead.ts#useFirstListedPlay"],
  },
  "app/library/stats/genres.tsx": {
    draws: ["stats/hooks.ts#useStatsGenres", "stats/genreMonthsRead.ts#useGenreMonths"],
  },
  "app/library/stats/song-lists.tsx": { draws: ["stats/statsSongsRead.ts#useStatsSongs"] },
  "app/library/stats/habits.tsx": { draws: ["stats/statsHabitsRead.ts#useStatsHabits"] },
  "app/library/stats/song.tsx": {
    via: ["stats/SongStatsPage.tsx"],
    draws: ["stats/songStatsQuery.ts#useSongStats"],
  },
  "app/library/stats/[ranking].tsx": {
    draws: [
      "stats/hooks.ts#useTopSongs",
      "stats/hooks.ts#useTopAlbums",
      "stats/hooks.ts#useTopArtists",
    ],
  },
  "app/library/stats/discovery.tsx": { draws: ["stats/discovery.ts#useDiscovery"] },
  "app/library/stats/taste.tsx": { draws: ["stats/taste.ts#useStatsTaste"] },
  "app/library/stats/decade/[decade].tsx": {
    draws: ["stats/taste.ts#useStatsDecade"],
  },
  "app/library/stats/never-played.tsx": { draws: ["stats/taste.ts#useNeverPlayed"] },
  // Its title and share: the bar tapped. Its songs are read as it opens, one family a period.
  "app/library/stats/genre/[family].tsx": {
    via: ["stats/StatsGenreScreen.tsx"],
    draws: ["stats/hooks.ts#useStatsGenres"],
  },
  "app/dj.tsx": { via: ["dj/DjScreen.tsx"], draws: ["dj/DjScreen.tsx#useDjGrid"] },
  "app/music-folders.tsx": {
    draws: ["library/hooks.ts#useLoadedScanRoots", "library/hooks.ts#useLoadedExcludedFolders"],
  },
  "app/settings/index.tsx": {
    via: ["settings/settingsSummaries.ts"],
    draws: ["library/hooks.ts#useScanRoots", "library/dislikes.ts#useDislikeCount"],
  },
  "app/settings/library.tsx": {
    via: ["settings/LibrarySettingsSection.tsx"],
    draws: ["library/hooks.ts#useScanRoots"],
  },
  "app/settings/library-health/index.tsx": {
    via: ["settings/LibraryHealthPage.tsx"],
    draws: ["library/libraryHealth.ts#useHealthCount", "library/libraryHealth.ts#useHealthView"],
  },
  "app/settings/library-health/[list].tsx": {
    via: ["settings/LibraryHealthList.tsx", "settings/LibraryHealthPage.tsx"],
    draws: ["library/libraryHealth.ts#useHealthCount", "library/libraryHealth.ts#useHealthView"],
  },
  "app/settings/library-health/duplicates.tsx": {
    via: ["settings/LibraryHealthDuplicates.tsx"],
    draws: ["library/libraryHealth.ts#useHealthCount", "library/libraryHealth.ts#useHealthView"],
  },
  "app/library/recognized.tsx": {
    draws: ["library/recognizedSongs.ts#useRecognizedSongs"],
  },
  "app/settings/disliked-songs.tsx": {
    draws: ["library/dislikedSongList.ts#useDislikedSongList"],
  },
  "app/settings/history.tsx": {
    draws: ["library/useListeningHistory.ts#useListeningHistory"],
  },
  "app/settings/version-history.tsx": { draws: ["updates/versionHistory.ts#useVersionHistory"] },
  "app/settings/accounts.tsx": SETTINGS_ONLY,
  "app/settings/appearance.tsx": SETTINGS_ONLY,
  "app/settings/touch-and-motion.tsx": SETTINGS_ONLY,
  "app/settings/downloads.tsx": SETTINGS_ONLY,
  "app/settings/followed-artists.tsx": SETTINGS_ONLY,
  "app/settings/lyrics-and-tags.tsx": SETTINGS_ONLY,
  "app/settings/playback.tsx": SETTINGS_ONLY,
  "app/settings/layout/index.tsx": SETTINGS_ONLY,
  "app/settings/swipe-actions/index.tsx": SETTINGS_ONLY,
  "app/settings/swipe-actions/left.tsx": SETTINGS_ONLY,
  "app/settings/swipe-actions/right.tsx": SETTINGS_ONLY,
};

/**
 * Where a covered route reads the Library itself, outside its render: a press
 * that reads what the screen hadn't yet. Each says why.
 */
export const SCREEN_PRESS_READS: Record<string, string> = {
  "app/library/playlist/[id].tsx":
    "Play or Shuffle pressed before a long playlist's songs are read reads them for that press alone.",
};

/** Route files that aren't #1352's local screens, each with its reason. */
export const NOT_LOCAL_SCREENS: Record<string, string> = {
  "app/(tabs)/search.tsx": "Search: its in-memory index is #1354's (searchIndex.ts).",
  "app/library/yt-album/[id].tsx": "An online YT Music album page: #1356 opens it from known data.",
  "app/library/yt-artist/[id].tsx":
    "An online YT Music artist page: #1356 opens it from known data.",
  "app/library/yt-artist/[id]/songs.tsx":
    "An online YT Music artist's Songs screen, read as their page (#1356) is, from known data.",
  "app/library/yt-playlist/[id].tsx":
    "An online YT Music playlist page: #1356 opens it from known data.",
  "app/library/discover-mix/[id].tsx":
    "A saved Artist mix's page, drawn from the mixes saved on the phone; Genre mix links lead to Home.",
  "app/library/discover.tsx": "A redirect to Home, which draws nothing itself.",
  "app/+not-found.tsx":
    "A link that names no page: a redirect to Home, which draws nothing itself.",
  "app/recap/[id].tsx":
    "A Recap's stories over everything, built from Stats; not one of the ticket's screens.",
  "app/access.tsx":
    "The all-files access prompt before any Library exists; it reads no Library data.",
  "app/settings/community-looks.tsx":
    "Community Looks: other accounts' published Looks from the sync service, shown from the last page loaded until it answers.",
  "app/dev/glass.tsx": "A developer glass test screen that draws no Library data at all.",
  "app/+native-intent.tsx": "Routes a link from outside the app into a screen; it draws nothing.",
};
