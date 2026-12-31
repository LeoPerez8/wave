# The canvas

The canvas runs Wave's real screens and components in a desktop browser, at a phone's size, on
the owner's own Library. It works like a live Figma that can't go stale, because it is the app's
own code. A design proposal is a code change on a branch, seen with hot reload. Impeccable and
other agents critique a screen by opening its URL in a browser preview (screenshot plus DOM).

This file is both the spec and the guide for agents. `docs/spec.md` › Canvas points here.

## Problem

- Judging every screen on a phone requires a merge and a `ti` release, or a local debug build.
- Synthetic fixtures miss long Libraries, real names, real covers and real history.
- Impeccable can't see the app, so critiques work from source and owner screenshots.

## How it works

- **Expo web.** `apps/mobile` builds for web too (`platforms: ["android", "web"]`, Metro bundler,
  react-native-web). The canvas is that web build, run only from the dev server. Nothing ships to
  phones, and the APK and bundles are unchanged.
- **Web stand-ins.** What exists only on the phone has a web stand-in under
  `apps/mobile/src/canvas/`, reached only through Metro's web resolution:
  - the SQLite driver, as sql.js over the snapshot (`src/library/sqliteDriver.web.ts`);
  - the `expo-sqlite` key-value store, as an in-memory map;
  - Wave's native modules (`requireNativeModule`): their synchronous methods answer null or a
    fixed value, the others resolve null, except YT Music's searches, which resolve empty
    results;
  - the native player, a fake one that plays the snapshot's saved queue;
  - native views: WaveGlass is drawn as a CSS blur;
  - a switch that is on takes its thumb colour (`src/canvas/switchExport.tsx`), which
    react-native-web ignores;
  - `react-native-worklets`' `createSynchronizable`;
  - react-native-web's style preprocessing, which learns React Native's structured
    `backgroundImage` gradients;
  - browser timer bindings and the accessibility calls react-native-web lacks;
  - a playlist's scrolls by its owner (`src/library/followOwnerScroll.web.ts`): the list's touches
    and mouse wheel, since reanimated hears no scroll events in a browser;
  - overlay keyboard height (`src/overlay/keyboard.web.ts`): zero on the desktop canvas;
  - Made for you's picked rows (`src/madeForYou/pickedRows.web.ts`): a scenario can hold them, so
    a re-pick waits and the last lists stay (`smart-rules-updating`);
  - the native stack's `transitionEnd` (`src/canvas/stackTransitions.ts`): react-native-web's
    stack sends none, so a push or pop ends as it starts. Without it no screen reached after
    boot ever settled, and work that waits for settling (an artist page's YT Music section)
    never ran.

  Each stand-in is thin glue. Every decision lives in Core.

- **Metro rules, web only.**
  - A relative `./x.ts` import resolves to `./x.web.ts` when that file exists. Wave imports with
    explicit extensions, and Metro skips platform files for those.
  - App files under `src/` get the stand-ins for `expo` and `react-native-worklets`.
  - `expo-sqlite/kv-store` resolves to the in-memory store.
  - uniwind's InputAccessoryView wrapper is bypassed on web, because it makes an import cycle.
  - Routes load at once, as Android loads them (`asyncRoutes` in `app.config.ts`), so a page opened
    by its URL has the tabs under it and back leads Home.
  - Android resolution is untouched. A guard fails when an Android bundle reaches any file under
    `src/canvas/` or any `.web.ts` file.
- **Skia.** `index.web.ts` waits for `LoadSkiaWeb` (CanvasKit, from `canvaskit-wasm`, which
  `@shopify/react-native-skia` already brings) and for the snapshot. Only then does it start
  expo-router. Every screen can use Skia, including Share lyrics, Share song and the colour
  picker.
- **Boot.** `index.web.ts` then does the following, in order:
  1. reads the URL's variant parameters (Core's `canvasParams`);
  2. sets the language, theme, font scale and device frame;
  3. loads Inter;
  4. opens the database;
  5. starts expo-router at the URL's route;
  6. runs its `?state=` scenario, if any.

  A boot error shows in the frame as text, so an agent sees it in a screenshot.

- **Dev noise.** LogBox is off: warnings go to the browser console only. A real error still shows
  in the frame.

## Running it

The canvas runs the main screens, Share lyrics, Share song and the colour picker in the browser,
with the boot-time variants, the scenarios and gallery below, `?db=empty`, `?hold=reads` and an
empty-database smoke test. Skia and the snapshot load together before the router starts;
CanvasKit uses the full build at `/canvas/data/canvaskit.wasm`. A missing wasm file shows the boot
error in the page. Covers use the shared artwork lookup through the dev server's disk cache. Boot
validates parameters through `canvasParams`. Language uses the phone's preferred-language answer; theme seeds the in-memory
appearance setting before screens load. Web text adapters scale text and line heights, honor
scaling opt-outs and limits, and report browser text metrics to `onTextLayout`. Layout hooks read
the same font scale and device dimensions.

```sh
pnpm --filter @wave/mobile canvas:snapshot   # copy the desktop app's Library (once, or to refresh)
pnpm --filter @wave/mobile canvas            # dev server on http://localhost:8099
pnpm --filter @wave/mobile canvas --port 8100  # a second worktree, for comparing
```

On Windows, start it with `CI=1`: hot reload crashes Metro on Favorites. With `CI=1` Metro doesn't
watch files either, so restart the server to see an edit. The server writes expo-router's typed
routes to `apps/mobile/.expo/types/`, which the app's typecheck then reads and fails on; delete
that folder before typechecking. Home doesn't scroll in the browser; set `scrollTop` on its
tallest `div` for a lower screenshot.

After changing native declarations in `src/native/` or `src/glass/`, run
`pnpm --filter @wave/mobile canvas:native-methods` to regenerate the synchronous method list.

### Party guest checks

The Canvas smoke suite also opens the shipped guest page with fixture LAN responses, in Brazilian
Portuguese and English, light and dark, at font scales 1 and 1.3. It scrolls the whole catalogue,
checks that the bar leaves the last row in sight and that a state update keeps the scroll position,
searches with YouTube Music results and with a spent allowance, and opens and closes Your requests.
Each screen is also checked for sideways scroll at 320 px. Set `WAVE_CANVAS_GUEST_SHOTS` to an
output directory to save a PNG of each screen: `browse`, `search`, `requests` and `quota`.

### Approved screen review fixtures (#3060)

Use `db=empty` so no owner snapshot is read. For example, open
`/library?db=empty&device=xiaomi&lang=pt-BR&theme=dark&state=approved-library-six-categories`.
Repeat with `theme=light`. Each new page starts with its own in-memory Library.

The 18 approved screens have 25 states. The registry in `src/canvas/scenarios.tsx` gives each
state's starting route. The scenario opens the final screen and selects the requested tab itself.

