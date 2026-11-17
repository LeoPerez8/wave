# What the phone app gives the desktop

An inventory of the Wave repo for the planned desktop version (Windows and Linux), read at
commit `8794eb19` (Release Wave 0.68.0-ti). It reports what is there. It doesn't pick an
architecture.

The desktop's first release is the core: Library, playback, queue, playlists, search, lyrics
and Wave account sync. "v1" below means that list. YT Music, Spotify, Recognize, Karaoke,
Recap, imports and Android Auto are "later".

Counts come from scripts run over the tree (import graphs, `grep` over module definitions).
Line counts include comments. Where a grouping or a v1 mark is a judgement, the text says so.

## Summary

- **Core is ready to share.** `packages/core` has 316 modules (52,652 lines) with no runtime
  dependency, and `apps/sync` already imports it as a second consumer. About 92 modules
  (13,100 lines) cover the v1 features. Another 44 modules (4,200 lines) model touch-phone
  interaction (sheets, swipes, the tab bar) and 122 modules (25,800 lines) belong to later
  features.
- **The database layer is portable, its driver isn't.** The schema (51 tables), the 62
  hand-written migrations and 64 query modules under `apps/mobile/src/library/db` depend only on
  drizzle-orm and Core, and the tests already run them on sql.js in Node. `expo-sqlite` enters
  in one place for the database (`LibraryStore.ts:1722`) and in 20 files for a key-value store
  that holds settings.
- **A Track is a file path locally and a recording key across devices.** No table holds a
  content URI or a MediaStore id. Paths are absolute Android file paths, but nothing in the
  schema depends on their shape. One display path does: artwork sizes are served through an
  Android content provider (`content://dev.leoperez.wave.artwork/…`).
- **The app's services are thin over native modules.** 13 Effect services and layers exist.
  Their interfaces (`Player`, `NativeScanner`, `LibraryStore`, `Queue`, `WaveSync`) are plain
  TypeScript, and their implementations call Expo native modules. Of about 808 source files in
  `apps/mobile/src`, 162 (15,900 lines) import nothing from Expo, React Native, React or
  drizzle, even transitively.
- **The native surface is the reimplementation list.** 13 Expo modules expose 201 functions,
  37 events and 4 native views, over 28,775 lines of Kotlin. By my marking, v1 needs 35
  functions and 14 events: the scanner (jaudiotagger, Android Palette), the player (Media3
  with a media session), lyrics reading, file deletion, playlist images, folder picking,
  connectivity, language and the account module.
- **Sync already handles several devices, and assumes each is an Android phone.** Devices are
  told apart by a random `phone_id`, songs by recording key, and the service's `sessions` table
  has no device column. The Android assumptions are Google sign-in through Android's account
  picker, a play's `source` limited to `phone` or `auto` on the wire, and synced preferences
  that describe phone UI (tab bar, swipe actions, long-press delay, glass).
- **The UI is React Native throughout.** 300 `.tsx` files (39,767 lines) use `View` and `Text`
  from `react-native`, uniwind classes, Reanimated shared values and worklets, Gesture Handler
  3 hooks, Legend List, expo-router and a Kotlin glass view. The colour tokens are plain CSS
  custom properties in `global.css`, mirrored in Core's `theme.ts`.

## 1. What `packages/core` owns

`packages/core/package.json` names the package `@wave/core`, exports `./src/index.ts` and lists
only `@types/node` and `typescript` as dev dependencies. Source is erasable TypeScript with
`.ts` import extensions, so Node runs it without a build. `apps/sync/package.json:14-17`
depends on it with `workspace:*`.

| Measure | Count |
| --- | ---: |
| Modules in `src/` (without tests and `index.ts`) | 316 |
| Lines in those modules | 52,652 |
| Test files (`*.test.ts`, `node:test`) | 338 |
| Values exported from `index.ts` | 1,529 |
| Types exported from `index.ts` | 1,106 |
| Modules not exported from `index.ts` (internal) | 11 |
| Catalogue files in `src/catalogue/` (English and Brazilian Portuguese) | 54 files, 4,663 lines |

The tables list every module. "What it owns" is the first sentence of the module's leading
doc comment, trimmed. In a few files that comment describes the first export instead of the
module. The grouping into features is mine, by file name and content, and it isn't in the repo.

Three things to know before reading them:

- Core holds decisions, not I/O. It has no file, network, database or audio code. Every v1
  feature still needs a host that reads files, plays audio and stores rows.
- The "Interaction and layout models" group is pure logic but written for a touch phone: sheet
  drag thresholds, swipe actions, long-press timing, a bottom tab bar, Android's Back.
  Reusable as code. Whether it fits a desktop UI is a design question.
- UI text lives in Core's catalogue in both languages (`src/catalogue/`, wired by
  `catalogueEn.ts` and `cataloguePtBr.ts`), including strings the native side shows
  (`catalogue/nativeEn.ts`).