- On Home, `home-most-played-{songs,albums,artists,favorites}` selects one of four tabs in the
  same ranking. `approved-all-orbits-picker` opens All with Teo selected and listening.
  `approved-dj-jam` starts on DJ.
- `approved-library-six-categories` shows all six counts. `approved-playlists` uses the Playlists
  tab with an invitation and personal playlists. `approved-search-results`, `approved-artist-detail`
  and `approved-album-detail` show indexed songs. Combine Songs and Artists on Search (try “Harbor”).
  On Playlists, choose Smart, then use the title menu’s Smart playlists switches to show
  Forgotten favorites, Just arrived and Never played. Close the card to see the rows.
- `library-upcoming-shows` puts three synthetic tickets on the Library's shelf (#3270).
  `home-ticket-tilt` puts three on Home with real portraits: hold the top one to tilt it.
- `approved-library-recently-played` keeps the default entry order with a populated Recently
  played shelf. `approved-artist-discography` opens Discography with both albums and singles.
  `approved-album-long-title` exercises the centred layout with the title below the cover.
- `approved-smart-playlist` opens Forgotten favorites. `approved-discover-mix` seeds a saved mix
  before the app reads its settings, then opens its 14-song page.
- `history-plays` and `public-profile-switch` supply History and Accounts. The other states are
  `approved-followed-artists`, `approved-downloads` (three failures and two active jobs),
  `downloads-single-failure` (one failure and no queue), `approved-library-health`,
  `approved-duplicates`, `approved-collaboration` and
  `approved-music-folders`.

Check the destination and visible rows before accepting a screenshot. In Downloads, also expand
the failures and check that both recovery actions fit. A single failure opens directly to the
song, both audio lengths and its actions, with no group or bulk actions.

### The snapshot

`canvas:snapshot` copies the desktop app's database, which is signed in to the owner's Wave
account, so it holds their account songs, playlists, play history, follows and saved queue.

- **Source.** It reads `%APPDATA%\Wave\wave.db` on Windows, the desktop app's path on other
  systems, or `--from <path>`. It fails with a message naming the path when there is no file. It
  copies through SQLite's backup, so a running desktop app doesn't matter.
- **Migrations.** It runs the phone's current migrations on the copy, so the copy matches the
  branch's schema.
- **Other files.** It copies `sql-wasm.wasm`, CanvasKit's wasm and the Inter fonts beside the
  database.
- **Date.** It writes the copy's date to `snapshot.json`.
- **Location.** Everything goes in `apps/mobile/public/canvas/data/`, which git ignores. The repo
  is public, so the owner's Library is never committed. CI never sees it.
- **Staleness.** Nothing refreshes the copy on its own. The gallery shows the copy's date and
  warns when it is more than 7 days old.

### Covers

The snapshot's songs have no files, so covers come the way the phone gets them: the app's own
online lookup (`@wave/client/artworkLookup`). The browser can't call those providers directly, so
the dev server proxies the lookup. Covers are cached on disk in `apps/mobile/.canvas-cache/`
(ignored by git), so a reload doesn't fetch them again.

The browser mounts virtual cover paths in its in-memory database before screens open. Songs,
albums and playlist mosaics keep their normal artwork joins; the saved queue reads those paths
too. This never changes the snapshot file. The web artwork URI adapter turns these virtual paths
into same-origin `/canvas/artwork/album/<id>` requests.

The middleware reads that album's metadata from the snapshot and calls `findSongCover` from
`@wave/client/artworkLookup`, which uses Core's matching rules. It tries up to three of the
album's songs and downloads the matched album image. At most three lookups run at once, and
simultaneous requests for the same album share a lookup. Disk cache keys use song metadata, so
refreshing the snapshot doesn't associate an old cover with a reused row id. Restarting the dev
server preserves downloaded images. Delete `.canvas-cache/` to fetch them again.

This lookup uses Deezer's public API and needs no credential. The endpoint accepts album ids,
never arbitrary provider addresses or local file paths. A miss or provider failure leaves the
cover empty and waits a minute before retrying. Provider-key lookups must use the sync Worker;
never add an `EXPO_PUBLIC_*` credential for the canvas.

`scripts/canvas/artworkProxy.test.ts` tests these rules against a small SQLite snapshot and a
fake provider.

### Metro's cache

`pnpm canvas` keeps Metro's cache in `apps/mobile/.canvas-metro-cache/` (ignored by git), not in
the system temp folder that uniwind uses for every other run. A cache shared between worktrees has
handed one worktree another's routes and its raw `global.css`. No uniwind class applies then: every `flex-1` measures
zero, Now Playing's cover is empty, and the playlist page logged a ResizeObserver notice. If the
canvas still shows another worktree's code, delete that folder.

If every page shows `Maximum call stack size exceeded` in `createOrderedCSSStyleSheet`, or crashes, Metro's
file map still points at a uniwind copy from an older install: start the canvas once with `--clear`.

## URLs

A canvas URL is a real expo-router route plus parameters, all read once at boot. To change a
parameter, reload.

| Parameter   | Values                                                       | Default    |
| ----------- | ------------------------------------------------------------ | ---------- |
| `state`     | a scenario's name (see below)                                | none       |
| `lang`      | `en`, `pt-BR`                                                | `pt-BR`    |
| `theme`     | `light`, `dark`                                              | `dark`     |
| `fontScale` | `0.85` to `2`                                                | `1`        |
| `device`    | `s24plus`, `xiaomi`                                          | `s24plus`  |
| `db`        | `snapshot`, `empty` (a freshly migrated database: first run) | `snapshot` |
| `hold`      | `reads` (database reads never answer: loading states)        | none       |

An unknown parameter value, or an unknown scenario, shows an error in the frame. It never falls
back silently.

- **Device.** `device` sets the frame's dp size and simulated safe-area insets from Core's
  `canvasDevice`. These values remain provisional; neither phone was connected. The S24+ is
  384 by 832 dp with 36/16 dp top/bottom insets; the Xiaomi is 360 by 800 dp with 32/16 dp insets.
  The frame starts at the browser's top-left so measured press coordinates match the app's
  coordinates. Empty translucent bands mark the status and gesture areas without hiding content
  beneath them. Resizing the browser keeps the selected device's dimensions and insets.
  The Xiaomi is the weak reference phone (`docs/agents/weak-phone.md`).
- **Examples:**
  - `http://localhost:8099/?lang=en&theme=light` is Home.
  - `http://localhost:8099/library/songs?state=song-card-open` is a song's menu sheet open, its row highlighted.
  - `http://localhost:8099/?db=empty` is a first run.

### Scenarios

A scenario is a named state on top of a route: a card open, a field focused, a sheet up. Scenarios
live in one registry (`apps/mobile/src/canvas/scenarios.tsx`). Each entry gives:

- its name;
- a line on what it shows;
- its route;
- its target, given as a rule over the database (for example "the plain song with the longest
  title"), which Core's `canvasTarget` applies to rows the canvas reads;
- `open`, which calls the same function a tap calls: `openItemCard`, `openSortMenu`,
  `openSourceMenu`, `promptNewPlaylist` and the rest. When an opening needs the pressed element's
  rectangle, the scenario measures the real element on screen.

Scenarios never add hooks to app components. Core's `canvasScenarios` validates the registry:
names are unique and kebab-case, and every entry has a route and a line.

To add one: add an entry to the registry, add its rule to Core with a test when it needs a new
one, and open its URL.

The registry today:

| Scenario                          | Route                | Target               | What it shows                                                                  |
| --------------------------------- | -------------------- | -------------------- | ------------------------------------------------------------------------------ |
| `song-card-open`                  | `/library/songs`     | `plain-song`         | A plain song's menu sheet, its row highlighted                                 |
| `song-card-open-long-title`       | `/library/songs`     | `longest-title-song` | The longest-titled song's menu sheet, the title cut in its heading             |
| `song-card-more`                  | `/library/songs`     | `plain-song`         | A plain song's menu sheet expanded by tapping its chevron                      |
| `song-details-open`               | `/library/songs`     | none                 | A made-up song's Song Details card: genres, plays, dates, file and Fix Song    |
| `song-details-streamed`           | `/library/songs`     | none                 | A streamed song's Song Details card: a probable genre, no plays, no date       |
| `song-stats`                      | `/library/songs`     | none                 | A made-up song's stats page: figures, months, To the end and hours             |
| `song-stats-few`                  | `/library/songs`     | none                 | The same for a song played three times: its figures alone                      |
| `album-card-open`                 | `/library/albums`    | `album`              | An album's menu sheet, its tile highlighted                                    |
| `sort-card-open`                  | `/library/songs`     | none                 | Songs' Sort card under its button, the current sort checked                    |
| `import-playlists-card-open`      | `/library/playlists` | none                 | Import Playlists' source card under its button                                 |
| `new-playlist-prompt-open`        | `/library/playlists` | none                 | New Playlist's name prompt, the Library's playlist names taken                 |
| `search-field`                    | `/search`            | none                 | Search's field, empty and unfocused                                            |
| `search-field-filled`             | `/search`            | `longest-title-song` | Search's field filled with that title, unfocused                               |
| `search-field-focused`            | `/search`            | `longest-title-song` | Search's field focused, the title longer than the field                        |
| `kind-cards`                      | `/search`            | none                 | Albums, artists, songs and playlists as shared tiles and rows, alone and mixed |
| `song-rows`                       | `/search`            | none                 | Made-up song rows: long names and version notes, stars, who added them         |
| `song-rows-selecting`             | `/search`            | none                 | The same rows being selected, the second checked                               |
| `song-rows-no-spine`              | `/search`            | none                 | The same rows being selected in a list with no letter spine                    |
| `list-rows`                       | `/search`            | none                 | Several lists' rows together: songs, lyric results, artists, party requests    |
| `discover-card-open`              | `/`                  | none                 | Adjust recommendations' card from Home's title, Mood with none on              |
| `discover-card-moods`             | `/`                  | none                 | The same card with Relaxing and Upbeat on in Magic Queue's Mood                |
| `library-card-open`               | `/library`           | none                 | The Library title's card: its shelves, then Edit Library                       |
| `library-editor-open`             | `/library`           | none                 | Edit Library with five entries shown and three hidden                          |
| `library-arranged`                | `/library`           | none                 | The Library with those five entries, in that order                             |
| `favorites-sort-card-open`        | `/library/favorites` | none                 | Favorites' Sort card: Last played after Date starred, Oldest leading           |
| `favorites-sort-card-last-played` | `/library/favorites` | none                 | The same card with Last played, Oldest checked                                 |

Remove Downloads' states (`remove-downloads-menu`, `-ask`, `-ask-offline`, `-ask-offline-off`,
`-nothing-menu`, `-nothing`, `-album-menu`, `-album-ask`) are in `src/canvas/removeDownloadsScenarios.ts`. They give
every song of the playlist or album with the most songs a made-up file and video in the page's
database, star some, put some in another playlist and leave some without a video, then press the
app's own controls.

A genre's page (`genre`, `genre-find`, `genre-find-none`, in `src/canvas/genreFindScenarios.ts`)
opens from `/library/genres` on a made-up genre of 240 songs saved into the page's database: its
Find field over the list, a query's matches from the whole genre, and "No songs match".

Stats' total and time listened (`stats-total`, `stats-total-week`, `stats-total-year`,
`stats-total-all`, in `src/canvas/statsTotalScenarios.ts`) replace the canvas's plays in memory with
two years of made-up ones and choose the period by its tab. The Recaps above them stay the
snapshot's.

Genres by family (`genre-families`, `genre-families-open`, `genre-families-every-genre`,
`genre-families-find`, in `src/canvas/genreFamilyScenarios.ts`) save a made-up Library of 28 genres
in 12 families into the page's database: the families, one unfolded, every genre on its own, and a
query's families and genres. Add `db=empty` for the counts of the pictures approved for #2854.

Probable genres (`genres-with-probable`, `genres-without-probable`, `genre-with-probable`, in
`src/canvas/probableGenreScenarios.ts`) save a made-up Library into the page's database: every
genre with and without the songs a genre is only probable for, and Nu Metal's page listing them. Add
`db=empty` to see the made-up songs alone.

Stats' Discovery page (`stats-discovery`, `stats-discovery-short`, in
`src/canvas/statsDiscoveryScenarios.ts`) replaces the canvas's listening history in memory with a
made-up month of streams: every section, and one play, too little to say.

Stats' Taste and Library (`stats-taste`, `stats-taste-short`, `stats-decade`, `stats-never-played`,
in `src/canvas/statsTasteScenarios.ts`) saves made-up songs of seven decades and replaces the
canvas's plays in memory with a year of them on three devices: every section, nothing heard yet, the
2000s' songs, and the Library's songs never played.