### Library, scan and tags (v1): 34 modules, 4,951 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `artistImage.ts` | 69 | 2 / 1 | Artist images: which local album cover stands for an artist (shown as a circle wherever the artist appears). |
| `artistPage.ts` | 48 | 1 / 2 | How an artist page lists its content, on the Library artist page and the YT Music artist page alike. |
| `artistSongOrder.ts` | 77 | 1 / 1 | A displayed artist song with its rank, shared by the rows and playback. |
| `browse.ts` | 64 | 3 / 2 | Browsing rules for the Library's lists and detail screens. |
| `colour.ts` | 166 | 4 / 1 | Colour arithmetic for the theme: sRGB hex ⇄ OKLCH, WCAG relative luminance and finding the colour of a hue that has a given luminance. |
| `compactTitle.ts` | 59 | 2 / 0 | The compact title beside a pushed page's Back (docs/spec.md "Compact title"). |
| `credits.ts` | 140 | 3 / 1 | Artist credits: the artists a credit as tagged ("Ariana Grande, Doja Cat") names, so a collaboration belongs to each of them. |
| `explicit.ts` | 49 | 4 / 1 | Explicit songs (docs/spec.md): Wave only uses a flag a source already gives, never the audio or the lyrics. |
| `fileUri.ts` | 8 | 1 / 0 | A local file URI, preserving addresses that already name their scheme. |
| `focusedVersion.ts` | 66 | 2 / 2 | The version a screen shows, out of a version that keeps changing (the play history, bumped on every play start and end). |
| `groupSongs.ts` | 19 | 1 / 0 | The songs of selected groups (albums, artists, genres, playlists) as one list for the queue and playlist actions. |
| `imageFraming.ts` | 200 | 9 / 4 | Framing a playlist's image (docs/spec.md, story 54). |
| `inkPalette.ts` | 158 | 4 / 2 | The shared inks of the launcher icon and native splash. |
| `landings.ts` | 102 | 2 / 1 | How songs landing in the Library during a download run reach Wave's lists (docs/spec.md, YT Music, Downloads). |
| `library.ts` | 362 | 14 / 2 | Library model: turns the raw tags the scanner read from a file into the values Wave stores and displays, and defines how tracks, albums and… |
| `libraryLookup.ts` | 59 | 3 / 2 | Fix Songs on the whole Library (docs/spec.md, "Lyrics and genre"). |
| `libraryQueries.ts` | 490 | 4 / 11 | Shared Library queries: what changed in the Library, which queries that reaches, and one registry that reads each query once for every screen… |
| `librarySections.ts` | 66 | 2 / 3 | The songs a Library entry (Playlists, Artists, Albums…) holds, for its long-press menu. |
| `libraryShelf.ts` | 52 | 3 / 1 | The shelf the Library shows under its entry rows. |
| `lyricsAndGenre.ts` | 754 | 23 / 17 | Fix Song: finding what a song lacks of its lyrics (LRCLIB), genre, track number, year and explicit flag (Deezer) online. |
| `m3u.ts` | 283 | 9 / 6 | M3U import: reading a `.m3u` / `.m3u8` playlist file and matching its entries to Library tracks by path. |
| `pagedRows.ts` | 166 | 2 / 3 | A long list read a page at a time (Library › Songs, #310). |
| `palette.ts` | 170 | 4 / 4 | The Now Playing background: a gradient taken from the artwork's palette, toned so the app's own text and controls stay readable on it. |
| `refOrder.ts` | 39 | 2 / 2 | The last tie-break of rankings that mix Library entries with online ones (streamed songs, YT Music albums and artists), so a full tie never… |
| `releaseDate.ts` | 13 | 1 / 1 | A song's release date as Wave keeps it (docs/spec.md, "Playlist song sorting"). |
| `rowWindow.ts` | 61 | 2 / 2 | Windowed rendering of a long list of fixed-height rows (a playlist's songs). |
| `scanReconcile.ts` | 185 | 5 / 6 | Scan reconciliation: turns what a library scan found into changes to the index. |
| `scanRoots.ts` | 103 | 5 / 4 | Scan roots: the folders Wave indexes. Decides what adding or removing a root does to the other roots and to the indexed files, and how a root is… |
| `songDeletion.ts` | 115 | 3 / 2 | Deleting songs: their audio files go from the phone, and the songs from the library. |
| `songsInPlace.ts` | 107 | 4 / 2 | Keeping a mixed list's rows in place while a download finishes. |
| `songsLeaving.ts` | 127 | 2 / 3 | What leaves the Wave account when Tracks leave a recording key here (docs/spec.md, "Wave account and sync" › Missing songs). |
| `songSort.ts` | 299 | 14 / 7 | The orders a song list can be sorted in (Library › Songs, an artist's or genre's songs, Favorites). |
| `typedReleaseDate.ts` | 181 | 9 / 5 | A release date the owner typed for a song (docs/spec.md, "Release date"). |
| `voiceNotes.ts` | 94 | 1 / 1 | Voice notes and recordings (docs/spec.md, "First run and library"). |

### Playback and queue (v1): 20 modules, 3,024 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `crossfade.ts` | 79 | 9 / 0 | Crossfade (Settings › Playback): how long a song ending on its own overlaps the next one, both fading. |
| `explicitPlayback.ts` | 84 | 4 / 1 | Don't play explicit (docs/spec.md, "Explicit songs"). |
| `moreFromArtist.ts` | 52 | 1 / 2 | More from this artist (Android Auto's player screen). |
| `normalizeVolume.ts` | 397 | 13 / 7 | Normalize Volume (Settings › Playback): the gain each song plays at, so every song comes in at about -14 LUFS, Spotify's and YouTube's level… |
| `nowPlayingButtons.ts` | 173 | 8 / 5 | Now Playing's bottom row: four slots the owner fills (Settings › Layout › Now Playing), then Queue, fixed on the right. |
| `pagePlayback.ts` | 82 | 3 / 2 | What a page's Play, Shuffle and taps play (Search's song results, an artist's or an album's page, a playlist). |
| `playbackRestore.ts` | 41 | 1 / 1 | Playback restore: picking the queue back up after Wave's process ended. |
| `playerSync.ts` | 111 | 3 / 3 | Keeping the native player's item list in step with the queue. |
| `playerWindow.ts` | 113 | 4 / 0 | The window of the queue the native player holds. |
| `playingIdentity.ts` | 18 | 1 / 0 | The current recording's row identities, without changing the queue or player. |
| `position.ts` | 57 | 3 / 3 | Where the playhead is between the player's position reports, for the Now Playing scrubber and the elapsed / remaining labels. |
| `queue.ts` | 1129 | 17 / 13 | The queue engine: what plays now and what plays next. |
| `queueCovers.ts` | 118 | 4 / 4 | YT Music covers cached after a play has started land in the queue's tracks (Up Next's thumbnails, Now Playing's tint). |
| `queuedToast.ts` | 26 | 1 / 0 | Passes over nothing: every song goes in. |
| `queuePersistence.ts` | 106 | 3 / 4 | A queue with where its current entry is, as last saved or about to be. |
| `queueUndo.ts` | 115 | 4 / 2 | Undo on "New queue playing": a play that replaces a queue with a song current offers going back to that queue, on the same song at the same place… |
| `sleepTimer.ts` | 120 | 10 / 3 | The sleep timer: what the owner picks in Now Playing, the timer it starts, and how much of it is left. |
| `songChangeCause.ts` | 65 | 1 / 2 | What a queue command that moves the player to another song is, for the crossfade's app-log line ("song changed by Next"). |
| `streamBuffer.ts` | 42 | 6 / 1 | Buffer (Settings › Playback): how much streamed audio the player keeps loaded ahead of what's playing, carrying on past the current song into the… |
| `weightedPick.ts` | 96 | 3 / 1 | Picking a few things at random, the heavier ones more often. |

### Playlists and favorites (v1): 14 modules, 1,723 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `addToPlaylistOrder.ts` | 39 | 2 / 1 | A playlist's newest remaining entry, or null when it holds no entries. |
| `favorites.ts` | 38 | 3 / 1 | A favorite star while its writes to the library are in flight. |
| `favoriteToast.ts` | 20 | 1 / 1 | Where a song's star was changed; Now Playing's star and cover confirm it themselves. |
| `findInPlaylist.ts` | 235 | 13 / 6 | Find in Playlist: narrows a playlist's songs (a local playlist's, a YT Music playlist's, Favorites) to those a query finds, as you type. |
| `keepFindVisible.ts` | 51 | 4 / 1 | Keep Find Field Visible (Settings › Layout, docs/spec.md "Find in Playlist"). |
| `orderKey.ts` | 208 | 3 / 2 | Playlist order keys (docs/spec.md, "Wave account and sync"). |
| `pendingFavorites.ts` | 68 | 2 / 3 | Pending favorites (docs/spec.md, "Importing playlists from a link", From YT Music). |
| `playlistEntries.ts` | 479 | 19 / 16 | What a playlist holds (docs/spec.md, "Playlists"). |
| `playlistGraveyard.ts` | 84 | 3 / 2 | A playlist's Graveyard (spec, Playlists › Graveyard). |
| `playlistLayout.ts` | 32 | 3 / 1 | How the Playlists list shows its playlists (Library › Playlists and the Playlists tab alike), picked from a long press on its title. |
| `playlistPickerSearch.ts` | 41 | 3 / 0 | Let the subject scroll when fixing it would leave less than one result row. |
| `playlists.ts` | 178 | 10 / 4 | Playlist rules: what a playlist may be called, what adding songs to one does, how its items move, and which covers make its mosaic. |
| `playlistSongSort.ts` | 95 | 6 / 2 | The order a playlist's songs show in (docs/spec.md, "Playlist song sorting"). |
| `playlistSort.ts` | 155 | 6 / 4 | The order of the Playlists list (Library › Playlists, the Playlists tab and Android Auto's Playlists alike), picked under Sort by on the Playlists… |

### Search (v1): 4 modules, 1,018 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `search.ts` | 366 | 5 / 7 | Search: finds songs, albums, artists, genres and playlists as you type. |
| `searchAllowance.ts` | 313 | 11 / 6 | The allowance every automatic YouTube Music search shares (docs/spec.md, YT Music, "Search allowance"). |
| `searchCatalog.ts` | 174 | 1 / 2 | Search's catalog: one search index over several sources (artists, albums, songs, playlists, genres), kept up to date source by source. |
| `searchFocus.ts` | 165 | 3 / 5 | Search's field focus: tapping the Search tab raises the keyboard from that one tap, on a first visit (the tap mounts the screen) and a warm one alike. |

### Lyrics (v1 for files; online parts later): 9 modules, 1,441 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `autoLyricLines.ts` | 192 | 2 / 3 | The lyrics Wave shows on Android Auto's player screen with the Lyrics toggle in its overflow menu on, word by word. |
| `karaoke.ts` | 74 | 2 / 1 | Karaoke (docs/spec.md, "Karaoke"): when each word of a synced line is sung. |
| `libraryLyrics.ts` | 87 | 2 / 3 | Lyrics found online for a Library song whose file has none (docs/spec.md, "Lyrics online"). |
| `lyrics.ts` | 201 | 3 / 4 | Lyrics for the Now Playing Lyrics view: LRC parsing (synced lyrics) and plain text (unsynced lyrics). |
| `lyricsFollow.ts` | 92 | 2 / 3 | When synced lyrics move on their own (docs/spec.md, "Karaoke"). |
| `lyricsShare.ts` | 347 | 17 / 7 | Sharing a song's lyrics as a card (docs/spec.md, "Sharing lyrics"). |
| `lyricsTranslation.ts` | 233 | 8 / 2 | Lyrics translated into the app's language (docs/spec.md, "Lyrics translation"), through Google Translate's keyless web endpoint. |
| `lyricText.ts` | 20 | internal | How lyrics count their text: words as written and characters as a reader sees them. |
| `onlineLyrics.ts` | 195 | 4 / 8 | Lyrics found online for the Lyrics view (docs/spec.md, "Lyrics online"). |

### Wave account and sync (v1): 11 modules, 1,914 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `accountSignIn.ts` | 88 | 0 / 3 | Signing in to an outside account from Settings (Spotify, YouTube Music). |
| `firstRun.ts` | 138 | 4 / 7 | Wave's first run (docs/spec.md, "First run and library" and "The invitation"). |
| `json.ts` | 28 | internal | Reading answers parsed from JSON (Spotify's, for one) field by field, for Core's own modules. |
| `storedJson.ts` | 93 | internal | Whether [value] is a plain JSON object (not null, not an array), to read field by field. |
| `sync.ts` | 350 | 10 / 17 | Sync: the rules a Wave account syncs by (docs/spec.md, "Wave account and sync"). |
| `syncedBuckets.ts` | 49 | 5 / 0 | Records kept in a fixed number of synced preferences ("buckets"), for settings with one entry per song or per playlist. |
| `syncPlan.ts` | 316 | 5 / 8 | Translating between the phone's Library and the Wave account (docs/spec.md, "Wave account and sync"). |
| `syncTriggers.ts` | 143 | 5 / 3 | When Wave syncs with the account (docs/spec.md, "When it talks to the service"), against an injected clock so its tests move it by hand; the app's… |
| `syncWire.ts` | 376 | 8 / 16 | What the app and the sync service send each other (docs/spec.md, "Wave account and sync"; the shapes are `apps/sync/README.md`'s). |
| `testSyncClock.ts` | 41 | internal | The sync triggers' tests' clock (`syncTriggers.ts`). |
| `waveAccount.ts` | 292 | 10 / 11 | The Wave account, as Settings › Wave Account shows it. |

### Play history and stats: 18 modules, 2,979 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `artistGraph.ts` | 311 | 7 / 6 | The artist graph (docs/spec.md, "Artist graph"). |
| `artistGraphBuild.ts` | 150 | 1 / 1 | Incremental graph derivation. Feed sources in historical source/row order; plays in time/id order. |
| `artistStats.ts` | 115 | 2 / 2 | An artist page's stats block: the artist's all-time listening totals, as `listeningTotals` sums them (over the songs whose credit names the… |
| `blackPlayer.ts` | 333 | 3 / 7 | Importing BlackPlayer's listening history. |
| `countedPlays.ts` | 87 | 1 / 5 | Whose plays are whose, once streamed plays join the Library's. |
| `genreAffinity.ts` | 231 | 9 / 5 | Known genre profiles and their affinity; recommendation ranking treats unknown genre as neutral. |
| `listening.ts` | 145 | 5 / 6 | Listening totals over all time: minutes listened, songs listened and plays, for the whole history (Home's Stats) or one artist's songs (the artist… |
| `listeningHistory.ts` | 76 | 2 / 2 | What a play showed when it started, independent of Library membership. |
| `mostPlayed.ts` | 84 | 1 / 4 | Home's Most played: songs by counted plays over all time, Library and streamed ones together. |
| `playEvents.ts` | 422 | 11 / 11 | Play events: one per time a track starts playing, with how long it was listened to and how it ended. |
| `recentlyPlayed.ts` | 46 | 1 / 1 | Home's Recently played shelf: the albums of the songs played, the one played last first. |
| `stats.ts` | 229 | 12 / 7 | Listening stats: rankings of the songs, albums and artists played most over a stats period, a rolling window ending now. |
| `statsGenres.ts` | 74 | 2 / 0 | Bar widths by rank, and how far each bar tucks under its neighbour, on a 358 dp podium. |
| `statsSeeAll.ts` | 44 | 2 / 2 | The Stats rankings and their "See all" lists. |
| `streamedArtist.ts` | 185 | 3 / 3 | Go to Artist from a streamed song (docs/spec.md, "YT Music"). |
| `streamedCover.ts` | 99 | 3 / 0 | A streamed song's cover for playback (Now Playing, the notification, Auto) and the cover cache. |
| `streamedCredits.ts` | 108 | 2 / 2 | A metadata-only album's online page, using release-title and artist-name matching. |
| `tasteProfile.ts` | 240 | 7 / 4 | The taste profile (docs/spec.md, Taste profile). |

### Settings, theme, language, text: 23 modules, 2,738 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `appearance.ts` | 41 | 4 / 1 | Settings › Appearance › Appearance: whether Wave follows Android's light or dark setting (System, the default and how Wave always behaved) or… |
| `bestQuality.ts` | 42 | 1 / 2 | Download in best quality as the Wave account keeps it (docs/spec.md, "The Soulseek account"). |
| `catalogueEn.ts` | 115 | internal | Wave's interface text in English: the shape every other catalogue must fill (`Catalogue`), so a phrase missing from one fails the type check. |
| `cataloguePtBr.ts` | 109 | internal | Wave's interface text in Brazilian Portuguese, entry for entry with `catalogueEn.ts`. |
| `colourPicker.ts` | 96 | 4 / 2 | The colour picker of Settings › Theme: a hue ring around a saturation and brightness square, both drawn on a square canvas. |
| `colourPickerPreview.ts` | 86 | 2 / 2 | When the colour picker of Settings › Theme recolours the app. |
| `designPreview.ts` | 94 | 4 / 4 | A state the Design preview opens straight into from a link, `wave://design-preview?state=<name>`, so a screenshot taken over adb shows it every… |
| `developerSettings.ts` | 22 | 1 / 0 | Counts Settings title activations; only the fifth returns the new visibility. |
| `formatting.ts` | 38 | 3 / 0 | Grouped numbers in the interface's language, including decimal separators. |
| `glassProbe.ts` | 59 | 5 / 2 | The glass probe: a perf build's controlled comparison of what the glass costs (issue #316, docs/performance/316-glass-frame-budget.md). |
| `glassSettings.ts` | 104 | 9 / 2 | How the glass surfaces (tab bar, mini player, overlay cards) are tuned in Settings. |
| `launcherIcon.ts` | 186 | 9 / 5 | The launcher icon: two waves on black, the top one in the chosen primary and the bottom one in the chosen secondary. |
| `launchLogo.ts` | 174 | 3 / 3 | The logo on the launch splash: Wave's two waves, flowing left from the first frame Android draws until Wave's first screen is ready, then fading out. |
| `launchTheme.ts` | 163 | 3 / 3 | What Android shows when Wave launches. Android draws the splash before Wave's code runs, so the app saves this natively whenever the theme changes… |
| `localisation.ts` | 38 | 2 / 2 | Wave's languages (docs/spec.md, "Language"). |
| `logo.ts` | 116 | 3 / 3 | Wave's logo: two rounded waves, one over the other. |
| `onlineToggle.ts` | 48 | 4 / 2 | The Library / Online toggle at the top of an album page, an artist page (in the Play and Shuffle row) and Search (at the end of the search field's… |
| `plural.ts` | 21 | 1 / 1 | The forms a counted phrase takes; `zero`, when given, reads for 0 instead of the rule. |
| `queueContinuationSetting.ts` | 10 | 2 / 0 | Settings › Playback › Continue with Magic Queue. |
| `settingsPages.ts` | 199 | 5 / 5 | Settings is a short list of rows, each opening a page of its own with the settings of one area. |
| `theme.ts` | 180 | 6 / 4 | Wave's colour theme ("The Quiet Catalog"). |
| `themeChoice.ts` | 752 | 20 / 13 | Theme colours chosen in Settings: a background for each scheme, a primary (accent) and a secondary (highlight), each from preset swatches. |
| `time.ts` | 45 | 2 / 0 | Playback time formatting, shared by the scrubber, track rows and lists. |

### Interaction and layout models (written for a touch phone): 44 modules, 4,194 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `alert.ts` | 61 | 1 / 4 | Wave's alert dialog: a title, a message and one or two buttons, on a glass card. |
| `animatedScroll.ts` | 20 | internal | The travel an animated scroll covers without sweeping past blank rows, in list heights. |
| `backExit.ts` | 21 | 2 / 0 | A second Back at the root must arrive within two seconds of the hint. |
| `bounce.ts` | 141 | 7 / 2 | Settings › Appearance › Motion › Bounce amount (docs/spec.md, "Visual design", Bounce amount). |
| `corners.ts` | 22 | 1 / 1 | A square set inside a rounded shape, in dp. |
| `coverGestures.ts` | 89 | 3 / 2 | What a tap on Now Playing's cover does (docs/spec.md, Mini player and Now Playing). |
| `elapsedWave.ts` | 35 | 1 / 1 | The elapsed part of the Now Playing scrubber. |
| `homeSections.ts` | 290 | 11 / 8 | Home's sections as a catalogue: every section Home can show, with its id, its title and its place in the default order. |
| `itemActions.ts` | 590 | 10 / 12 | The actions Wave offers on library items, as one list shared by the long-press menu (one item) and the selection bar (one or more checked items),… |
| `listActions.ts` | 84 | 2 / 4 | The actions under a list's head (Play, Shuffle, then a playlist's or an album's download action) stay on one line. |
| `longPress.ts` | 18 | 3 / 0 | How long a finger stays down before a long-press fires, in milliseconds. |
| `longPressIntent.ts` | 47 | 1 / 0 | A long-press menu waits for a native anchor measurement. |
| `lostTap.ts` | 16 | 1 / 2 | (no leading comment) |
| `marquee.ts` | 131 | 5 / 3 | Now Playing's scrolling lines (docs/spec.md, "Now Playing's long names"). |
| `menuLayout.ts` | 75 | 2 / 4 | How a long-press menu lays out what it offers. |
| `menuTouchOwnership.ts` | 30 | 2 / 1 | A menu invalidates the player's callbacks for the whole originating touch. |
| `mixSliders.ts` | 72 | 7 / 2 | The sliders of a Home section's level card (docs/spec.md, "Artist mixes", Magic Queue section). |
| `navigation.ts` | 58 | 5 / 1 | Where screens live. The tabs are Home, Library, Search and the Library's sections, each a tab of its own (the owner picks which the bar shows, see… |
| `overlay.ts` | 221 | 5 / 8 | Wave's dialogs and menus float as glass cards over the app. |
| `overlayDivider.ts` | 16 | 1 / 0 | The rule between the entries of an overlay card. |
| `overlayOrigin.ts` | 128 | 6 / 3 | What an overlay card is about: the row, tile or button whose press opened it. |
| `reorder.ts` | 163 | 5 / 4 | Drag-to-reorder in a list of rows (Up Next, playlist items, the arrangement editors). |
| `rowGestures.ts` | 55 | 2 / 2 | Gestures on list rows: swiping a song row sideways to run an action (`rowSwipeActions` decides which). |
| `selection.ts` | 82 | 10 / 1 | Selection: items checked in a list (songs, albums, artists, playlists…) so one action can act on all of them. |
| `selectionEntries.ts` | 39 | 1 / 1 | A Library track as matching sees it: one with a file plays as the Library's. |
| `sheet.ts` | 42 | 1 / 2 | The Now Playing sheet follows the finger. |
| `sheetLifecycle.ts` | 82 | 1 / 3 | Now Playing stays mounted under the app and only moves. |
| `showCard.ts` | 35 | 1 / 1 | The date a show card leads with: a ticket stub's month, day and weekday, the time when Ticketmaster gives one, and the whole of it as TalkBack… |
| `shuffleCardLines.ts` | 35 | 3 / 0 | The shuffle card (a long press on any shuffle button) explains each kind of shuffle with a short line under its name. |
| `slider.ts` | 49 | 4 / 1 | A Settings slider's range: values run from `min` to `max` in steps of `step` counted from `min` (`max` itself is always reachable). |
| `slideToChoose.ts` | 58 | 4 / 2 | Slide to choose: the finger that long-pressed a row stays down as the menu opens, slides onto an entry, and lifting it there runs that entry. |
| `songRowSwipeDirections.ts` | 145 | 1 / 1 | Facts already available to one row's menu; no selection-bar or collection planning. |
| `songRowView.ts` | 375 | 2 / 9 | Local cover files, not URIs. The app's artwork helper resolves the chosen file. |
| `spine.ts` | 133 | 5 / 3 | The A–Z spine's rules: where each letter sits on it, which row a finger at any height jumps to, and how screen-reader steps move through it. |
| `starPop.ts` | 37 | 1 / 1 | When Now Playing's favorite star pops (docs/spec.md, Mini player and Now Playing). |
| `swipe.ts` | 45 | 1 / 2 | Swipe-to-skip on the mini player: when a horizontal drag ends, decide whether it skips. |
| `swipeActions.ts` | 185 | 12 / 4 | Which action each swipe direction runs on a song row. |
| `tabBar.ts` | 94 | 6 / 3 | The tab bar the owner arranges (a long press on it opens its editor). |
| `tabScreens.ts` | 93 | 3 / 1 | Which tab screens stay mounted while hidden, and how a hidden one is kept. |
| `tabSwitch.ts` | 102 | 2 / 3 | Tab switches during rapid taps. A tap switches at once; while that switch hasn't shown yet, further taps only change where the owner wants to end… |
| `toast.ts` | 58 | 2 / 1 | Wave's toast: a line on a small glass pill at the top of the screen, just under the status bar, that goes away on its own, or sooner on a tap or a… |
| `trackRowDownloaded.ts` | 18 | 1 / 1 | The Wave account has the song, but this phone has no file for it. |
| `trackRowTrailing.ts` | 29 | 1 / 1 | The trailing cell of a track row. A ranking by plays (Home's Most Played, an artist's Most played, Stats' song rankings) leads with plays, so its… |
| `wavyUnderline.ts` | 75 | 4 / 3 | The wavy underline that marks the playing song's title in song lists. |

### App log, performance, updates, background work: 17 modules, 2,885 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `appLog.ts` | 356 | 8 / 5 | Wave's app log (docs/spec.md, "App log"). |
| `backgroundFill.ts` | 255 | 10 / 6 | The background fill (docs/spec.md, "Importing playlists from a link", Background fill). |
| `backgroundWork.ts` | 219 | 2 / 4 | When background work (startup's scan, resumed imports and sync, a scan's batches, a sync's steps) may take its next slice of the JavaScript… |
| `buildSteps.ts` | 53 | 2 / 0 | Shared synchronous/stepped algorithms. Generators expose work, without owning a scheduler. |
| `failureCause.ts` | 203 | 6 / 6 | Why something failed, for the app log (docs/spec.md, "App log"). |
| `motionSample.ts` | 50 | 2 / 1 | Settings › Appearance › Motion's sample row (docs/spec.md, "Visual design", Bounce amount). |
| `networkUse.ts` | 99 | 5 / 4 | What a run that asks the network costs (docs/spec.md, App log). |
| `perfLog.ts` | 226 | 5 / 5 | The performance log a perf build of the app keeps (docs/performance/README.md). |
| `slowRead.ts` | 26 | 3 / 1 | Maximum synchronous Library read time before it is named in the app log. |
| `throttledFailures.ts` | 78 | 2 / 2 | The songs YouTube's limit on Oct 18 failed for good (docs/spec.md, Downloads, "When YouTube limits downloads"). |
| `timing.ts` | 219 | 9 / 6 | Every build's navigation timing rules and app-log text. |
| `touchSample.ts` | 119 | 3 / 6 | Settings › Appearance › Touch's sample (docs/spec.md, "Visual design", Long-press delay). |
| `tryAgainUnavailable.ts` | 117 | 3 / 3 | Try Again on a playlist's "N unavailable" line (docs/spec.md, YT Music, "Unavailable entries"). |
| `updatePolicy.ts` | 521 | 23 / 11 | The update policy (docs/spec.md, Build and CI). |
| `versionHistory.ts` | 161 | 6 / 3 | Settings › Version History (docs/spec.md, Build and CI). |
| `whatsNew.ts` | 159 | 5 / 3 | The What's New card (docs/spec.md, Build and CI). |
| `writePacing.ts` | 24 | 1 / 1 | How a kept setting's changes reach storage. |

### YT Music, downloads and Soulseek (later): 46 modules, 10,094 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `candidateCatalog.ts` | 161 | 5 / 6 | The candidate catalog (docs/spec.md, "Candidate catalog"). |
| `deezerTrack.ts` | 84 | 1 / 2 | Reading a Deezer track without an account or key, for a Deezer song link (docs/spec.md, "Opening a song link"). |
| `downloadFailure.ts` | 109 | 3 / 3 | What JS tells the native download journal when it can't answer one of its decisions. |
| `downloadGroups.ts` | 205 | 8 / 3 | Settings › Downloads › Downloading, grouped. |
| `downloadJobKind.ts` | 28 | 1 / 1 | What a download journal job is, by its id. |
| `downloadRows.ts` | 130 | 3 / 6 | Settings › Downloads' Downloading section as the rows of one virtualized list (only the rows around the screen are mounted, whatever the queue's… |
| `downloadRun.ts` | 349 | 15 / 6 | Settings › Downloads' run panel: how a big run is going. |
| `downloadSource.ts` | 270 | 7 / 7 | Where a YT Music song's download comes from. |
| `failedDownloads.ts` | 315 | 6 / 7 | Settings › Downloads: the songs whose download failed, each with why, Retry and a trash button that clears it alone, and Retry All and Clear All… |
| `forgottenDownloads.ts` | 37 | 1 / 0 | Finished downloads whose files are no longer in the Library. |
| `journalChanges.ts` | 36 | 1 / 1 | Following the native download journal by its changes. |
| `listDownloadProgress.ts` | 178 | 2 / 4 | Only the identity a list needs to count a song, including one already saved in its place. |
| `missingSongDownload.ts` | 336 | 12 / 7 | Downloading missing songs (docs/spec.md, "Wave account and sync" › Downloading missing songs). |
| `nowPlayingDownload.ts` | 101 | 3 / 2 | What Now Playing's Download button shows for the song playing. |
| `popularSongs.ts` | 28 | 1 / 0 | An artist's Library songs ranked by their place in the artist's YouTube Music song list (docs/spec.md, Artist page, "Popular"). |
| `qualityReplacement.ts` | 546 | 24 / 8 | Replacing the Library's songs with copies in another quality (docs/spec.md, "YT Music" › Download quality). |
| `queuedDownloads.ts` | 143 | 3 / 2 | Settings › Downloads: the songs on their way, above the failed ones, each with the progress line its row shows elsewhere and Cancel. |
| `relatedSongs.ts` | 198 | 4 / 6 | Now Playing's Related view: what YouTube Music's watch-next Related tab gives for the playing song, read once per song per session, and the search… |
| `releaseLookup.ts` | 519 | 19 / 7 | Finding the first release dates a playlist's songs lack (docs/spec.md, "Playlist song sorting"). |
| `replacementDuplicates.ts` | 392 | 11 / 10 | The songs an interrupted quality replacement left twice (docs/spec.md, "YT Music" › Download quality › Left twice). |
| `serviceTrack.ts` | 31 | 0 / 3 | A song as a streaming service other than YouTube Music describes it (Spotify's playlists and track pages, Deezer's API), and how reading one from… |
| `soulseekDownload.ts` | 267 | 5 / 3 | Peer claims. Native full-file validation decides whether audio is usable. |
| `starDownloads.ts` | 198 | 11 / 4 | A star means downloaded (docs/spec.md, "Favorites of songs this phone has no file for"). |
| `streamReconnect.ts` | 83 | 1 / 3 | A network pause belongs to this queue entry and position, for ten minutes. |
| `unsearchedDownload.ts` | 133 | 4 / 3 | Downloading an unsearched entry (docs/spec.md, YT Music, "Playlist downloads"). |
| `unsearchedEntries.ts` | 95 | 3 / 3 | Unsearched entries (docs/spec.md, Glossary, "Unavailable entries"). |
| `unsearchedPlaying.ts` | 400 | 10 / 5 | Playing unsearched songs (docs/spec.md, YT Music, "Unavailable entries"). |
| `ytAccount.ts` | 63 | 3 / 7 | The YouTube account Wave uses for YT Music, as Settings › YT Music shows it. |
| `ytAlbumOpening.ts` | 53 | 1 / 0 | Optional album work belongs after its local query and transition, including retries. |
| `ytArtist.ts` | 1009 | 26 / 31 | The YT Music section of an artist page (docs/spec.md, "YT Music"). |
| `ytArtistOpening.ts` | 44 | 2 / 0 | Optional artist work never delays the local rows, including integrated openings. |
| `ytArtistPageOpening.ts` | 42 | 1 / 0 | Remote-only pages can show an offline result without acquiring the Library finder. |
| `ytChart.ts` | 78 | 5 / 2 | YouTube Music's chart (docs/spec.md, "Artist mixes"). |
| `ytDiscover.ts` | 100 | 3 / 5 | YT Music songs next to the Library's (docs/spec.md, "YT Music"). |
| `ytDownload.ts` | 293 | 7 / 5 | Downloading a YT Music song into the Library (docs/spec.md, "YT Music"). |
| `ytDownloads.ts` | 300 | 8 / 8 | YT Music downloads as rows and menus show them. |
| `ytExport.ts` | 226 | 11 / 6 | Export to YT Music (docs/spec.md, "Exporting to YT Music"). |
| `ytLibrary.ts` | 400 | 12 / 9 | Importing playlists from the signed-in account's YouTube Music library (docs/spec.md, "Importing playlists from a link", From YT Music). |
| `ytLibraryBatch.ts` | 416 | 18 / 8 | From YT Music's batch (docs/spec.md, "Importing playlists from a link", From YT Music). |
| `ytMusic.ts` | 330 | 13 / 4 | YT Music songs: songs found on YouTube Music rather than in the Library. |
| `ytPlaylist.ts` | 154 | 4 / 5 | Reading a YT Music playlist (docs/spec.md, "YT Music"). |
| `ytPopularRead.ts` | 31 | 1 / 1 | Artist identity keys already requested in this page opening. |
| `ytQueue.ts` | 122 | 5 / 3 | YT Music songs in the queue: streamed songs sit in the queue beside Library tracks (Play, Play Next, Add to Queue), go by their `yt:` track ids,… |
| `ytSearch.ts` | 537 | 13 / 12 | What Search has asked YouTube Music: the songs, artists and albums it found for what's typed, which join the Library's results (the integrated view). |
| `ytSongsDownload.ts` | 373 | 11 / 9 | Downloading a list of YT Music songs in one go (docs/spec.md, "YT Music › Downloads"). |
| `ytThrottle.ts` | 151 | 7 / 3 | When YouTube limits Wave's downloads (docs/spec.md, Downloads, "When YouTube limits downloads"). |

### Mixes, radio, Magic Queue and recommendations (later): 33 modules, 7,281 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `artistMixes.ts` | 376 | 9 / 3 | Artist mixes (docs/spec.md, "Artist mixes"). |
| `artistRadioStarts.ts` | 64 | 5 / 2 | Where artists' radios start, remembered (docs/spec.md, "Artist mixes"). |
| `discoverMixActions.ts` | 44 | 2 / 1 | A cached Discover mix uses the album's download commands with its own menu labels. |
| `discoverMixes.ts` | 686 | 12 / 16 | Home's mixes (docs/spec.md, "Artist mixes"). |
| `discoverMixesSection.ts` | 99 | 2 / 1 | What Home's Discover mixes section shows (docs/spec.md, "Discover mixes"). |
| `discoverMixLevels.ts` | 314 | 8 / 7 | How much of each mix is new music (docs/spec.md, "Artist mixes"). |
| `discoverMixRadios.ts` | 87 | 2 / 1 | A mix section's mixes out of its seeds' radios read at the same time (docs/spec.md, "Artist mixes", "Genre mixes"). |
| `genreMixes.ts` | 577 | 7 / 3 | Genre mixes (docs/spec.md, "Genre mixes"). |
| `goToSuggestions.ts` | 105 | 1 / 0 | Where a playlist's suggestions section sits against the list's visible part, and how the Go to Suggestions pill gets there. |
| `homeMixBuilds.ts` | 29 | 1 / 0 | The daily build takes every due row together; saved mixes stay until it succeeds. |
| `magicBatchReport.ts` | 67 | 1 / 3 | What the app log says about a Magic Queue pick (docs/spec.md, Magic Queue, App log). |
| `magicQueue.ts` | 942 | 29 / 16 | An artist as the Magic Queue tells them apart, the same for the Library's songs and YouTube Music's. |
| `magicQueueRow.ts` | 167 | 4 / 4 | What Discover's Magic Queue row shows (docs/spec.md, "Discover's Magic Queue row"). |
| `magicQueueSection.ts` | 261 | 8 / 2 | Home's Magic Queue section (docs/spec.md, Magic Queue). |
| `magicRadioLearning.ts` | 220 | 5 / 0 | Magic Queue keeps its seed in the lead while learning from liked-song radios. |
| `mixKnownSongs.ts` | 172 | 2 / 6 | The songs the owner knows, as Home's mixes see them (docs/spec.md, "Artist mixes", "Genre mixes"). |
| `mixPreDownload.ts` | 39 | 2 / 0 | What Wave fetches ahead on Wi-Fi (docs/spec.md, YT Music, Wi-Fi pre-download). |
| `mixRefresh.ts` | 207 | 10 / 3 | Pulling a mixes carousel sideways for new mixes (docs/spec.md, "Artist mixes", "Genre mixes"). |
| `mixRerank.ts` | 70 | 2 / 1 | A section's sliders moved (docs/spec.md, "Artist mixes"). |
| `playlistRecommendations.ts` | 478 | 8 / 4 | Playlist suggestions rank the drawn seed songs' radios with the shared radio ranking; they never read or write global taste or the artist graph. |
| `playlistRecommendationSession.ts` | 1121 | 1 / 0 | The keys of the offers whose Add or Dismiss is running, in tap order. |
| `playlistSavedOffers.ts` | 295 | 1 / 0 | The suggestions a playlist keeps for its next visit (docs/spec.md, "Saved offers"). |
| `playlistSeeds.ts` | 92 | 1 / 0 | The seed songs whose radios a playlist's suggestions read (docs/spec.md, Playlist recommendations). |
| `playlistSuggestionsSight.ts` | 95 | 1 / 0 | How long the suggestions section, once in sight, took to show its offers (ms). |
| `queueContinuation.ts` | 128 | 3 / 2 | The source whose songs and name the app reads when a queue continues. |
| `radioCache.ts` | 8 | 2 / 0 | Artist and Genre mixes reuse an ordered radio for strictly less than seven days. |
| `radioMixes.ts` | 38 | 1 / 0 | Discover mixes rank only the songs their radios brought; familiar blending stays separate. |
| `radioRanking.ts` | 190 | 2 / 5 | Shared radio ranking for Magic Queue, mixes and playlist suggestions. |
| `randomMagicQueuePicks.ts` | 47 | 1 / 2 | What Discover's Magic Queue row draws from. |
| `recommendationSnapshot.ts` | 76 | 3 / 5 | When the recommendation snapshot is read again (docs/spec.md, "Recommendation snapshot"). |
| `recommendationWork.ts` | 41 | 2 / 0 | How long a ranking someone waits for may run before rendering gets its turn. |
| `seedSongDraw.ts` | 87 | 2 / 1 | Drawing the songs of an album or a playlist whose radios a recommendation reads (docs/spec.md, Magic Queue). |
| `similarArtistsKept.ts` | 59 | 5 / 1 | Previously stored similar artists (docs/spec.md, "Artist mixes"). |

### Spotify, imports, links and sharing (later): 20 modules, 4,138 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `importBatchLine.ts` | 84 | 1 / 1 | The line at the top of Library › Playlists while a batch of playlists imports, From YT Music or From Spotify (docs/spec.md, "Importing playlists… |
| `importLog.ts` | 24 | internal | The app log's lines about playlist imports. |
| `importProgress.ts` | 278 | 13 / 9 | An importing playlist's progress (docs/spec.md, "Importing playlists from a link", Progress). |
| `importTimings.ts` | 103 | 2 / 3 | How long a From YT Music or From Spotify playlist's import spent in each phase (#759), for one line in the app log once its songs are in. |
| `linkNotices.ts` | 30 | 2 / 1 | The short messages a link shared or tapped into Wave shows instead of opening something (docs/spec.md, "Sharing to Wave" and "Opening a song… |
| `linkText.ts` | 160 | internal | Reading a web address out of pasted or shared text, for the links Wave opens. |
| `playlistImport.ts` | 759 | 15 / 14 | A playlist imported from a link (docs/spec.md, "Importing playlists from a link"). |
| `playlistLinks.ts` | 384 | 7 / 10 | Importing a playlist from a link (docs/spec.md, "Importing playlists from a link"). |
| `playlistShare.ts` | 414 | 17 / 13 | Sharing a playlist on another service (docs/spec.md, "Sharing playlists"). |
| `shazamPlaylist.ts` | 59 | 1 / 0 | Playlist ids here are sync ids, shared by every phone. |
| `songLinkHandling.ts` | 151 | 5 / 7 | Whether Android lets Wave open the song links it declares (docs/spec.md, "Opening a song link"). |
| `songLinkOpening.ts` | 359 | 9 / 8 | Opening a song link (docs/spec.md, "Opening a song link"). |
| `songLinks.ts` | 167 | 4 / 7 | A song's links for its share sheet (docs/spec.md, "Sharing a song"). |
| `songShare.ts` | 60 | 3 / 3 | Where a song can go from its share sheet. |
| `spotifyAccount.ts` | 72 | 6 / 7 | The Spotify account Wave reads (and later writes) the owner's library with, as Settings › Accounts › Spotify shows it. |
| `spotifyImport.ts` | 231 | 3 / 1 | Importing a Spotify playlist (docs/spec.md, "Importing playlists from a link"). |
| `spotifyLibrary.ts` | 234 | 5 / 6 | Importing playlists from the signed-in Spotify account (docs/spec.md, "Importing playlists from a link", From Spotify; the research is… |
| `spotifyPlaylist.ts` | 373 | 3 / 10 | Reading a public Spotify playlist without an account or key (docs/spec.md, "Importing playlists from a link"; the research is… |
| `spotifyShare.ts` | 133 | 4 / 2 | Sharing a playlist on Spotify (docs/spec.md, "Sharing playlists"; the research is docs/spotify-account.md). |
| `spotifyTrack.ts` | 63 | 1 / 0 | Reading a Spotify track without an account or key, for a Spotify song link (docs/spec.md, "Opening a song link"). |

### Recognize, Recap, Android Auto, Genius, follows (later): 23 modules, 4,272 lines

| Module | Lines | Exports (values / types) | What it owns |
| --- | ---: | ---: | --- |
| `artistPhoto.ts` | 161 | 9 / 4 | Artist photos: which online artist a library artist is (a confident match or none), and when a lookup is due. |
| `auto.ts` | 677 | 15 / 17 | Wave's browse tree in Android Auto: which nodes exist, how their media IDs read, what each node's children are (page by page) and what playing a… |
| `followArtistSearch.ts` | 82 | 1 / 0 | null means no answer; an empty list is a successful search with no matches. |
| `followedArtists.ts` | 522 | 1 / 0 | One follow across Library and online pages; namesakes share this name key. |
| `followSuggestions.ts` | 232 | 1 / 0 | Settings › Followed Artists' Suggested section. |
| `genius.ts` | 220 | 12 / 5 | Genius insights (docs/spec.md, "Genius About"). |
| `geniusAnnotations.ts` | 350 | 8 / 6 | Genius's annotations on a song's lyrics (docs/spec.md, "Genius annotations"). |
| `geniusLoading.ts` | 10 | 2 / 1 | How long a Genius request must take before its loading note appears. |
| `geniusLyricsSearch.ts` | 70 | 6 / 2 | Genius's role in Search's Lyrics section (ticket #1097). |
| `geniusProxy.ts` | 67 | 5 / 0 | Genius through Wave's sync service (docs/spec.md, "Genius About"). |
| `geniusReply.ts` | 13 | internal | Reading Genius's API replies, shared by its song and referents requests. |
| `geniusTranslation.ts` | 134 | 5 / 0 | Genius's text in the app's language (docs/spec.md, "Genius About" and "Genius annotations"). |
| `homeFollow.ts` | 129 | 1 / 0 | The last usable Home answer on this phone, including the artists needed to draw its cards. |
| `homeRecap.ts` | 47 | 4 / 2 | The last discovered periods, available before a new session's history read. |
| `proxyParams.ts` | 14 | internal | The query check the sync service's fixed proxy routes share (`geniusProxy.ts`, `ticketmasterProxy.ts`). |
| `recap.ts` | 523 | 27 / 11 | Recaps: a Wrapped-style look back at one calendar period of listening, in the phone's local time, from counted plays (see `isCountedPlay`). |
| `recapMusic.ts` | 48 | 2 / 1 | A Recap's music: the song it plays in the background while its stories show, without interrupting what was already playing (docs/spec.md, Recap). |
| `recognition.ts` | 195 | 5 / 7 | Resolves a recognized song into the same songs playlists and playback already use. |
| `recognize.ts` | 487 | 8 / 11 | Recognize: naming a song Wave hears. The native side captures the audio and asks Shazam; Core decides when to ask and what the session's answer is. |
| `recognizeEntry.ts` | 11 | 1 / 0 | Capture requests reuse an open card; notification matches replace it in the foreground. |
| `recognizeLog.ts` | 58 | 1 / 1 | Recognize's one app log line per session (docs/spec.md, "Recognize"). |
| `recognizeTile.ts` | 154 | 4 / 2 | A notification from a tile session, which has no card to show its end on. |
| `ticketmasterProxy.ts` | 68 | 4 / 0 | Ticketmaster through Wave's sync service (docs/spec.md, "Followed artists"). |

## 2. Services and logic under `apps/mobile/src`

### Size and dependencies

`apps/mobile/src` has about 808 source files without tests (300 `.tsx`, 508 `.ts`), about
116,000 lines. A script walked every file's imports. "Direct" counts what the file itself
imports. "Transitively free" means the file and everything it reaches import only `@wave/core`,
`effect`, Node built-ins and each other.

Files that import each package directly:

| Package | Files |
| --- | ---: |
| `@wave/core` | 442 |
| `react-native` | 252 |
| `react` | 239 |
| `effect` | 158 |
| `@tabler/icons-react-native` | 76 |
| `drizzle-orm` | 59 |
| `react-native-reanimated` | 55 |
| `expo-router` | 53 |
| `react-native-worklets` | 26 |
| `react-native-safe-area-context`, `react-native-gesture-handler`, `expo-haptics`, `expo-sqlite` | 21 each |
| `expo` (native module access) | 14 |
| `@legendapp/list` | 8 |
| `@shopify/react-native-skia`, `react-native-svg`, `uniwind` | 7 each |
| `expo-image`, `expo-constants` | 6 each |
| `expo-status-bar`, `expo-updates` | 3 each |
| `expo-linking`, `react-native-screens`, `expo-background-task`, `expo-task-manager` | 1 each |

Per directory (files and lines without tests):

| Directory | Files | Lines | Free by direct imports | Transitively free | Lines transitively free |
| --- | ---: | ---: | ---: | ---: | ---: |
| `app` (routes) | 82 | 5,266 | 48 | 1 | 5 |
| `auto` | 4 | 639 | 4 | 1 | 123 |
| `catalog` | 36 | 3,856 | 6 | 4 | 156 |
| `chrome` | 8 | 596 | 0 | 0 | 0 |
| `components` | 18 | 1,928 | 1 | 1 | 82 |
| `dev`, `glass`, `localisation`, `theme` | 7 | 506 | 1 | 0 | 0 |
| `home` | 57 | 5,044 | 38 | 21 | 1,169 |
| `lib` | 34 | 2,753 | 20 | 18 | 1,437 |
| `library` | 197 | 36,292 | 67 | 31 | 3,916 |
| `log` | 5 | 509 | 3 | 2 | 126 |
| `motion` | 12 | 688 | 6 | 5 | 224 |
| `native` | 15 | 1,814 | 2 | 2 | 73 |
| `nowPlaying` | 44 | 7,797 | 13 | 10 | 848 |
| `overlay` | 20 | 1,833 | 3 | 2 | 145 |
| `perf` | 4 | 1,506 | 2 | 2 | 1,127 |
| `playback` | 46 | 8,877 | 36 | 21 | 2,515 |
| `preview` | 5 | 988 | 2 | 2 | 260 |
| `recognize` | 10 | 1,135 | 6 | 4 | 580 |
| `search` | 19 | 2,517 | 5 | 4 | 626 |
| `selection` | 5 | 502 | 2 | 2 | 66 |
| `settings` | 72 | 6,557 | 28 | 2 | 37 |
| `share` | 16 | 2,111 | 3 | 1 | 39 |
| `songs` | 7 | 1,093 | 4 | 3 | 231 |
| `spotify` | 4 | 171 | 4 | 1 | 12 |
| `stats` | 16 | 2,838 | 7 | 3 | 235 |
| `sync` | 16 | 1,521 | 8 | 3 | 315 |
| `updates` | 10 | 1,523 | 4 | 4 | 749 |
| `ytmusic` | 38 | 6,794 | 20 | 12 | 795 |
| `services.ts` | 1 | 102 | 1 | 0 | 0 |
| **Total** | **808** | **about 116,000** | **344** | **162** | **about 15,900** |

The gap between the two "free" columns is the finding. 344 files import no platform package
themselves, but most of them reach one through a neighbour: a store that reads the database,
a setting kept in `expo-sqlite/kv-store`, or `@/native`.

### Effect services

The app runs one `ManagedRuntime` (`src/library/runtime.ts`, 210 lines). It builds `appLayer`
from nine `Context.Service` classes and four `Layer.effectDiscard` layers. `src/services.ts:1-102`
starts the long-lived pieces for the app or for a headless start by Android Auto.

| Service | File | Lines | What the interface is | What the implementation leans on |
| --- | --- | ---: | --- | --- |
| `LibraryStore` | `src/library/LibraryStore.ts:655` | 2,578 | Every read and write of the Library database, as Effects | `openDatabaseSync` from `expo-sqlite` and drizzle's expo driver and migrator (`:160-166`, `:1722-1729`). No React Native import, directly or transitively |
| `NativeScanner` | `src/library/NativeScanner.ts:45` | 141 | `hasAllFilesAccess`, `defaultMusicFolder`, `pickFolder`, `scan` as a `Stream` of progress, missing, batch and complete events | `WaveNative` (`startScan`, `cancelScan`, five scan events, `pickFolder`, `getDefaultMusicFolder`, `hasAllFilesAccess`) |
| `Player` | `src/playback/Player.ts:60` | 250 | The native player: `applySync`, modes, gains, saved queue, transport, sleep timer, state and event streams | `WavePlayer` (Media3 service) |
| `Queue` | `src/playback/Queue.ts:136` | 1,066 | Core's queue engine wired to `Player` and the store | Direct imports are Core and Effect. It reaches drizzle, expo-sqlite, React Native and uniwind through the stores and settings it reads |
| `WaveSync` | `src/sync/WaveSync.ts:34` | 51 | `start`, `changed`, `played` | `waveSyncLive.ts` uses `AppState` from React Native and `WaveAccount` |
| `Stats` | `src/stats/Stats.ts:69` | 141 | Stats reads | The store |
| `Auto` | `src/auto/Auto.ts:66` | 431 | Android Auto's browse tree and commands | `WavePlayer`'s Auto calls. Later |
| `YtMusic` | `src/ytmusic/YtMusic.ts:72` | 235 | The YT Music client | `WaveYtMusic`. Later |
| `Spotify` | `src/spotify/Spotify.ts:17` | 62 | The Spotify account | `WaveSpotify`. Later |
| `PlaybackPersistence` (layer) | `src/playback/PlaybackPersistence.ts:36` | 150 | Saves and restores the queue and position | Imports `react-native` (`AppState`) directly |
| `PlayHistory` (layer) | `src/playback/PlayHistory.ts:130` | 275 | Records play events through Core's classifier | Imports `react-native` directly, and `expo-sqlite/kv-store` |
| `MagicQueue` (layer) | `src/playback/MagicQueue.ts:501` | 846 | Queue continuation from radios | `expo-sqlite/kv-store`, React. Later |
| `TasteProfile` (layer) | `src/playback/TasteProfile.ts:71` | 97 | Derives the taste profile | The store. Later |

Related orchestration that isn't a service class: `src/library/LibraryScan.ts` (501 lines,
imports only Core and Effect directly) drives a scan from `NativeScanner` through Core's
reconciliation into the store, and `src/sync/syncCycle.ts` (268 lines) runs one push and pull.

### What could move as it is

These import no platform package, alone or through what they import, by the script's count.
Each still needs a check that it carries no phone assumption in its logic.

- **The database layer** (see section 4): `src/library/db/`, 64 modules. It depends on
  drizzle-orm and Core only. `db/database.ts` types the handle as
  `BaseSQLiteDatabase<"sync", unknown, typeof schema>`, with the comment "on the phone
  (expo-sqlite) or in tests (sql.js)", and `db/testDatabase.ts` (611 lines) runs the real
  schema and migrations on sql.js under Node. The API is synchronous, so a desktop driver has
  to be synchronous too or the store's calls change.
- **The sync cycle**: `src/sync/syncCycle.ts` imports Core and `library/db` only. It takes a
  `SyncTransport` (`:28-29`) and `SyncPreferences` (`:38`) as inputs.
- **Generic helpers in `src/lib`** (18 files, 1,437 lines): `externalStore`, `lazyService`,
  `serialWork`, `settledWork`, `oneAtATime`, `sharedRead`, `snapshotRead`, `sourceRead`,
  `startupWork`, `versionedCache`, `timingSession` and others.
- **Playback logic** (21 files, 2,515 lines): `queueTracks.ts` (415), `tasteDerivation.ts` (333),
  `playbackStores`, `queueSaves`, `songGains`, `playingIds`, `liveTaste` and others.
- **Library logic** (31 files, 3,916 lines): `libraryChanges`, `scanChanges`, `genreOrder`,
  `startupJobs`, `lyricsSearchIndexer`, `systemPath` and others, besides `db/migrations.ts`.
- **Row and list models**: `search/rows.ts` (403), `songs/songListModel.ts`,
  `songs/songListSources.ts`, `songs/songRowState.ts`.
- **Runners**: `updates/updateRunner.ts` (484), `updates/whatsNewRunner.ts`,
  `sync/firstRunRunner.ts`, `sync/songLinksRunner.ts`.

### What leans on the platform, and on what

| Dependency | Where | What it is used for |
| --- | --- | --- |
| Expo native modules (`requireNativeModule` from `expo`) | 13 wrappers: `src/native/*.ts` and `src/glass/waveGlass.ts`. 68 files call a module | Scan, playback, account, files, tags, artwork, platform settings (section 3) |
| `expo-sqlite` (database) | `src/library/LibraryStore.ts:166`, `:1722` | Opening the one Library connection |
| `expo-sqlite/kv-store` | 20 files. `src/lib/persistedSetting.ts:2` is the main one; also `settings/theme.ts`, `settings/tabBar.ts`, `settings/bestQuality.ts`, `playback/PlayHistory.ts`, `playback/MagicQueue.ts`, `playback/savedYtTracks.ts`, `nowPlaying/geniusStorage.ts`, `updates/versionHistory.ts`, `sync/signInInvitation.tsx` and others | Settings and small caches, read synchronously |
| `AppState` from `react-native` | 30 files import it. In services: `library/runtime.ts`, `sync/waveSyncLive.ts:78`, `:118`, `playback/PlaybackPersistence.ts`, `playback/PlayHistory.ts` | Foreground and background: rescan on return, pull after five minutes away, save on leaving, `PRAGMA optimize` on leaving |
| `expo-router` | 53 files, including non-UI ones such as `src/sync/openWaveAccount.ts:1` | Navigation, also called from logic through the `router` singleton |
| `expo-updates`, `expo-constants` | 3 and 6 files; `app.config.ts:92` (`syncUrl`), `:106` (updates URL) | Over-the-air updates, build constants, the sync service's address |
| `expo-background-task`, `expo-task-manager` | 1 file each | The followed-artists check in the background. Later |
| `expo-haptics` | 21 files | Touch feedback |
| `PermissionsAndroid`, `ToastAndroid`, `BackHandler`, `Linking`, `Share` from `react-native` | 3, 1, 10 (by use), 5 and 2 files | Android permissions, toasts, Back, links, the share sheet |

Two process assumptions sit in the services and aren't visible in the imports:

- The player outlives JS. The Media3 service keeps playing, enforces the sleep timer, fades and
  resumes a saved queue while the JS runtime is suspended or dead. `saveQueue`, `savedQueue`,
  `savedQueueSource` and `takeResumed` (`src/native/wavePlayer.ts`) exist for that split, and
  `startServices("headless")` (`src/services.ts`) exists because Android Auto can start the
  runtime without the UI.
- JS never sees the session token. `WaveAccount.request` sends pushes and pulls from native
  code (`src/native/waveAccount.ts:46-56`).

## 3. The native module surface

Native code lives in two local Expo modules, both Android only
(`apps/mobile/modules/*/expo-module.config.json`): `modules/wave-native` with 12 module
classes, and `modules/wave-glass` with one module and four views. Together they hold 28,775
lines of Kotlin in `src/main` and 20,021 in `src/test`. The paths `apps/mobile/wave-native` and
`apps/mobile/wave-glass` don't exist; the modules are under `apps/mobile/modules/`.

`apps/mobile/plugins/` holds Expo config plugins (app languages, version, ART profiles, Gradle
properties, Hermes flags, launch splash, launcher icons, native text, share shortcut, update
signing). They shape the Android build and expose nothing to JS at runtime, so a desktop
reimplements none of them. `plugins/nativeText.ts` matters indirectly: it writes Core's
catalogue strings into Android resources for the native side.

| Module (JS name) | Kotlin definition | Functions | Events | JS wrapper | v1 |
| --- | --- | ---: | ---: | --- | --- |
| `WaveNative` | `wavenative/WaveNativeModule.kt` (936 lines) | 47 | 9 | `src/native/waveNative.ts` | Partly: 12 functions, 7 events |
| `WavePlayer` | `wavenative/player/WavePlayerModule.kt` (700) | 29 | 9 | `src/native/wavePlayer.ts` | Partly: 17 functions, 6 events |
| `WaveAccount` | `wavenative/account/WaveAccountModule.kt` (72) | 6 | 1 | `src/native/waveAccount.ts` | All |
| `WaveAppLog` | `wavenative/log/AppLogModule.kt` (172) | 14 | 3 | `src/native/waveAppLog.ts` | Support |
| `WaveLibraryLookup` | `wavenative/lookup/LibraryLookupModule.kt` (53) | 4 | 1 | `src/native/waveLibraryLookup.ts` | Later |
| `WaveSelfInstall` | `wavenative/selfinstall/SelfInstallModule.kt` (70) | 8 | 3 | `src/native/waveSelfInstall.ts` | Android only |
| `WaveShare` | `wavenative/share/ShareModule.kt` (180) | 8 | 0 | `src/native/waveShare.ts` | Later |
| `WaveRecognize` | `wavenative/recognize/RecognizeModule.kt` (246) | 15 | 6 | `src/native/waveRecognize.ts` | Later |
| `WaveYtMusic` | `wavenative/yt/YtMusicModule.kt` (286) | 29 | 1 | `src/native/waveYtMusic.ts` | Later |
| `WaveYtDownloads` | `wavenative/yt/YtDownloadModule.kt` (57) | 3 | 0 | `src/native/waveYtDownloads.ts` | Later |
| `WaveSoulseek` | `wavenative/soulseek/SoulseekModule.kt` (139) | 20 | 2 | `src/native/waveSoulseek.ts` | Later |
| `WaveSpotify` | `wavenative/spotify/SpotifyModule.kt` (163) | 14 | 1 | `src/native/waveSpotify.ts` | Later |
| `WaveGlass` | `waveglass/WaveGlassModule.kt` (141) | 4 | 1 | `src/glass/waveGlass.ts` | UI effect (section 6) |
| **Total** | | **201** | **37** | | **35 functions, 14 events** |

Function counts are `Function(` and `AsyncFunction(` definitions in the Kotlin files. The v1
marks are mine, read against the v1 feature list. Kotlin behind each area, by package under
`modules/wave-native/android/src/main/java/expo/modules/wavenative/`: `player` 5,328 lines,
`yt` 5,444, `download` 2,687, `recognize` 2,234, `tags` 1,635, `log` 1,481, `soulseek` 1,302,
`spotify` 1,237, `normalize` 950, `artwork` 697, `selfinstall` 624, `share` 497, `account` 486,
`launcher` 342, `scan` 327, `lookup` 303, `playlists` 281, `net` 244, `launch` 217,
`locale` 177, `files` 97, `lyrics` 89.

Third-party libraries the native side uses (`modules/wave-native/android/build.gradle:23-53`):
`net.jthink:jaudiotagger:3.0.1` for tags, `androidx.palette` for artwork colours,
`androidx.media3` ExoPlayer and session 1.11.1 for playback, `androidx.car.app` for Auto,
`innertubex` and Ktor for YT Music, `androidx.credentials` and `googleid` for Google sign-in.

### Scan and tags (`WaveNative`)

| Function or event | What it does | Mark |
| --- | --- | --- |
| `startScan(scanId, roots, excluded, knownPaths, knownSizes, knownModifiedAt)` | Walks the roots minus exclusions. Skips files whose size and modification time match the known lists, so a scan is incremental | v1 scan |
| `cancelScan(scanId)` | Cancels the running scan | v1 scan |
| `onScanProgress` | Phase (`discovering`, `reading`) and counts found, read, unchanged | v1 scan |
| `onScanMissing` | Known files the scan didn't find, once, before the first batch | v1 scan |
| `onScanBatch` | Tracks as `NativeScannedTrack` and artwork first seen in the batch | v1 scan, tags, artwork |
| `onScanComplete`, `onScanError` | Totals, whether cancelled, duration; or a message | v1 scan |
| `writeLyricsAndGenre(path, lyrics, genre, trackNumber, discNumber, year, advisory)` | Writes found lyrics and tags into the file, or a sidecar `.lrc` for a format it can't tag. Answers the file read again | Later (Fix Song's online lookups) |
| `writeOriginalDate(path, date)` | Fills the original-date tag when the file has none | Later (release lookup) |
| `replaceOriginalDate(path, date)` | Writes or clears a date the owner typed | Later, unless typed release dates ship in v1 (they sync) |

`NativeScannedTrack` (`src/native/waveNative.ts:17-48`) is the contract a desktop scanner has to
fill: `path`, `sizeBytes`, `modifiedAt`, raw `title`, `artist`, `artists[]`, `album`,
`albumArtist`, `albumArtists[]`, `genre`, `genres[]`, `releaseDate`, `year`, `trackNumber`,
`discNumber`, `compilation`, `durationMs`, `sampleRate`, `bitrateKbps`, `artworkHash`,
`hasLyrics`, `advisory` and `loudnessTags` (ReplayGain and R128 as tagged). Tag values are raw;
Core's `library.ts` normalises them. `NativeArtwork` (`:61-66`) carries `hash`, `path`,
`thumbPath` and a palette of seven signed ARGB ints in Android Palette's roles (dominant,
vibrant, dark and light vibrant, muted, dark and light muted). The spec's "Native scanner"
entry (`docs/spec.md`, Modules, item 3) adds: batches of 100 files, artwork hashed and stored
once per unique image as an original, a 300 px thumbnail and a 640 px medium cover.

### Playback and queue (`WavePlayer`)

| Function or event | What it does | Mark |
| --- | --- | --- |
| `play()`, `pause(forSearch)`, `seekTo(positionMs, source)` | Transport | v1 playback |
| `getState()` | `NativePlayerState`: status, playing, position, duration, index, item, error | v1 playback |
| `setPositionReporting(requested)` | 500 ms position reports while a consumer asks | v1 playback |
| `onPlaybackState`, `onPosition`, `onItemTransition`, `onSeek`, `onPlayerError` | State changes, positions, song changes with a reason (`auto`, `repeat`, `seek`, `playlist`, `sync`, `crossfade`), jumps, failures | v1 playback |
| `applySync(steps, items, cause)` | Edits the player's item list per Core's `planPlayerSync` (`clear`, `replace`, `seek`, `edit`). `items` holds only keys new to the player | v1 queue |
| `getItemIds()` | The keys the player holds and the current one | v1 queue |
| `setItemArtwork(updates)` | New artwork for loaded items | v1 media session |
| `setRepeatMode(mode)`, `setModes(shuffle, repeat, starred)` | Repeat, and what the media notification's shuffle and Favorite buttons show | v1 queue, media session |
| `saveQueue(queue, metadata, index, source)`, `savedQueue()`, `savedQueueSource()`, `takeResumed()` | The queue kept in the player's process and on disk for a JS restart or a cold start | v1 queue. Exists because the player outlives JS |
| `setSleepTimer(type, endsAt)`, `cancelSleepTimer()`, `getSleepTimer()`, `onSleepTimer` | The sleep timer, enforced in the playback service | v1 playback |
| `setCrossfadeDuration(durationMs)`, `onCrossfade` | Crossfade overlap; the fading song went silent | v1 only if Crossfade ships |
| `setNormalizeVolume(on)`, `setTypicalGain(gainDb)`, `setSongGains(updates)` | Normalize Volume gains | v1 only if Normalize Volume ships |
| `setStreamBuffer(aheadMs)`, `setSearchingAfter(key)` | Streamed songs | Later (YT Music) |
| `setNotificationAccent(light, dark)` | Colours of Android's media notification | Android only |
| `attachAuto()`, `respondAuto(id, json)`, `failAuto(id, message)`, `getAutoLyrics()`, `setAutoLyricsText(itemId, text)`, `onAutoRequest`, `onAutoLyrics` | Android Auto | Later |

`PlayerItem` (`src/native/wavePlayer.ts:15-35`) is what JS hands the player: the queue entry
key as `id`, `path` (a file path, or `yt:<videoId>` for a stream), `title`, `artist`, `album`,
`artworkPath`, and an optional gain. JS owns the order and pushes a window of at most 100
items (Core's `playerWindow.ts`); the player plays it gaplessly. The media session
(notification, lock screen, Bluetooth and headset buttons, audio focus, becoming noisy) comes
from Media3's `MediaSessionService` and has no JS functions of its own: a desktop gets none of
it for free (`docs/spec.md`, Modules, item 2).

### Lyrics files, files and folders (`WaveNative`)

| Function | What it does | Mark |
| --- | --- | --- |
| `readLyrics(path)` | Unparsed lyrics from the tags and from a sidecar `.lrc` (`NativeLyrics`). Core's `pickLyrics` chooses | v1 lyrics files |
| `deleteFiles(paths, scanWith)` | Deletes audio files and their `.lrc`, one outcome per path (`deleted`, `missing`, `denied`, `readOnly`, `failed`). Also tells MediaStore | v1 files (without the MediaStore part) |
| `getDefaultMusicFolder()` | Absolute path of the shared `Music` folder | v1 scan |
| `pickFolder()` | System folder picker; answers an absolute path, `cancelled` or `unsupported` (a folder with no file path) | v1 scan |
| `hasAllFilesAccess()`, `requestAllFilesAccess()` | Android's `MANAGE_EXTERNAL_STORAGE` | Android only |
| `readAudioLengths(paths)` | Decoded length of each file, to prove a download is whole | Later (downloads) |
| `downloadFilledIn(path)` | Hands a finished download to Android's media scanner | Later, Android only |
| `pickPlaylistFiles()` | File picker for M3U playlists; answers name, path and text | Later (imports), or v1 if M3U import counts as playlists |
| `pickStatFiles()` | File picker for BlackPlayer stats | Later |

### Artwork and images (`WaveNative`)

| Function | What it does | Mark |
| --- | --- | --- |
| (scan) `onScanBatch.artwork` | Embedded artwork extracted, hashed, resized, with a palette | v1 artwork |
| `backfillMediumCover()` | Makes one missing 640 px cover per call from cached artwork | v1 artwork (a new scanner can make all sizes at once) |
| `pickPlaylistPhoto()` | Android's photo picker; keeps the photo upright as the image's original | v1 playlists |
| `cropPlaylistImage(path, square)` | Saves a square of the original as the playlist image and thumbnail | v1 playlists |
| `deletePlaylistImages(paths)` | Deletes playlist images Wave saved | v1 playlists |
| `saveArtistPhoto(artistKey, thumbUrl, largeUrl)`, `clearArtistPhotos()` | Downloads an artist photo in two sizes | Later (photos come from online sources) |

Artwork also reaches the UI through an Android content provider that isn't a module function:
`src/catalog/artworkUri.ts:40-59` builds `content://dev.leoperez.wave.artwork/[thumbnail|medium/]<hash>`
for sizes derived from embedded artwork, and `modules/wave-native/.../artwork/ArtworkUris.kt`
serves them. A desktop needs another way to address sized artwork.

### Wave account (`WaveAccount`)

| Function or event | What it does | Mark |
| --- | --- | --- |
| `session()` | The session's state | v1 sync |
| `signIn(serviceUrl, webClientId)` | Android's Google account picker, then `POST /v1/session` | v1 sync, with another way to get a Google ID token |
| `signOut()`, `signOutEverywhere()` | `DELETE /v1/session`, `DELETE /v1/sessions` | v1 sync |
| `deleteAccount(webClientId)` | A fresh Google ID token, then `DELETE /v1/account` | v1 sync |
| `request(method, path, body)` | Sends `POST /v1/push` or `GET /v1/pull?since=…` with the session; any other route is refused | v1 sync |
| `onSessionChanged` | Signed in, signed out, deleted, or ended by a 401 | v1 sync |

### Normalize Volume measurement (`WaveNative`)

`measureAudioLoudness(path)`, `cancelAudioMeasurement()`, `setLibraryToMeasure(ids, paths, sizes, modifiedAt)`,
`libraryMeasurements(limit)`, `forgetLibraryMeasurements(seq)` and `onLibraryMeasured`. They
decode a file and measure integrated loudness (ITU-R BS.1770) and sample peak, one file at a
time, or in a job that runs while the phone charges. v1 only if Normalize Volume ships.

### Platform and settings (`WaveNative`)

| Function or event | What it does | Mark |
| --- | --- | --- |
| `connectivity()`, `onConnectivityChanged` | Online, and on mobile data or Wi-Fi | v1 (sync and online checks); "mobile data" has no desktop meaning |
| `preferredLanguages()`, `onPreferredLanguagesChanged` | The phone's languages as BCP 47 tags | v1 (language) |
| `setAppearance(appearance)`, `setNavigationBarScheme(dark)`, `setLaunchTheme(theme)`, `hasLaunchTheme()` | Android night mode for Wave, navigation bar buttons, the splash's theme | Android only |
| `setLauncherIcon(alias, aliases)`, `setRecentsIcon(alias)`, `appliedLauncherAlias()` | Launcher icon choice | Android only |
| `readClipboardText()`, `writeClipboardText(label, text)` | Clipboard | Later (link import, sharing) |
| `takeSharedText()`, `onShareReceived` | Text shared to Wave from another app | Later |
| `songLinkHandling()`, `openLinkSettings()`, `songLinkOpeners(links)`, `openAppLinkSettings(packageName)` | Android's verified links | Later, Android only |
| `phoneCountry()`, `showCountries(language)`, `showNotificationsEnabled()`, `openShowNotificationSettings()`, `postShowNotification(…)` | Followed artists' shows | Later |

### Support modules

- **`WaveAppLog`** (14 functions, 3 events): `append`, `appendNow`, `read`, `dropHead`,
  `device`, `share`, `saveToDownloads`, `setScreen`, `crash`, `reportHermesHeap`,
  `timingFrameIntervalMs`, `startTimingFrames`, `stopTimingFrames`, `takeTimingHitches`;
  events `timingFrames`, `hermesHeapWanted`, `memoryWarning`. A v1 desktop needs a log file
  (the first four), not the frame timing or Hermes parts.
- **`WaveSelfInstall`** (8 functions, 3 events): `installAccess`, `networkIsMetered`,
  `installedVersion`, `hasApk`, `checkApkMetadata`, `downloadApk`, `openPermissionScreen`,
  `install`; events `onApkDownloadProgress`, `onInstallRefused`, `onInstallAbandoned`. APK
  self-update. A desktop release needs its own updater; none of this carries over.
- **`WaveLibraryLookup`** (4 functions, 1 event): `start`, `progress`, `end`, `dismissSummary`,
  `onCancel`. A progress notification for Fix Songs on the whole Library. Later.
- **`WaveGlass`** (4 functions, 1 event, 4 views): `startFrameStats`, `stopFrameStats`,
  `perfGlassProbe`, `animatorDurationScale`, `onFrameStats`; views `WaveGlass` (blur and
  refraction over a backdrop), `WaveCover`, `WaveUnderline`, `WaveFadeEdges`. See section 6.

### Later features

| Module | Functions and events |
| --- | --- |
| `WaveYtMusic` (29, 1) | `setEnabled`, `isEnabled`, `startNetworkMeter`, `takeNetworkUse`, `schedulePreDownload`, `cachedVideos`, `searchVideos`, `searchSongs`, `searchArtists`, `searchAlbums`, `artist`, `chartArtists`, `playlist`, `playlistMore`, `libraryPlaylists`, `ownPlaylist`, `createPlaylist`, `like`, `editPlaylist`, `songRadio`, `artistRadio`, `startedRadio`, `radioMore`, `related`, `cacheArtwork`, `session`, `checkSession`, `signIn`, `signOut`; `onSessionChanged` |
| `WaveYtDownloads` (3, 0) | `album`, `watchSong`, `lyrics` |
| `WaveSoulseek` (20, 2) | `enqueueJob`, `enqueueJobs`, `jobsSnapshot`, `jobsChangedSince`, `forgetCompletedJob`, `resumeJobs`, `claimDecision`, `renewDecision`, `submitDecision`, `refreshDownloadPolicy`, `pauseYoutube`, `youtubePause`, `showDownloadRun`, `cancelJob`, `moveQueuedJobs`, `session`, `turnOn`, `turnOff`, `followWaveAccount`, `search`; `onJobsChanged`, `onSessionChanged`. Despite the name it holds the download journal for YouTube and Soulseek jobs |
| `WaveSpotify` (14, 1) | `session`, `checkSession`, `signIn`, `signOut`, `library`, `likedSongs`, `playlist`, `searchTracks`, `createPlaylist`, `makePlaylistPublic`, `renamePlaylist`, `addToPlaylist`, `removeFromPlaylist`, `movePlaylistEntry`; `onSessionChanged` |
| `WaveRecognize` (15, 6) | `playbackActivity`, `start`, `startDetached`, `cancelStart`, `ask`, `stop`, `takeRequest`, `takeMatchRequest`, `takeTileRequest`, `setCardSession`, `tileListeningEnded`, `tileFinished`, `notifyTileMatch`, `tileMatchSaved`, `notifyTileFailure`; `onRecognizeHeard`, `onRecognizeCaptureFailed`, `onRecognizeMatchRequested`, `onRecognizeRequested`, `onRecognizeTileRequested`, `onRecognizeTileCancelled` |
| `WaveShare` (8, 0) | `writeImage`, `writeStoryImages`, `saveToGallery`, `shareImage`, `shareApps`, `shareToInstagramStory`, `shareStoryImages`, `shareToWhatsApp` |

## 4. The SQLite schema and migrations

### How it is built

- `src/library/db/schema.ts` (1,138 lines) defines 51 tables with drizzle's `sqliteTable`.
- `src/library/db/migrations.ts` (1,622 lines) holds 62 hand-written migrations, `0000_library`
  to `0061_saved_lyrics_search_index`, in the shape drizzle-kit generates for Expo
  (`{ journal, migrations }`, `:1465`). The file has no imports. `LibraryStore.ts:1727` applies
  them with `drizzle-orm/expo-sqlite/migrator`; `db/testDatabase.ts` applies the same list on
  sql.js. The file's header says a shipped migration is never edited.
- `src/library/db/connection.ts` sets the connection up through a driver-neutral `exec`: WAL,
  `synchronous = NORMAL`, foreign keys on, an 8 MiB cache, 64 MiB of memory-mapped reads. Its
  comments are tuned for "one long-lived connection on a phone".
- A second store sits beside the database: `expo-sqlite/kv-store`, a synchronous key-value
  store. Settings (`src/lib/persistedSetting.ts`) and small caches live there, not in a table.
  A desktop needs an equivalent, and the synced preferences are read from it (section 5).

### Tables

Line numbers are in `schema.ts`.

| Area | Tables |
| --- | --- |
| Library | `artists`:23, `genres`:39, `folders`:50, `artwork`:68, `albums`:75, `tracks`:104, `track_artists`:221, `deleted_track_artists`:245, `album_artists`:265, `artist_photos`:287 |
| Scanning | `scan_roots`:322, `excluded_folders`:332, `skipped_files`:342, `file_deletions`:974 |
| Playback | `playback_state`:349 (queue, index, metadata, position) |
| Search | `recent_searches`:362, `lyrics_search_index`:887, `lyrics_search_words`:895, `saved_lyrics_search_index`:832, `saved_lyrics_search_words`:839 |
| Playlists and favorites | `playlists`:405, `playlist_items`:478, `playlist_revisions`:518, `playlist_recommendation_feedback`:525, `favorites`:546, `pending_favorites`:807 |
| Play history | `play_events`:659, `play_totals`:751, `streamed_totals`:783 |
| Sync | `phone`:371, `preference_changes`:567, `account_songs`:581, `sync_pending`:604, `sync_removals`:629, `sync_state`:643 |
| Lyrics | `saved_lyrics`:822, `lyrics_misses`:878 |
| Genre order | `genre_order`:988, `genre_order_revisions`:1078 |
| YT Music and recommendations (later) | `yt_artists`:306, `streamed_songs`:917, `streamed_genres`:1134, `candidate_songs`:932, `candidate_radios`:949, `no_better_copies`:860 |
| Follows (later) | `follows`:1087, `follow_release_cache`:1097, `hidden_follow_releases`:1105, `dismissed_follow_suggestions`:1114, `follow_show_cache`:1120, `notified_follow_shows`:1128 |

### How a Track is identified

- **On one device: by its file path.** `tracks.path` is unique and the schema comment calls it
  "the track's identity on this phone" (`schema.ts:108-114`). `tracks.id` is an autoincrement
  integer that other tables reference. A moved or renamed file keeps its row through Core's
  `scanReconcile.ts`, which matches on size, duration, title and artist.
- **Across devices: by recording key.** `tracks.recording_key` (`schema.ts:115-120`) is Core's
  `recordingKey`: album title and album artist, normalised title, disc and track number, with
  length within three seconds breaking ties (`docs/spec.md`, "Wave account and sync").
- **A Track can have no file.** `path` is nullable: null marks a missing song, one the account
  has and this device has no file for. `db/tracks.ts` has `hasFile` and `withFile` for the
  queries that need files.
- **Incremental scans compare** `path`, `size_bytes` and `modified_at`.
- `tracks.video_id` holds a YouTube video id for a downloaded song.

### What is Android-specific

- **No content URIs and no MediaStore ids in any column.** The app holds
  `MANAGE_EXTERNAL_STORAGE` and works with absolute file paths. `content://` appears in one
  place in the app, the artwork provider address (`src/catalog/artworkUri.ts:47`, `:59`), and
  those addresses can reach image components but aren't the stored identity.
- **Columns that hold absolute paths**: `tracks.path`, `folders.path`, `artwork.path` and
  `thumb_path`, `artist_photos.path` and `thumb_path`, `scan_roots.path`,
  `excluded_folders.path`, `skipped_files.path`, `file_deletions.path`, `playlists.image_path`,
  `image_thumb_path` and `image_original_path`, and `genre_order.path`. On the phone they
  look like `/storage/emulated/0/Music/…` (`packages/core/src/library.ts:28`). The schema
  doesn't constrain the shape.
- **Path handling outside the schema assumes `/`.** `artworkUri.ts:43-45` matches cached
  artwork with a regular expression on `/…/artwork/<hash>`; Core's `scanRoots.ts:89` labels a
  root from `/storage/emulated/0/…`; Core's `fileUri.ts` builds `file://${path}`; Core's
  `m3u.ts` matches entries case-insensitively "as Android's storage is" (`docs/spec.md`,
  Modules, M3U import) and does read Windows separators in playlist files. Windows paths
  (drive letters, backslashes) and a case-sensitive Linux filesystem are both untested here.
- **The default scan root** comes from `WaveNative.getDefaultMusicFolder()`
  (`src/library/LibraryScan.ts:426`), and migration `0001_default_scan_root` adds
  `scan_roots.is_default`.
- **The install's id is called a phone id.** The `phone` table holds one row with `phone_id`,
  32 random hex digits made in SQL by migration `0018_sync_identity`
  (`migrations.ts:391`: `lower(hex(randomblob(16)))`). Every synced table has a `phone_id`
  column (`schema.ts:389-394`). A desktop install running the same migrations gets its own id
  the same way; only the name says phone.
- **`play_events.source`** is an enum of `phone` and `auto` (`schema.ts:659` onward), and
  `imported_from` allows `blackplayer`.

## 5. The sync client and `apps/sync`

### The parts

| Part | Where | Size | Depends on |
| --- | --- | ---: | --- |
| Wire format, merge rules, triggers | Core: `sync.ts`, `syncWire.ts`, `syncPlan.ts`, `syncTriggers.ts`, `syncedBuckets.ts`, `orderKey.ts`, `waveAccount.ts` | see section 1 | Nothing |
| What the store keeps for sync | `src/library/db/sync.ts` (295 lines), `db/syncRows.ts` (1,357), `db/missingSongs.ts` | | drizzle, Core |
| One push and pull | `src/sync/syncCycle.ts` (268) | | Core, `library/db` |
| The service that schedules them | `src/sync/WaveSync.ts` (51), `waveSyncLive.ts` (133), `startSync.ts` (99) | | Effect, `AppState`, `WaveAccount`, `LibraryStore` |
| Synced preferences | `src/sync/syncedPreferences.ts` (40), `src/lib/persistedSetting.ts` | | `expo-sqlite/kv-store` |
| Sign-in UI | `WaveSignInButton.tsx`, `signInInvitation.tsx`, `FirstRunCard.tsx`, `bringYourMusic.tsx`, `songLinks.tsx` | 492 | React Native |
| Session and transport | `WaveAccount` native module (`wavenative/account`, 486 lines of Kotlin) | | Android Credential Manager, no-backup storage |
| The service | `apps/sync/src`: `worker.ts` (124), `service.ts` (741), `store.ts` (244), `tables.ts` (211), `migrations.ts` (302), `google.ts` (135), `limits.ts` (98), `usage.ts` (172), `proxy.ts` (149), `soulseek.ts` (190) | 2,366 | `@libsql/client`, Core |

The service is a Cloudflare Worker in front of one Turso (libSQL) database
(`apps/sync/package.json`). It is deployed by hand and never by CI (`CLAUDE.md`).

### What is sent

Ten tables go over the wire, defined once in Core (`syncWire.ts:147-221`) and read by both
sides: the Worker builds its `SYNC_TABLES` from Core's `SYNC_FIELDS` (`apps/sync/src/tables.ts:83-89`).

| Wire table | Row id | Fields |
| --- | --- | --- |
| `songs` | Recording key | `title`, `credit`, `album`, `albumArtist`, `discNumber`, `trackNumber`, `durationMs`, `releaseDate`, `year`, `genre`, `videoId`, `addedAt` |
| `playlists` | `sync_id` (32 random hex digits) | `name`, `createdAt` |
| `playlistEntries` | `sync_id` | `playlistId`, `orderKey`, `songId` (a recording key) or `ytSong`, `removedAt`, `addedAt` |
| `favorites` | Recording key | `addedAt` |
| `preferences` | The setting's key | `value` (text) |
| `plays` | `sync_id` | `songId`, `startedAt`, `listenedMs`, `durationMs`, `endReason`, `counted`, `contextType`, `contextId`, `source` (`phone` or `auto`), `importedFrom`, `snapshot`, `videoId` |
| `follows` | Normalised artist name | `name`, `level`, `followedAt`, `deezerId`, `ytBrowseId` |
| `hiddenReleases`, `notifiedShows` | Release key, event id | none |
| `dismissedSuggestions` | Normalised artist name | `dismissedAt` |

Every row except a play also carries `changedAt`, `phoneId` and `deleted`
(`apps/sync/src/tables.ts:93-101`). No file path, local id, artwork or audio goes up.
`docs/spec.md` ("Wave account and sync") lists what never syncs: scan roots, excluded folders,
the queue and resume point, recent searches, artwork, caches, the YT Music session and the
download journal.

Routes: `POST /v1/session`, `DELETE /v1/session`, `DELETE /v1/sessions`, `POST /v1/push`,
`GET /v1/pull?since=<cursor>`, `PUT` and `GET /v1/soulseek`, `DELETE /v1/account`, and
proxies for Genius and Ticketmaster. The proxies exist because a provider key is a secret of
the Worker and never ships in an app (`CLAUDE.md`). Limits are in `apps/sync/src/limits.ts`:
100,000 songs, 5,000 playlists, 250,000 playlist entries, 1,000,000 plays, 200 preferences,
a 2 MiB body, 120 requests a minute per session, 100 accounts in all and 10 new ones a day.

### How devices and tracks are identified

- **A device** is its `phone_id` from the local `phone` table (section 4). It travels in each
  row as `phoneId` and has one job: breaking a tie when two changes to a row carry the same
  `changedAt` (`packages/core/src/sync.ts:96`). The service keeps no list of devices. Its
  `sessions` table holds `token_hash`, `account_id`, `created_at` and rate-limit counters, with
  no device column (`apps/sync/src/migrations.ts:27-33`), and an account can hold any number of
  sessions.
- **A track** is its recording key. The app translates local ids to recording keys through the
  store before a push and back after a pull (`src/sync/syncCycle.ts`, `db/syncRows.ts`). A song
  the account has and the device lacks becomes a Track with a null `path` (`account_songs`,
  `db/missingSongs.ts`).
- **Merging** is last change wins per row by `changedAt`, with tombstones (Core's `mergeRows`).
  Plays are append-only by id (`mergePlays`). Playlist order uses fractional `orderKey`s, so
  two devices can add entries without renumbering.
- **Pulls** page by an account change number behind an opaque cursor kept in `sync_state`.

### What assumes a phone

Nothing found assumes a single device: two phones on one account is the designed case, and
the spec's stated purpose is "changing phones without losing the Library". What the code
assumes is that every device is an Android phone running this app.

| Assumption | Where | What it means for a desktop |
| --- | --- | --- |
| Sign-in uses Android's Google account picker | `modules/wave-native/android/build.gradle:51-53` (`androidx.credentials`, `googleid`); `src/native/waveAccount.ts:21-26` | The service only checks that the ID token's audience is Wave's web client id (`apps/sync/src/google.ts:127`). A desktop needs its own way to get a Google ID token for that audience, or the service has to accept another one. Account deletion asks for a fresh ID token too |
| The session token lives in native no-backup storage and JS never holds it | `src/native/waveAccount.ts:11-15`, `:46-56` | A desktop needs its own token store and its own sender for push and pull |
| A play's `source` is `phone` or `auto` | `packages/core/src/playEvents.ts:54`, `syncWire.ts:206`, `schema.ts` `play_events.source` | A desktop play either calls itself `phone` or the wire gains a value. A new value needs a Core change and a Worker change, and phones on an older version drop rows that don't fit (`syncWire.ts:264-267`, `readRow` returns null) |
| Synced preferences describe the phone's UI | `src/sync/syncedPreferences.ts:9-29` registers 21 setting modules, among them `tabBar`, `swipeActions`, `longPressDelay`, `glass`, `bounceAmount`, `nowPlayingButtons`, `theme` | A desktop on the same account receives these and its own changes go back to the phones. Keys are free text, so desktop-only keys are possible within the 200-preference limit |
| Foreground and background drive the schedule | `src/sync/waveSyncLive.ts:78`, `:118`; Core's `syncTriggers.ts` | Push three seconds after a change, pull on open and on coming to the front after five minutes. A desktop app that stays open for days needs a different trigger for pulls |
| Clocks are trusted | `changed_at` is "this phone's clock" (`schema.ts:383-388`); the spec relies on Android setting it from the network | A desktop with a wrong clock wins or loses merges wrongly |
| Missing songs are filled by downloading | Core's `missingSongDownload.ts`; `docs/spec.md` "Missing songs" | A desktop that signs in to a phone's account first sees the phone's songs as Tracks without files. Filling them is a YT Music feature, which is later |
| Wording | "Sign Out on All Phones", `phone_id`, `thisPhoneId`, catalogue strings | Names and UI text only |
| The service address is build config | `apps/mobile/app.config.ts:92` (`syncUrl`) | A desktop build needs the same value from its own config |

## 6. The UI layer

### Size and what it is made of

300 `.tsx` files hold 39,767 lines. They are React Native components throughout; there is no
DOM code and no `Platform.OS` branching to speak of (4 files use `Platform`).

| What | Count | Notes |
| --- | --- | --- |
| Files importing `react-native` | 252 | `View` is imported in 197 files, `Text` in 144, `ScrollView` in 21, `TextInput` in 10, `Pressable` in 5 |
| `className=` (uniwind) | 937 uses in 191 files | |
| `style={…}` | 723 uses in 179 files | Mostly animated styles and measured sizes |
| `StyleSheet.` | 23 uses in 17 files | |
| `useThemeColor(` | 105 uses in 66 files | Colours for props that take no class |
| Reanimated | 55 files; `useSharedValue` 134 uses, `useAnimatedStyle` 70 | |
| Worklets | 26 files import `react-native-worklets`; 72 `"worklet"` directives in 21 files | |
| Gesture Handler 3 | 21 files; `usePanGesture` in 18, `GestureDetector` in 17, `useTapGesture` 3, `usePinchGesture` 1, `useLongPressGesture` 1 | |
| Legend List | 23 lists in 16 files (`@legendapp/list/react-native`, 2 from `/reanimated`) | |
| `FlatList`, `SectionList` | 8 in 5 files | |
| Skia `<Canvas>` | 5 files (7 import Skia) | |
| `react-native-svg` | 7 files | |
| Tabler icons | 76 files | `@tabler/icons-react-native` |
| `expo-image` | 6 files | Artwork and artist images (`src/catalog/Artwork.tsx`, `ArtistImage.tsx`) |
| `expo-haptics` | 46 calls in 21 files | |
| Safe-area insets | 42 uses in 20 files | |
| Window size | 68 uses in 31 files (`useWindowDimensions`, `Dimensions.get`) | Layout measured for a phone in portrait |
| `BackHandler` | 24 uses in 10 files | Android's Back |
| Native glass views | 14 `<Glass…>` uses in 10 files | |

### Navigation

Routes are files under `src/app` for expo-router: 82 files. 53 files import `expo-router` and
3 import `expo-router/ui`.

- `src/app/_layout.tsx` is the root: a `Stack` inside `GestureHandlerRootView` and
  `SafeAreaProvider`, with the Now Playing sheet, overlay host and share layer mounted over
  it. It also starts services, the first scan and sync from `useEffect`s, gated on Android's
  all-files access (`useAllFilesAccess`), so startup orchestration lives in a UI file.
- `src/app/(tabs)/_layout.tsx` builds custom tabs from `expo-router/ui` (`Tabs`, `TabSlot`,
  `TabList`, `TabTrigger`) under a floating glass tab bar and mini player. Which tabs show is
  a setting; Core's `tabBar.ts`, `tabScreens.ts` and `navigation.ts` hold the rules.
- Each Library tab (`albums`, `artists`, `favorites`, `genres`, `playlists`, `songs`) repeats
  the same four detail routes (`album/[id]`, `artist/[id]`, `genre/[id]`, `playlist/[id]`),
  30 route files in all, so a detail page opens inside the tab it was reached from.
- Other routes: `library/*` (15 files, including YT Music pages, Discover and Stats),
  `settings/*` (21 files), `recap/[id]`, `music-folders`, `access` (the all-files permission
  screen), `+native-intent.tsx` (Android intents), `design-preview`, `dev/glass`.
- Route files are thin. 48 of the 82 import no platform package themselves and mostly
  re-export a screen from another directory.
- Navigation is also called from outside components through the `router` singleton
  (`src/lib/timingRouter`, `src/sync/openWaveAccount.ts`).

### Styling

- `apps/mobile/global.css` (126 lines) imports `tailwindcss` and `uniwind` and defines 77
  custom properties: colour tokens under `@layer theme` in `@variant light` and
  `@variant dark` (`:30-89`), then a `@theme` block (`:90`). The tokens are standard CSS
  (`--color-background`, `--color-surface`, `--color-accent`, …).
- uniwind 1.12.1 compiles Tailwind 4 classes for React Native through Metro
  (`metro.config.js:2`, `:17`).
- Core's `theme.ts` holds the same colour values with contrast checks, and
  `src/theme/tokens.test.ts` fails if the two drift (`global.css:14-15`). Settings › Theme
  overrides every token at runtime (`src/settings/theme.ts`, Core's `themeChoice.ts`).
- `src/theme/useThemeColor.ts` reads a token with uniwind's `useCSSVariable` for props that
  can't take a class.
- The design language is written down in `apps/mobile/DESIGN.md` and `docs/spec.md` › Visual
  design, both for a phone.

### Lists

Long lists use Legend List 3.3.5 (16 files), with Core deciding paging and windows
(`pagedRows.ts`, `rowWindow.ts`). Row models that are free of React Native exist beside them
(`src/songs/songListModel.ts`, `src/search/rows.ts`). Legend List's import path here is its
React Native build.

### Animation and gestures

Motion runs on the UI thread through Reanimated 4 shared values and worklets, and gestures use
Gesture Handler 3's hook API. The gesture-heavy pieces are the Now Playing sheet with
drag-to-dismiss (`src/nowPlaying`, 44 files, 7,797 lines), the overlay system for sheets and
menus (`src/overlay`, 20 files), swipe actions on rows, drag reordering, and tab switches
(`src/chrome`, `src/motion`). Core holds their thresholds and state machines (`sheet.ts`,
`swipe.ts`, `rowGestures.ts`, `reorder.ts`, `longPress.ts`, `bounce.ts`), all written for
touch. Nothing in the UI handles a pointer hover, a right-click, a keyboard shortcut or a
resizable window; a search for those found no code.

### Native views

`WaveGlass` (`modules/wave-glass`, Kotlin) draws the blurred, refracting glass under the tab
bar, mini player and cards by sampling a backdrop view by `nativeID`
(`src/glass/waveGlass.ts`, `src/chrome/chrome`). `WaveCover`, `WaveUnderline` and
`WaveFadeEdges` are three more Kotlin views. These four are the only custom native views, and
they are Android only.

### What this gives the next session to weigh

- The screens are written against React Native's component model, uniwind and Reanimated.
  Reusing them means running React Native on the desktop targets. Whether expo-router,
  Reanimated 4, Gesture Handler 3, Skia, Legend List, uniwind and expo-image run there wasn't
  checked: this run read only the repo.
- Reusing none of the screens still leaves Core's view models (row models, sort orders, search
  ranking, catalogue text, theme derivation) and the CSS tokens, which don't depend on React
  Native.
- The interaction design is touch-first and portrait. That holds whichever way the code goes.