The player to the Queue (`player-to-queue`, `-artists`, `-long`, `-rtl`, `-code`, `-paused`, in
`src/canvas/playerToQueueScenarios.ts`, #3358) plays a made-up song in Now Playing, to drag to the
Queue with the mouse; use `db=empty`. The canvas has none of the phone's native views, so a cut one
of them makes there (as `TabSurface`'s was) doesn't show here.

Undo on the actions that lacked it (`undo-<what was done>`, in `src/canvas/undoScenarios.ts`, a
proposal for #80) shows each screen just after its action, the toast up. The action is the app's own
on the page's database; the downloads and saved colours are made up, and Undo restores nothing yet.

Favorites by Last played entries (`favorites-last-played-<name>`) replace the canvas's listening
history in memory (`src/canvas/lastPlayedFixture.ts`; the snapshot file never changes) before
Favorites reads it, and open `/library/favorites` under that sort:

| Scenario                                                        | What it shows                                                                    |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `favorites-last-played-oldest`, `favorites-last-played-newest`  | Oldest and Newest first: the groups' heads, each played song's date on the right |
| `favorites-last-played-just-now`                                | A song played while the list is open: in its place, its date "just now"          |
| `favorites-last-played-files`                                   | Favorites without a file found by their video and by their recording key         |
| `favorites-last-played-never`, `favorites-last-played-imported` | No counted play (one Never played group); BlackPlayer's plays, years back        |
| `favorites-last-played-search`                                  | Find "Muse": the groups kept, a group with no match left out with its head       |

Library Health's states (`library-health`, `-counting`, `-fixing`, `-done`, `-offline`,
`-lookups-off`, `-stopped`, `-in-order`, `-cover`, `-lyrics`, `-lyrics-menu`, `-left`,
`-duplicates`, `-duplicates-swapped`, `-resolved`, `-trash-denied`) are in
`src/canvas/libraryHealthScenarios.ts`. They count the snapshot and set what it can't hold (a
Fix Songs run, no network, duplicates, a cover-less album, every song in order) on the page's
own stores. The launch scan ends seconds after the page opens and counts the snapshot again;
those scenarios keep what they set over that count. Every canvas screen and Library Health
state says the release dates' one-time notice first, so it never covers the shot.
`library-health-swapped` and `-swapped-list` show Swapped for You: the snapshot holds no swap, so
its entries that hold a music video stand in, each as if swapped for its original an hour apart.
`library-health-videos-row`, `-videos`, `-videos-swapping`, `-videos-swapping-page`,
`-videos-swapped`, `-videos-denied` and `-videos-offline` show Music Videos: the snapshot holds no
Library music video, so its first three songs stand in, each with an original found 23 s
shorter. A swap's download lands as a song the snapshot already holds, and the canvas answers
Android's trash request.
The Playlists section's states (`library-health-v2-playlists`, `-v2-offline`,
`-v2-yt-music-off`, `-v2-in-order`, `-not-found`, `-unavailable`, `-repeated`, `-repeated-kept`,
`-online-only`) count the snapshot's playlists and mark what they don't hold on the section's
store: three YT Music entries not found, two whose video left YouTube, and two Library songs
held twice. A recount after the launch scan is undone; Remove and Keep One land.
`library-health-auto` shows the line saying how many songs Wave fixed on its own this week,
`-auto-end` the page's end with the Updated Genres row, and `-auto-genres` its list. The snapshot
holds no genre replaced: its own songs stand in, with made-up genres.
`library-health-v2` sets both at once with the swaps: Music Videos among the Library's rows,
then Playlists and Swapped for You.

Smart Crossfade uses `settings-playback` (on the beat), `settings-playback-beats-early` (two beats early), `settings-playback-beats-late` (two beats late) and `settings-playback-smart-off` (six seconds).

Main-screen entries are defined in `src/canvas/screenScenarios.ts` and included in that same
registry. Open them with `?state=<name>`:

| Scenario                                                                                                                                              | Route                                                           | What it shows                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `home`, `home-title-hint`                                                                                                                             | `/`                                                             | Home; the title's waves held mid-hint                                                                                                                             |
| `now-playing`, `now-playing-lyrics`, `up-next`                                                                                                        | `/`                                                             | The saved queue's player, lyrics and Up Next                                                                                                                      |
| `related`, `related-last`, `related-one`, `related-loading`, `related-failed`, `related-selecting`                                                    | `/`                                                             | Related over the playing song, its songs and artists made up: first page, last page, one page, loading, offline, selecting                                        |
| `mini-player-menu`, `now-playing-menu`, `now-playing-menu-expanded`                                                                                   | `/`                                                             | Playing song sheets, compact and expanded                                                                                                                         |
| `mini-player-menu-streamed`                                                                                                                           | `/`                                                             | The same card, expanded, for a made-up streamed song: Go to Album names its YT Music album                                                                        |
| `yt-song-menu`                                                                                                                                        | `/search`                                                       | The same song's long-press menu, as Search opens it                                                                                                               |
| `library`                                                                                                                                             | `/library`                                                      | Library                                                                                                                                                           |
| `library-scanning`                                                                                                                                    | `/library`                                                      | The Library while a new folder is being indexed                                                                                                                   |
| `library-songs`, `library-albums`, `library-artists`, `library-genres`, `library-favorites`                                                           | `/library/<section>`                                            | Each Library list                                                                                                                                                 |
| `now-playing-from-playlist`, `now-playing-from-long-name`, `now-playing-from-magic`, `now-playing-from-added`, `now-playing-from-album`               | `/`                                                             | Now Playing's header saying what the song plays from: a made-up playlist, one with a long name, Magic Queue, Added by you, and nothing over an album              |
| `up-next-magic-search`, `up-next-magic-refining`, `up-next-magic-ready`                                                                               | `/`                                                             | Magic Queue checking five songs, refining the five and showing nine with a late second-place arrival (#3038)                                                      |
| `up-next-added`, `up-next-added-magic`, `up-next-added-alone`                                                                                         | `/`                                                             | The Queue with Added by you: a playlist's songs after it, a Magic Queue's, or none                                                                                |
| `up-next-removed`, `up-next-removed-several`                                                                                                          | `/`                                                             | One song, or three together, just removed from Up Next: the toast with Undo                                                                                       |
| `library-favorites-removed`, `library-favorites-removed-several`                                                                                      | `/library/favorites`                                            | One favorite, or three together, just unstarred: the toast with Undo                                                                                              |
| `playlist-added`, `playlist-added-several`                                                                                                            | `/library/songs`                                                | One song, or eight together, just added to a playlist: the toast with Undo                                                                                        |
| `playlist-deleted`, `playlist-deleted-several`                                                                                                        | `/playlists`                                                    | One playlist, or three together, just deleted: the toast with Undo                                                                                                |
| `recent-searches`                                                                                                                                     | `/search`                                                       | An artist, an album and a song opened from Search, over two texts searched, each with its ×                                                                       |
| `recent-searches-cleared`                                                                                                                             | `/search`                                                       | Recent searches just cleared: the toast with Undo                                                                                                                 |
| `recognize-listening`                                                                                                                                 | `/search`                                                       | Recognize listening with its wave and Cancel                                                                                                                      |
| `recognize-match`                                                                                                                                     | `/search`                                                       | Recognize showing a match and its actions                                                                                                                         |
| `recognized-removed`, `recognized-cleared`                                                                                                            | `/library/recognized`                                           | A match just removed from Recognized songs, or all of them: the toast with Undo                                                                                   |
| `recognized-selecting`, `recognized-menu`                                                                                                             | `/library/recognized`                                           | Recognized songs (made-up matches) selecting with three checked, or a match's long-press menu                                                                     |
| `dislike-removed`                                                                                                                                     | `/settings/disliked-songs`                                      | A dislike just removed: the toast with Undo                                                                                                                       |
| `dislikes-listed`                                                                                                                                     | `/settings/disliked-songs`                                      | Disliked songs (made-up, so with empty covers) with Remove, one with a title too long for its row                                                                 |
| `settings-search`, `settings-search-none`                                                                                                             | `/settings`                                                     | Settings with a query typed: each setting found, with its page; no setting found                                                                                  |
| `history-plays`, `history-play-removed`, `history-plays-removed`, `history-selecting`, `history-months`                                               | `/settings/history`                                             | Listening History with made-up plays: ready for a pointer to swipe a row; one just removed, or all of today's: the toast with Undo; three checked; a day's months |
| `stats-songs`, `stats-songs-disliked`                                                                                                                 | `/library/stats/song-lists`                                     | Stats' Songs page over made-up plays: its five lists; the first of Most skipped just disliked, with the toast's Undo                                              |
| `stats-habits`, `stats-habits-hour`                                                                                                                   | `/library/stats/habits`                                         | Stats' Habits page over a made-up year; its map with an hour tapped, which says how long and to whom                                                              |
| `library-albums-favorites`, `library-artists-favorites`                                                                                               | `/library/albums`, `/library/artists`                           | Albums and Artists with the Favorites pill on                                                                                                                     |
| `library-songs-by-date`, `playlist-by-release-date`                                                                                                   | `/library/songs`, `/library/playlists`                          | Songs by Date added and the largest playlist by Release date, newest first, with their years or months on the spine                                               |
| `playlist-current-song`, `playlist-current-song-by-date`                                                                                              | `/library/playlists`                                            | The largest playlist playing its last song, or by Release date with a song further up playing: Current Song's pill, as a finger holds the list                    |
| `library-albums-sorted`, `library-artists-sorted`                                                                                                     | `/library/albums`, `/library/artists`                           | Albums by year, newest first, and Artists by most songs                                                                                                           |
| `library-albums-sort-card`, `library-artists-sort-card`                                                                                               | `/library/albums`, `/library/artists`                           | The same orders with the list's Sort card open                                                                                                                    |
| `music-folders`                                                                                                                                       | `/music-folders`                                                | Scan roots and excluded folders                                                                                                                                   |
| `playlists`                                                                                                                                           | `/playlists`                                                    | The Playlists tab                                                                                                                                                 |
| `playlists-pinned`, `playlists-pinned-grid`, `playlists-pinned-large`                                                                                 | `/playlists`                                                    | Two playlists pinned to the top, in List, Grid and Large Cards                                                                                                    |
| `playlist-menu-pin`, `playlist-menu-unpin`                                                                                                            | `/library/playlists`                                            | A playlist's menu with Pin to Top, and a pinned one's with Unpin                                                                                                  |
| `search-results`                                                                                                                                      | `/search`                                                       | Results for a Library song's title, including missing songs                                                                                                       |
| `album`, `artist`, `playlist`                                                                                                                         | `/library/albums`, `/library/artists`, `/library/playlists`     | Opens the group with the most songs at its real detail route                                                                                                      |
| `yt-album`                                                                                                                                            | `/library/albums`                                               | The same album as YouTube Music's page, titled as a live release so the Library's page doesn't open instead (fixture-fed, kept as if read), on the one Album page |
| `yt-playlist`                                                                                                                                         | `/library/playlists`                                            | That playlist as YouTube Music's page (fixture-fed, kept as if read), on the one Playlist page                                                                    |
| `artist-tabs-popular`, `artist-tabs-discography`, `artist-tabs-in-library`, `artist-tabs-about`, `artist-tabs-about-more`, `artist-tabs-library-only` | `/library/artists`                                              | That artist's tabs with streams mixed in; the last without them                                                                                                   |
| `yt-artist-tabs`, `yt-artist-tabs-in-library`, `yt-artist-tabs-about`                                                                                 | `/library/artists`                                              | As a YT Music artist page: Home, In Library, About with Awards                                                                                                    |
| `settings`                                                                                                                                            | `/settings`                                                     | Settings                                                                                                                                                          |
| `settings-<page>`                                                                                                                                     | `/settings/<page>`                                              | Every Settings page                                                                                                                                               |
| `settings-swipe-actions-left`, `settings-swipe-actions-right`                                                                                         | `/settings/swipe-actions/left`, `/settings/swipe-actions/right` | Each swipe editor                                                                                                                                                 |
| `settings-show-states`, `settings-show-states-card`                                                                                                   | `/settings/followed-artists`                                    | Preferences open in Brazil with two states chosen for shows; the States card                                                                                      |
| `share-lyrics`, `share-song`                                                                                                                          | `/`                                                             | Skia share previews using indexed lyrics or a Library song                                                                                                        |
| `colour-picker`                                                                                                                                       | `/settings/appearance`                                          | The primary colour picker                                                                                                                                         |
| `looks-rows`, `looks-rows-changed`, `looks-rows-current`                                                                                              | `/settings/appearance`                                          | Your Looks seeded: Night applied, changed, or none matching                                                                                                       |
| `looks-notice-published`, `looks-save-sheet`, `looks-save-sheet-no-account`                                                                           | `/settings/appearance`                                          | Changed notice for published Mist; Save sheet with/without Publish Too                                                                                            |
| `looks-menu`, `looks-menu-published`, `looks-community-menu`                                                                                          | `/settings/appearance`                                          | Night's and published Mist's menus; community Peach's menu                                                                                                        |
| `looks-publish-sheet`, `looks-publish-sheet-limit`                                                                                                    | `/settings/appearance`                                          | Publish sheet for Amber below and at 20 published                                                                                                                 |
| `looks-preview`, `looks-preview-community`, `looks-preview-home`, `looks-preview-album`, `looks-preview-now-playing`, `looks-preview-dj`              | Appearance, See All, `/`, the album, Now Playing, DJ            | The floating preview bar: Amber (yours) or Peach by Rafa                                                                                                          |

Collaborative playlist entries are defined in `src/canvas/collaborationScenarios.ts` and included
in that same registry. Each makes the playlist with the most songs collaborative in the canvas's
own database, its songs spread over four placeholder members (their initials show), and opens from
`/library/playlists` with the `playlist` target:

| Scenario                                              | What it shows                                                                  |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ |
| `collaboration-screen`, `collaboration-screen-member` | The Collaboration screen as the owner and as another member                    |
| `collaboration-member-card`                           | The owner's long press on a member: the card with Remove                       |
| `invite-search-empty`, `invite-search-results`        | Invite People before a word, and its results for "an"                          |
| `playlists-invites`, `invite-preview`                 | An invite above Library › Playlists, and its preview with Decline and Accept   |
| `playlist-members-line`, `playlist-menu-slim`         | The playlist's members line, and the owner's slimmer playlist menu             |
| `playlist-cover-image-card`                           | A tap on the playlist's cover: its image card                                  |
| `up-next-adders`                                      | The Queue playing it: who added the header's song and each Up Next song        |
| `now-playing-adder`                                   | Now Playing on its song: who added it, at the artist line's end under the star |

Made for you entries are defined in `src/canvas/madeForYouScenarios.ts` and included in that same
registry. They date a spread of the snapshot's songs in the last 30 days, star songs not played
for 200 days a year back, play songs in three Throwbacks weeks (1 month, 6 months, 1 year ago;
every other counted play in a step's week goes), or make up New releases mix's last lookup from the snapshot's albums
(one of them given files), in the page's memory only, and open from `/`:

| Scenario                      | What it shows                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------- |
| `made-for-you`                | Home's Made for you (Forgotten favorites, Just arrived, Never played), put first        |
| `made-for-you-throwbacks`     | Home's Made for you with three Throwbacks steps first, each titled with its step        |
| `smart-throwback`             | Throwbacks · 1 year ago: the week's most played, each song's plays (9×)                 |
| `smart-throwback-empty`       | A Throwbacks step shown in Playlists with nothing that week: why, with its days         |
| `smart-just-arrived`          | Just arrived's page: its mosaic, name, ✦ line, count line and songs                     |
| `smart-forgotten-favorites`   | Forgotten favorites' page: favorites unplayed for 6 months, oldest first                |
| `smart-never-played`          | Never played's page: today's pick of 50 songs never played                              |
| `smart-empty`                 | Just arrived with nothing added in 30 days: no cover, the name, its line and why        |
| `home-your-playlists`         | Home's Mixes and playlists first, with the release mixes and every personal playlist    |
| `smart-releases`              | New releases mix: a line before each release, the Library's album played from its files |
| `smart-releases-loading`      | New releases mix before its first lookup: "Procurando lançamentos…", no skeleton        |
| `smart-releases-offline`      | Offline with a kept list: streams greyed, "Sem conexão: tocam só as 7 da Biblioteca"    |
| `smart-releases-offline-none` | Offline with nothing kept: the usual no-connection message                              |
| `smart-gone`                  | A smart playlist that isn't here today, opened from an old link                         |

Show in Playlists (spec #2420, #2426) adds these; the Playlists ones open from `/playlists`:

| Scenario                     | What it shows                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| `smart-page-menu`            | Just arrived's ⋯: Play Next, Add to Queue, and Remove from Playlists as it's shown       |
| `made-for-you-card-menu`     | A long press on Just arrived's Home card: its menu, with Show in Playlists               |
| `playlists-title-card-smart` | Playlists' title card: Show as, Sort by, then Smart playlists with "1 em Playlists"      |
| `smart-playlists-card`       | The Smart playlists card in the title card's place: its lead and a switch per playlist   |
| `playlists-smart-shown`      | Just arrived shown at the top of Playlists, "✦ 24 músicas"; an unknown id kept, unshown  |
| `recently-played-smart`      | Home's Recently played first, its first cards Just arrived and Never played, played from |

Global top's scenarios turn YT Music on; the chart is the canvas's answer to the native read
(`src/canvas/globalChartFixture.ts`): 50 of the snapshot's songs, one per artist, seven of them
the Library's own and the rest streamed, with place 4 left out as a greyed row would be.
`smart-global-top-loading`'s read never answers.

| Scenario                     | What it shows                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| `made-for-you-global-top`    | Home's Made for you with Global top's card before Just arrived's                          |
| `smart-global-top`           | Global top's page: places 1 to 50 without 4, the Library's copies among them              |
| `smart-global-top-loading`   | Global top opened before its first chart read: "Buscando a parada…"                       |
| `smart-global-top-offline`   | Global top offline: the kept chart, streams greyed, "Sem conexão: tocam só as 7"          |
| `smart-playlists-card-no-yt` | The Smart playlists card with YT Music off: Global top greyed, "Precisa do YouTube Music" |

Taking a song out of a smart playlist (#2821) is defined in `src/canvas/smartTakenOutScenarios.ts`:
16 made-up songs saved into the page's database and starred a year back, unplayed, so Forgotten
favorites holds them on an empty database too; nothing reaches the snapshot file. They open from `/`:

| Scenario                   | What it shows                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------- |
| `smart-take-out`           | Forgotten favorites, ready for a pointer to swipe a row left: Tirar                   |
| `smart-take-out-toast`     | A song just taken out: its row gone, "Tirada de Favoritas esquecidas", Desfazer       |
| `smart-take-out-song-menu` | A song's menu there: Tirar desta playlist beside Não gostei                           |
| `smart-take-out-menu`      | The playlist's ⋯ with three songs taken out: Editar regras, Tiradas desta playlist, 3 |
| `smart-taken-out`          | Tiradas desta playlist: three songs, newest first, each "Tirada em" and its day       |
| `smart-taken-out-menu`     | That list's ⋯: Esvaziar lista                                                         |

Smart playlists' rules (spec #2816, #2817) are in `src/canvas/smartRulesScenarios.ts` and open from
`/`. A Library with fewer than 40 songs (the empty one) gets 48 made-up songs with covers first;
then 24 songs are starred a year back, half played 1 to 3 months ago and half 4 to 8, the newest
12 dated in the last 12 days, and Forgotten favorites keeps the rules "Favorite · played more than
3 months ago", in the page's memory only:

| Scenario                   | What it shows                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| `smart-rules-page`         | Forgotten favorites by those rules: its ✦ line names them, with a chevron to the editor   |
| `smart-rules-menu`         | Its ⋯: Play Next, Add to Queue, Editar regras, Voltar ao original, Show in Playlists      |
| `smart-rules-editor`       | The editor: Todas as regras, two rule rows with ×, Adicionar regra, Limite, Agora, Salvar |
| `smart-rules-add`          | Add Rule over it: A música's fields, then Seu uso's, every one built                      |
| `smart-rules-time`         | Última reprodução's time card: Há mais de chosen, 3 meses, OK                             |
| `smart-rules-time-30-days` | Just arrived's Data de adição card on Wave's own rules: Nos últimos, 30 dias in its place |
| `smart-rules-limit`        | Its limit card: Sem limite, 25, 50 chosen, 100, 250; Ficam as, Tocadas há mais tempo; OK  |
| `smart-rules-no-limit`     | Just arrived's limit card on Wave's own rules: Sem limite chosen, no Ficam as             |
| `smart-rules-limit-chosen` | Just arrived, added over 1 week ago, after 25 and Mais tocadas: Limite, Agora follow      |

The page's other states (#2822) are in `src/canvas/smartPageStatesScenarios.ts`, on the same
Library:

| Scenario               | What it shows                                                                   |
| ---------------------- | ------------------------------------------------------------------------------- |
| `smart-rules-updating` | Just after saving 1 month: the old list faded, "Atualizando…" on the count line |
| `smart-rules-empty`    | "Favorita · nunca tocada": no cover, the sentence from the rules, Editar regras |
| `smart-rules-missing`  | Three songs missing from the phone: greyed, "· 3 ausentes"                      |
| `smart-rules-newer`    | A newer Wave's rules: "Esta playlist usa uma regra mais nova", Ver atualizações |

Release date, Duration, File quality and Plays (#2820) are in `src/canvas/smartSongRulesScenarios.ts`, on the
same Library (songs of 2021, 256 kbps, three to five minutes, played once), with Forgotten favorites
keeping "Favorita · lançada de 2015 a 2024 · com mais de 3 min · a partir de 256 kbps · tocada menos
de 3 vezes nos últimos 90 dias":

| Scenario                  | What it shows                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------ |
| `smart-rules-song-page`   | Forgotten favorites by those rules: its ✦ line names all five, wrapping              |
| `smart-rules-song-editor` | The editor: five rule rows, Data de lançamento to Reproduções, Agora, Salvar         |
| `smart-rules-song-add`    | Add Rule: Data de lançamento, Duração, Qualidade do arquivo and Reproduções built    |
| `smart-rules-released`    | Data de lançamento's card: Antes de, Depois de, Entre chosen, De 2015, Até 2024, OK  |
| `smart-rules-duration`    | Duração's card: Mais de chosen, 2 to 15 min with 3 min chosen, OK                    |
| `smart-rules-quality`     | Qualidade do arquivo's card: Sem perdas, Abaixo de, A partir de chosen, 256 kbps, OK |
| `smart-rules-plays`       | Reproduções' card: Menos de chosen, Vezes with 3, Contadas em with Últimos 90 dias   |

Genre, Artist and Album rules (#2819) are in `src/canvas/smartRuleListScenarios.ts`, on the same
Library with its songs filed under seven made-up genres in turn (Natal, Infantil, MPB, Rock, Indie,
Samba, Jazz). Never played keeps Nunca tocada and Gênero não é Natal, Infantil; Just arrived keeps
Qualquer uma with Artista é its six artists or Álbum é Night Ferry 1:

| Scenario                    | What it shows                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `smart-rules-genre`         | Gênero's card: Não é, the search, Natal and Infantil checked first, then the rest  |
| `smart-rules-artist-search` | Artista's card with "os" typed: only the artists it finds, the chosen ones checked |
| `smart-rules-album`         | Álbum's card: each album over its album artist, with its songs; Night Ferry 1 on   |
| `smart-rules-lists`         | The editor: Artista "é Night Ferry, Os Faróis e mais 4", Álbum "é Night Ferry 1"   |
| `smart-rules-genre-page`    | Never played's page: "✦ Nunca tocada · gênero não é Natal, Infantil"               |

Party Requests entries (#48) are defined in `src/canvas/partyScenarios.ts` and included in that
same registry. The canvas has no local server and no guests: each fills the party's store
(`src/party/party.ts`) with requests for Library songs, one shown as a YT Music stream, and the
network the start card reads (`src/party/partyServer.ts`). The guest's page is a static preview
with sample songs and no covers, `http://localhost:8099/guest.html?state=<state>`, where the state
is `join`, `browse`, `results`, `searching`, `quota`, `limit`, `offline`, `mine` (Your requests
open), `closed` or `invalid`. `lang`, `theme`, `fontScale` and `yt=off` apply too. It is built by
`node scripts/canvas/party.mjs` from the same catalogue, and the phone's page takes its styles from
it, so run that script after changing the page's styles or text.

| Scenario                                                    | What it shows                                                                    |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `party-menu`, `party-slot`                                  | The playing song's card with Party Requests, and its Now Playing slot            |
| `party-start`, `party-start-hotspot`, `party-start-no-wifi` | The start card on Wi-Fi, on the phone's hotspot, and off a network (Start off)   |
| `party-qr`, `party-pill`                                    | The QR code on the cover; the cover back with the pill counting waiting requests |
| `party-queue`                                               | Swipe right to approve, left to decline. Approved songs show their guest         |
| `party-end`, `party-ended`                                  | End's confirmation, and the toast that sums up the night                         |

Settings page names follow their route slugs: `library`, `appearance`, `layout`, `swipe-actions`,
`playback`, `history`, `followed-artists`, `disliked-songs`, `lyrics-and-tags`, `downloads`,
`accounts`, `developer` and `version-history`. Data targets use Core's `canvasTarget`; an absent
target leaves the route visible. Empty detail scenarios stay on their Library list, and empty player
and share scenarios stay on Home. Share Lyrics selects a song with nonempty indexed lyrics. The
artist tabs scenarios, except `artist-tabs-library-only`, turn YT Music on and keep a YT Music page
for the artist built from the snapshot (`src/canvas/artistInLibraryFixture.ts`): their Library songs
in Popular order with seven songs by other artists streamed under their name between them, the last
a favorite without a file. The `yt-artist-tabs` scenarios keep the same page under its made-up
browse id and open it as a YT Music artist page (`openYtArtist`, `ytArtistPageFixture`).
Both pages' About tabs show the page's placeholder awards. A browser reports "ResizeObserver loop
completed with undelivered notifications" when a measured list slot settles in the frame it's
measured (LegendList's About slots do); the canvas doesn't count it as a failure
(`src/canvas/canvasErrors.ts`), since the browser delivers the rest the next frame.

A scenario finds the row or button it opens from on screen, scrolling its list if needed, and
measures it. Under `?hold=reads` a scenario shows only its route, because its target and its
control never load. On an empty database the targeted scenarios, Sort (which an empty Songs
lacks) and `kind-cards` show their route without the state.

### The gallery

`http://localhost:8099/canvas/` is a static page (`apps/mobile/public/canvas/index.html`) that
shows every scenario as an iframe at the chosen device's size.

- **Registry.** The boot publishes Core's `canvasManifest` of the compiled registry on the root
  element's `data-canvas-manifest`. The gallery opens a hidden frame at `/?db=empty`, reads it
  and closes the frame, so its list can't drift from the registry. Reload the gallery after
  adding a scenario. The smoke test reads the same attribute.
- **Variants.** Language, theme, font scale, device and database controls reload every frame.
  The gallery keeps the variants in its URL, so reloading preserves them. Frame dimensions and
  defaults come from the same manifest. Frames load as they approach the viewport.
- **Comparing.** `?compare=<port>` puts each frame next to the same URL on another port. This
  compares `main` and a branch live, one dev server per worktree. Each frame links to its own URL.
- **Snapshot date.** It shows this server's `data/snapshot.json` date and warns when the copy is
  more than 7 days old. A missing date prompts the developer to run `canvas:snapshot`.

The gallery is a developer page outside the app and uses no catalogue text.

Agents use single-frame URLs, not the gallery.

## Fidelity: what differs from the phone

The canvas is close, not exact. Judge these on a phone:

- **Glass** is a CSS `backdrop-filter` blur with the tint, not the AGSL shader.
- **Animations.** UI-thread (Reanimated) animations run on the JS thread. Timing and smoothness
  are not the phone's.
- **Gestures.** There is no haptics, no predictive Back and no system Back gesture. The mouse
  stands in for the finger.
- **Safe-area insets** are simulated from the device profile. The phone's own cut-outs are not
  drawn.
- **Text.** Font rendering, line breaking and Android's font scale steps can differ by a pixel or
  a line. Font sizes and line heights grow by Android 15's own nonlinear curves for `fontScale`
  (`src/canvas/textScale.ts`); another maker's can differ. Text-layout metrics come from browser font and line measurements.
- **Image sharing.** Share lyrics and Share song draw their previews, including Skia's Story
  backgrounds; the colour picker draws and accepts mouse drags. PNG export, saving to the gallery
  and Android's image share sheet need the native `WaveShare` module. Save image and More show
  their existing failure toasts on the canvas; Instagram Stories and WhatsApp are absent because
  those apps are not available. Their covers come
  through the dev server's lookup, as under Covers.
- **Playback.** Nothing plays. The fake player holds the saved queue at a fixed position. The
  Magic Queue, YT Music, the mixes and anything else that needs a native service show their
  error or empty states.
- **Lyrics.** Audio files and sidecars are absent. The native lyrics stand-in reads text already
  kept in the snapshot's lyrics search index; other songs show the existing no-lyrics or lookup
  outcome. Share Lyrics uses those indexed lines. No lyrics are invented for the canvas.
- **Folders and Settings.** Wave no longer browses the Library by folder. `music-folders` shows
  the real scan-root settings instead. Native account sign-in, folder picking, file writes and
  downloads cannot run in the browser. The native stand-ins answer that YT Music, Spotify and
  the Wave account are signed out and the download queue is empty, so Settings pages
  render their existing signed-out, empty or failure states; Version History has its existing
  retry state in a local build.
- **Performance.** Speed on the canvas means nothing about the phones. Measure on the Xiaomi
  (`docs/agents/weak-phone.md`).
- **Settings insets.** The canvas places the Disliked songs empty state and Downloads content flush
  to the left edge; trust the 24 dp inset shown on Android.
- **Play and Shuffle labels.** The canvas collapses the captioned Play and Shuffle buttons and
  truncates their labels; trust the full labels shown on Android.
- **Menu play cards.** The canvas collapses a menu's play cards and truncates their labels; trust
  the full-width cards and labels shown on Android.

## Text

The canvas adds no UI text. Its stand-ins and scenarios have none, and their log lines take
`// not UI text: <why>`. The untranslated-text check also scans `.web.ts` and `.web.tsx` files,
and nothing under `src/canvas/` is in `TEXT_ALLOWLIST`. The gallery is a static page outside the
app and outside the check.

## Core

Core's `canvas.ts` holds the canvas's decisions, tested with `node:test`:

- **`canvasParams(search)`** reads and validates the URL's parameters, giving defaults or the
  error to show.
- **`canvasDevice(name)`** gives the frame size and insets of `s24plus` and `xiaomi`.
- **`canvasScenarios(entries)`** validates the registry and finds a scenario by name.
- **`canvasManifest(entries)`** gives the scenarios, devices and default variants that the boot
  publishes for the gallery and the smoke test.
- **`canvasTarget(rule, rows)`** picks the target row for a scenario's rule from plain rows:
  longest title, plain song, a playing one and the rest.
- **`applyPlayerSync(player, steps)`** is the fake player's list: it applies the player's
  `SyncStep`s to Core's `PlayerList`.

## CI

The mobile package's tests, run by CI's Checks job, export Android with source maps and without
Hermes bytecode or the Android SDK. The bundle guard reads that export's real module list and
rejects `src/canvas/` and `.web.ts(x)` files. It also checks that the list includes app modules,
so an empty export cannot pass.

The same Checks job also runs:

1. **Web export.** `expo export --platform web` proves the web build still compiles.
2. **Smoke test.** It serves the export, reads the compiled scenario registry and opens every
   scenario at the default variants on an empty migrated database with a headless browser.
   Up to four isolated contexts run at once. After the opener reports ready, the smoke test
   watches for late exceptions for one real second while waiting for fonts and two animation
   frames. It checks for pending font loads again before closing each context.
   Boot errors, uncaught errors and caught React render errors fail the check and name the scenario in the
   sticky Checks comment. A request to any other site gets an empty 503, so none can fail a build.

Run `pnpm --filter @wave/mobile canvas:export`, then
`pnpm --filter @wave/mobile exec playwright install --only-shell chromium` and
`pnpm --filter @wave/mobile canvas:smoke`. The export excludes the local public snapshot; the
smoke server supplies only dependency WASM and fonts. Each scenario uses `db=empty`, so the
browser runs the app's migrations on a new in-memory database. The browser's failure fixtures
run with `pnpm --filter @wave/mobile canvas:smoke:test`.

These steps follow the phone's path filter, including its shared theme, and a push to `main` seldom
repeats them (`docs/spec/build-and-ci.md` › Canvas checks). The headless-shell
download uses no Actions cache, so it leaves the per-app cache budget unchanged.

CI never sees the owner's data. It renders against the empty database, and a scenario whose rule
finds no row there shows its route without the state. That still passes.

## For agents and Impeccable

1. Start the canvas in your worktree (`pnpm --filter @wave/mobile canvas --port <free port>`),
   with a snapshot in place.
2. Open the scenario's URL in the browser preview at the device's size, and take a screenshot.
   Read the DOM for structure.
3. Critique against `apps/mobile/DESIGN.md` and the spec. Check the divergences above before
   calling something a defect.
4. Compare with `main` by running a second canvas from a `main` worktree on another port and
   opening the gallery with `?compare=<port>`.
5. A ticket that changes a screen adds or updates that screen's scenarios.

## Coverage

The first version covers:

- **Component states** on real data:
  - `song-card-open`
  - `song-card-open-long-title`
  - `song-card-more`
  - `album-card-open`
  - `sort-card-open`
  - `import-playlists-card-open`
  - `new-playlist-prompt-open`
  - `search-field` (empty, filled and focused)
  - `kind-cards`
- **Screens:** Home, Now Playing, the Library's pages, Playlists, Search, an album, an artist, a
  playlist and Settings. Named scenarios cover the player's lyrics and Up Next, every Library
  list, Music Folders and every Settings route (including both swipe editors).
- **The Skia screens:** Share lyrics, Share song and the colour picker.

After that, each ticket that changes a screen adds its scenarios.
