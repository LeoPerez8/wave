# Wave v1 — Spec

Status: draft for review · Owner: @LeoPerez8

## Problem Statement

I keep my music as local files on my Android phone (Samsung Galaxy S24+). BlackPlayer has the features I want from a local player — folder-based library, gapless playback, lyrics, an equalizer and a tag editor — but its look and interaction model feel dated next to Apple Music, whose structure, gestures and "Liquid Glass" materials I much prefer. Apple Music, on the other hand, does not exist as a local-file player on Android. No app gives me both.

## Solution

**Wave** is a personal, Android-only local music player with a BlackPlayer-grade local-file engine and an interface of its own. Apple Music (iOS 26 era) is the reference for how it should feel, not a template to copy. It indexes the music folders I choose, plays them gaplessly through a native audio engine with full system integration (notification, lock screen, Bluetooth), and records every play so that rich listening statistics can be built later.

v1 delivers the core player and library. v2 adds the advanced audio and library-management features (see Out of Scope).

**One screen per kind, filled by any source (#2577).** A screen is chosen by what it shows, never by where its data came from. An album, an artist or a playlist has one page, drawn from one source-neutral model; the Library and YouTube Music each only read their data into that model, and the page never asks which did, so a redesign of the page reaches every album, artist or playlist at once. What a playlist allows (editing one Wave owns, only playing one it doesn't) is part of its model too, decided in Core (`playlistAbilities`). Discover mixes and smart playlists are generated lists and keep their own pages.

**Where album and artist links lead (#2579).** Every tap that names an album or an artist (Search, an artist page's releases, a streamed song's Go to Album and Go to Artist, Now Playing, a shared link, New Releases, Stats, similar artists) opens the Library's page when the Library has it (an album by its title and a credited artist, an artist by name, as artist photos compare names), integrated while YT Music is on, so the Library album joins YouTube Music's songs. Anything else opens the YouTube Music page, which with YT Music off says it can't be read. Core's `pageDestination` decides, from the Library already in memory, so a tap never waits on a read before the page opens. Before the Library is in memory (the app just started), a tap reads only the rows under the names it carries, by index, and opens the YouTube Music page when that takes over 500 ms. If another tap comes or the screen is left meanwhile, that first tap opens nothing. An album matches only the same release: a deluxe or remastered edition is the album the Library has, but a re-recording ("(Taylor's Version)"), a single, an EP and a live album are releases of their own (Core's `sameReleaseTitle`, stricter than the `releaseTitle` that Search, artist pages and Stats group by), and so is a release with under half the songs the Library has of the album. A Various Artists compilation also needs the same year, or the same number of songs when a year isn't known; otherwise it opens the YouTube Music page. A tap that can't tell whose album it is (a shared album page's link carries no title, a guest's or a compilation's song doesn't name the album's artist) opens the YouTube Music page at once; when that page is read as an album the Library has, the Library's page takes its place, so Back doesn't return to it. Someone who has gone on to another screen isn't moved: it happens when they come back. A long press follows the same decision: an album the Library has opens the Library album's menu.

## Goal: fewer skips, more discovery

Wherever Wave picks the songs (Magic Queue, its Home section, DJ, Discover's mixes, playlist suggestions), it has one goal: **people skip less and discover more music**. This is the hill Wave climbs, one measured change at a time. Two numbers say whether a change went up:

- **Early-skip rate**, which should fall: of the songs Wave picked and played, the share skipped with Next within their first 30 seconds (Core's `MAGIC_SKIP_MS`).
- **Discovery rate**, which should rise: of the same songs, the share the listener had never played before and heard to the end.

Four more say why, or whether it lasted (#2904): **new songs heard to the end** (how well the queue takes its chances, apart from how many it takes), **discoveries played again by choice within seven days**, sessions with three early skips in a row, and the songs a session holds. Read every rate per listener too, as one can carry a total.

Read them together. Playing only old favorites lowers skips and discovers nothing; playing only new songs does the opposite. A change is an improvement when it moves one number the right way and doesn't make the other worse.

A spec or PR that changes how Wave picks songs says which number it should move, then compares the app log from before and after its release. Until there are enough plays to compare, call the gain a hypothesis. Magic Queue logs its plays (#2602; see "App log"), and `node scripts/queue-capture/magic-plays.ts <files from scripts/fetch-logs.sh>` prints them from a phone's log. They are the rates of the songs Magic Queue recommended; the song a queue opens on, which the listener usually picked, is counted apart. The other places have no measure yet.

## What belongs in the spec

- **It holds** product decisions and their reasons, limits and outside services' behaviour that the code
  doesn't explain, rejected alternatives worth not trying again, and the glossary.
- **It leaves out** the names of functions, stores and files as a description of the code, a step-by-step of
  what the code does, values a test or constant already holds (unless the owner chose them for a stated
  reason), and how something worked before.
- **In doubt, the text stays.** Don't cut for length alone. When the spec and the code disagree, report it.
- **Cited names survive.** A section, bold lead or story number that code or docs cite keeps its name.

`node --test scripts/ci/spec.test.ts` checks each file's size and the cited names.

## Map

Each area has its own file in [`docs/spec/`](spec/). Read this page, then the areas your task touches.
The code cites this file by a section's name, a bold lead or a story's number. To find one:

- **A section:** look for its name in the lists below. Where a section spans several files, the words in
  brackets say which part each one has. User Stories and Implementation Decisions were the headings over them.
- **A story:** use the story numbers at the end of each line. A letter (22a) follows its number.
- **A bold lead** ("Artist mixes", "Release secrets"): search the folder, `rg -ni "\*\*Artist mixes" docs/spec.md docs/spec`.
  With no match, search for the words without the asterisks.
- **A name with no heading or lead** in its area:
  - **Theme** is the "Theme follows the system" bullet in [visual-design.md](spec/visual-design.md).
  - **Dislike** is story 55a in [playlists.md](spec/playlists.md).
  - **Release date** is Playlist song sorting in [playlists.md](spec/playlists.md).
  - **Magic Queue** is story 29a in [magic-queue.md](spec/magic-queue.md).
  - **Logging** is [app-log.md](spec/app-log.md).

### YT Music, imports and links

- [yt-music.md](spec/yt-music.md): YT Music (search, streaming, explicit songs, integrated playback, off switch). Stories 67 to 78.
- [yt-music-downloads.md](spec/yt-music-downloads.md): YT Music (downloads, Free up space).
- [artist-and-album-pages.md](spec/artist-and-album-pages.md): YT Music (artist and album pages, Search online); Visual design (the Album page, album and artist menus).
- [importing.md](spec/importing.md): YT Music (playlist entries: YT Music, unavailable, unsearched); Importing playlists from a link; Importing BlackPlayer stats.
- [links-and-sharing.md](spec/links-and-sharing.md): Sharing playlists; Exporting to YT Music; Sharing a song; Opening a song link.
- [music-accounts.md](spec/music-accounts.md): YT Music (the YouTube account and native client); Spotify account.

### Playback, recommendations and lyrics

- [playback.md](spec/playback.md): Normalize Volume; Playback (queue, crossfade, transport). Stories 21 to 34.
- [now-playing.md](spec/now-playing.md): Playing from; Now Playing's long names; Mini player and Now Playing. Stories 35 to 46b.
- [magic-queue.md](spec/magic-queue.md): Playback (story 29a). Story 29a.
- [dj.md](spec/dj.md): DJ Jam; Playback (DJ, under story 29a).
- [discover.md](spec/discover.md): YT Music (Discover, Artist mixes, Genre mixes, candidate catalog, artist graph); Made for you; Streamed plays in Discover.
- [smart-playlists.md](spec/smart-playlists.md): Smart playlists' rules; Taking a song out.
- [playlist-recommendations.md](spec/playlist-recommendations.md): Playlist recommendations.
- [party-requests.md](spec/party-requests.md): Party Requests.
- [lyrics.md](spec/lyrics.md): Lyrics and genre; Lyrics online; Lyrics translation; Karaoke; Lyrics size; Lyrics on Android Auto; Sharing lyrics.
- [genius.md](spec/genius.md): Genius About; Genius annotations.
- [recognize.md](spec/recognize.md): Recognize.

### Look, Library, Home and Settings

- [visual-design.md](spec/visual-design.md): Visual design (colour, type, Theme, glass, cards); Further Notes (Glass on Android); Look and feel. Stories 60 to 66.
- [navigation-motion.md](spec/navigation-motion.md): Title in Back's row; Compact title; Shared flights.
- [touch-and-motion.md](spec/touch-and-motion.md): Swipe actions; Visual design (press, bounce, long press, drag handles).
- [state-changes.md](spec/state-changes.md): Shared controls and rows; Songs, their menu and playlists; Now Playing, party requests and sharing; The cover over a crossfade; Mini player, tab bar, toasts and menus.
- [state-changes-pages.md](spec/state-changes-pages.md): Theme, history and Stats changes; DJ and smart playlists; Artist, album and playlist pages; Library lists, genres and Search; Playlists, and rows named as their page; Offline, what plays rises; Home, Stats and Recap.
- [state-changes-settings.md](spec/state-changes-settings.md): Appearance, Looks and Downloads; Settings, accounts, History and Library Health; Storage and Music folders; Repairs on their rows.
- [looks.md](spec/looks.md): Looks.
- [home.md](spec/home.md): YT Music (pull to refresh); Visual design (Home's sections, cards and editor); Home tab and play history. Stories 57 to 59b.
- [library.md](spec/library.md): Artist photos; A title's version in sight; YT Music (selecting songs and rows); Visual design (the A–Z spine, sort buttons on lists, tab bar, Library shelf); Further Notes (Track identity); Sort menus; First run and library; Browsing (Library tab). Stories 1 to 20.
- [playlists.md](spec/playlists.md): Find in Playlist; Add to Playlist marks; Add to Playlist search; YT Music (favorites without a file); Visual design (the Playlist page); Playlist song sorting; Playlists and favorites. Stories 51 to 56.
- [search.md](spec/search.md): Search tab. Stories 47 to 50b.
- [stats.md](spec/stats.md): YT Music (counts and selecting in rankings); Play event shape; Recap; Streamed song counts; Streamed artist and album counts; Listening History.
- [stats-pages.md](spec/stats-pages.md): Stats' main screen; Time listened; A song's stats; Stats' pages (Songs, Genres, Habits, Discovery, Taste and Library).
- [settings.md](spec/settings.md): Settings (every page and its rows).
- [library-health.md](spec/library-health.md): Settings (Library Health, Swapped for You).
- [automatic-fixes.md](spec/automatic-fixes.md): Automatic fixes.
- [updated-genres.md](spec/updated-genres.md): Updated Genres.
- [language.md](spec/language.md): Language.

### Sync, build and app log

- [wave-account.md](spec/wave-account.md): Wave account and sync. Stories 79 to 87.
- [collaboration-and-orbits.md](spec/collaboration-and-orbits.md): Collaborative playlists; Other orbits and Public profile; Wave account and sync (collaborating, public profile). Stories 88 to 91b.
- [network.md](spec/network.md): Network.
- [security.md](spec/security.md): Security.
- [architecture.md](spec/architecture.md): Stack (mirrors the T3 Code mobile app); Modules; Cached artwork.
- [performance.md](spec/performance.md): Interaction deadlines (#2209); Performance rules; Fluidity.
- [app-log.md](spec/app-log.md): App log.
- [magic-queue-log.md](spec/magic-queue-log.md): App log: Magic Queue.
- [build-and-ci.md](spec/build-and-ci.md): Canvas; Build and CI (checks, builds, caches).
- [releases.md](spec/releases.md): Build and CI (rollback, signing, secrets, promotion, patch notes).
- [app-updates.md](spec/app-updates.md): Build and CI (update passes, over-the-air and native updates, What's New).

## For every area

### Platform and distribution

- Android only. Minimum Android 12 (API 31, required for native blur), target the latest SDK. Tuned for the Galaxy S24+ (120 Hz).
- App name **Wave**, application id `dev.leoperez.wave` (permanent).
- Personal use, sideloaded APK. No Play Store, so `MANAGE_EXTERNAL_STORAGE` (all-files access) is acceptable.
- The Library works offline; the online features are listed under Network. Wave has two backends, both Cloudflare Workers. The sync service (`apps/sync`) is behind the optional Wave account (see Wave account and sync) and asks Genius and show providers for signed-in phones, so Genius About and shows need the account too. The update service (`apps/updates`) serves releases to phones with no sign-in (see Build and CI). Nothing else in Wave needs either.

### Testing Decisions

- Never assert elapsed wall-clock time. Count work, measure thread CPU time or use fake timers.

- A good test exercises a module only through its public interface and asserts observable behaviour (resulting queue, counted/not counted, search results order, reconciled changes) — never internals. Tests should survive refactors of the implementation.
- **Primary seam — Core.** Every decision-heavy rule lives in Core and is tested there with `node:test`, run directly by Node's TypeScript type-stripping. Because Core has zero dependencies, these tests run anywhere, including environments without package-registry access. This is where most tests live.
- **Library store.** Migrations and the Home/play-count queries are tested in CI against a real SQLite database through Drizzle, seeded with fixture data.
- **Sync service.** Its routes are tested in CI against a local libSQL database. Merging is Core's, so the rules themselves are tested there.
- **Native module.** Kotlin JVM unit tests in CI for tag reading (small fixture audio files per format) and for scan diffing; Media3's test utilities for the player command/event mapping where practical.
- **UI.** Each ticket has acceptance criteria verified manually on the S24+ using the CI-built APK. The canvas (`docs/canvas.md`) shows a screen before merging, and CI's smoke test opens every canvas scenario and fails on an error; it checks that screens render, not how they look.
- Prior art: none yet (new repository). The first ticket establishes the test setup for each seam.

### Out of Scope

- v2 features: equalizer and presets, tag editor, smart playlists, M3U export, Last.fm scrobbling, home-screen widgets, album artwork download, statistics/metrics screens (v1 only records the data).
- For Normalize Volume: a limiter, true-peak measurement, a user-set target or pre-amp, a Track/Album/Auto choice in Settings, any UI for measuring progress or a song's gain, writing ReplayGain tags into files (Wave's own downloads included), syncing measurements between phones, and reading `iTunNORM`.
- iOS and web, except the LAN-only party page served by the phone. Windows and Linux have their own spec, `docs/spec-desktop.md`.
- Streaming services other than YouTube Music (see YT Music), cloud libraries, network shares. Spotify is only read for playlists to import, and nothing streams from it.
- Uploading audio to the Wave account, a web view of it, and signing in with anything but Google.
- For collaborative playlists: collaborating with people on YouTube Music or mirroring a playlist there, public playlists, finding other users outside an invite, moderation, a realtime channel, system notifications for changes, and editing on the desktop.
- Play Store distribution.
- Chromecast / casting; Android Auto beyond what Media3 provides for free. Android Auto is one of the two primary listening scenes, so a browsable Auto library is the first v2 candidate.
- Languages other than English and Brazilian Portuguese, and a language picker inside Wave (see Language).

### Further Notes

- **Development environment constraint:** the agent session working on this repository cannot reach the npm registry or the Android/Gradle repositories. GitHub Actions is the build and test environment of record; Core's zero-dependency design keeps its tests runnable inside the agent session as well.
- Library sizes in the tens of thousands of tracks are the design target for scan batching, list virtualisation and query indexes.

## Glossary

- **Track** — one song in the library: an audio file on this device, or, while signed in to a Wave account, a missing song.
- **Song** — what plays count for (#2468): one recording, however it was played. Its file while it has one, the videos it was streamed or downloaded from, its recording keys and its credit make it one song, so a song deleted and downloaded again, or a stream and its download, is one song with all its plays. Every count and ranking counts songs (#2471). See Track identity.
- **Wave account** — an optional sign-in (with Google) that keeps the Library's song list, playlists, favorites, play history and preferences on Wave's sync service, so another phone signed in to it gets them back. It never holds audio. _Avoid_: YouTube account (that's YT Music's sign-in), cloud library.
- **Public profile** ("Perfil público") — a Wave account's synced switch, on by default, that lets the other Wave accounts see its name, photo and orbit summary and play a Magic Queue its taste guides. The **orbit summary** is what the phone sends for it: In your orbit's 9 songs, the strongest scores of the taste profile and the latest dislikes. _Avoid_: public account, sharing, social profile.
- **Collaborative playlist** — a playlist several Wave accounts edit. Its **members** are those accounts; its **owner** is the member who made it collaborative, or the one it passed to when that account was deleted; an **invite** from a member, found by the account search, is the only way to become a member. _Avoid_: shared playlist (Share copies a playlist out to YT Music or Spotify), collaborator.
- **Recording key** — what makes two songs on different phones the same song for a Wave account: the album's identity (album title + album artist), the normalised title, and the disc and track number when the file has them. Length within 3 seconds only breaks a tie. Core's `recordingKey` decides.
- **Missing song** — a Track the Wave account has but this device has no file for. It shows in the Library, dimmed, and tapping it downloads it. _Avoid_: ghost track, remote track.
- **Favorite without a file** — a favorite of a song this device's Library doesn't have: a YT Music song starred, or a starred song that left the Library. It's kept with the song as a playlist entry keeps a song without a file (a YT Music song, or an unsearched song for one with no video), shows in Favorites and Home's Favorites like any favorite (not in Android Auto, which lists only songs with a file), counts in the Library's Favorites entry as the list shows it (once, so removing a download changes no count; #2454), plays by streaming, and syncs with the Wave account. A star marks a song (#2474), not a file, so when the Library gets the song it is the same starred song and nothing moves. _Avoid_: pending favorite.
- **In Library** ("Na Biblioteca") — the artist page's tab that holds the artist's albums in the Library and only the artist's songs in the Library, meaning a Track (with a file, or a missing song) or a favorite without a file. The YT Music artist page has the tab too (#2049). _Avoid_: Saved ("Salvas"), Offline, Downloaded.
- **non-D** — short for non-downloaded; a song this device has no audio file for: YT Music songs, unsearched entries and missing songs.
- **Unsearched entry** — a playlist entry for a song a Spotify import listed, or for a song without a video id that left the Library (Delete, Remove from Library, a signed-out scan), and nothing has searched on YouTube Music yet. It keeps what Spotify listed (title, artists, album, length, Spotify's cover), or what the Library knew of the song (no cover), as an unavailable entry does, and is stored the same way: no new column, no video id, marked unsearched. It looks, plays, queues and joins playlists as a YT Music entry does, and Wave searches it when it's about to play, or in the background while Wave runs (the background fill). Found, it becomes a YT Music entry in its place; not found, an unavailable entry; a search that fails leaves it unsearched. _Avoid_: pending song, placeholder.
- **Unavailable entry** — a playlist entry for a song a playlist import couldn't find: no match on YouTube Music or in the Library, or a Spotify local file with no artist, which is never searched. It keeps its place and what the source listed (title, artists, album, length, and Spotify's cover when there is one), shows dimmed with why ("Not found online", "Local file on Spotify"), never plays, and becomes the Library's song once the Library has it. _Avoid_: missing song (that's a Track with no file on this phone), not-found song.
- **Look** — a named copy of every Settings › Appearance option: the mode, the theme choice (backgrounds, primary, secondary and the app icon), Colour at the Top of Pages, the Now Playing background switch and the Glass settings. Saved from the Appearance as it is and applied later, which copies the options back. "Theme" stays the colours section inside Appearance. _Avoid_: theme, preset, skin.
- **Album** — tracks grouped by album title + album artist.
- **Credit** — a track's artist tag as written ("Ariana Grande, Doja Cat"); rows show it as is. A tag with several values (Vorbis comments, ID3v2.4) gives one credit per value, shown joined with commas; separate values always name separate artists.
- **Artist** — one artist a credit names. A track belongs to every artist its credit names, so the Artists list, Search, Android Auto and artist photos list individual artists, and a collaboration counts for, and shows on the page of, each of them. "feat." / "ft." / "featuring" (bracketed or not) always separate artists. `,` `·` `;` `/` "with" " x " "&" and "and" separate them too, unless that part of the credit is an artist in the Library on its own: some track's whole credit (or the part of it before a feat.) is exactly that name and none of its names is credited alone anywhere (alone, featuring someone, or in a list). So "AC/DC" and "Simon & Garfunkel" stay whole. A list is never one artist: names separated by `·`, `;` or commas, or that name someone twice or two MCs or DJs. "Ariana Grande, Doja Cat" is always two. Only names Core knows to be written with a comma ("Tyler, The Creator", "Earth, Wind & Fire"), "Jr." and "10,000" keep theirs, inside a list too. An "A & B" collaboration whose artists have no other song stays one artist until one of them does. Names are trimmed, and a name credited twice counts once (case and spacing aside). Core's `creditSplitter` decides; the split is recomputed when a scan or a deletion changes the Library's credits. Listening stats follow the credit too: a counted play of a collaboration counts in full for each artist it names (Stats' artist rankings, Home's Most played artists, the artist page's Stats block), while album rankings and Library-wide totals count it once. The artist page's "X of N songs" counts both over the songs whose credit names the artist (not songs that are only on an album filed under them). A deleted song's plays keep counting for every artist it named while that artist is in the Library, whether or not its album still is. An artist that leaves the Library (every song of it deleted, say to download them again) gets those plays back when a song of it comes back: the song keeps its credit under each artist's name (case and spacing aside, as the Library named the artist: a collaboration that was one artist waits for that one artist) until then (`song_artists`). An album gets its deleted songs' plays back the same way, when an album with its title and album artist returns (the song's album key). The update that brought this in gave back what earlier deletions lost, from each deleted song's last play (its credit and recording key), once (#2464).
- **Primary artist** — the first artist a credit names.
- **Go to Artist** — on a song or album credited to one artist, Go to Artist (the long-press menu, the selection bar) and the artist lines of Now Playing and an album's page open that artist. Credited to several, they open the artist choice card, listing each credited artist in credit order; picking one opens their page. The artist page you're on is left out, and a choice of one opens straight away. In selection, Go to Artist shows only when every checked item has the same set of artists. Core's `itemActions` and `artistLink` decide. A streamed song (a YT Music song, not downloaded) links to its artists too while YT Music is on, Now Playing's artist line and Go to Artist in the YT Music song's menu, and opens them integrated: a name the Library has (compared as artist photos compare names) opens their Library page, any other the YouTube Music artist page. Credited to several, the artist choice card lists them in credit order, the YouTube Music ones with "YouTube Music" under the name. The artist page you're on is left out here too, a YouTube Music artist page included (by the name it was opened with); when it's the song's only artist, the menu has no Go to Artist, as for a Library song. While Now Playing covers the app you're on no page: the menus, the swipes, the slots and the artist line over it lead to every artist and album of the song, and a link to the page already underneath closes Now Playing to reveal it, without opening it again (#2894). With YT Music off the link is gone. Core's `streamedArtistLink` decides. Checked beside other songs or albums, a streamed song is by the artists its link resolves to (a name the Library has is that Library artist), so Go to Artist shows when every checked item shares them and leads where the first streamed song's link does.
- **Album artist** — the artist an album is filed under: the first artist its album artist credit names (the credit falls back to the track's; "Various Artists" for compilations). The album shows under that artist's Albums and under the other credited artists' Appears on.
- **Genre** — an alternative grouping of tracks.
- **Brazilian Funk** (Funk Brasileiro) — the genre family for funk carioca, baile funk and related Brazilian styles.
- **MPB, Samba & Pagode, Sertanejo, Forró & Axé** (MPB, Samba e Pagode, Sertanejo, Forró e Axé) — the other Brazilian genre families, each its own mix (#2102).
- **Noise** (Ruído) — the category for sleep noise (white noise, rain, a fan), which isn't music: it is outside the genre families, and what Wave picks (Magic Queue, DJ, mixes) leaves it out unless it starts from it. See "Lyrics and genre".
- **Style** — a group of genre tags that sound alike, finer than a genre family (Heavy: Nu Metal, Alternative Metal, Rap Metal; Soft / acoustic: Soft Rock, Pop Rock, Acoustic), so a seed's style tells its sound apart where its family can't. Core's style table sits beside the families (`genreStyle`); a family that doesn't split keeps one style of its own. A generic tag ("Rock", "Alternative", "Pop") and a Deezer profile (always coarse) know a family only, never a style, and Wave doesn't guess a style from a family. _Avoid_: sub-genre, subgenre.
- **Folder** — a directory on this device. The index records the folder each track is in, and scan roots and excluded folders are folders, but the Library doesn't browse by folder.
- **Playlist** — a user-made, ordered list of tracks; with YT Music, it can also hold YT Music songs the library doesn't have yet (YT Music entries), streamed until the library has them. Each entry points at a song (see Song identity) and plays its file, else its stream, else a YT Music search.
- **Scan root** — a folder Wave indexes; **Excluded folder** — a folder under a root that Wave ignores.
- **Library scan** — walking the scan roots and reconciling files with the index (full on first run, incremental afterwards).
- **Play context** — what a playback was started from (album, artist, playlist, genre, search, all songs, favorites, home section). Plays recorded before the Library lost its Folders entry may say folder; they load and count like any other.
- **Queue** — the ordered list of tracks to be played, including the current one and **Up Next**.
- **Slot** — one editable button place in Now Playing. There are seven: five **footer slots** under the transport and two **transport slots**, one left of Previous and one right of Next. A slot holds one action or nothing (None). Story 46b.
- **Shuffle kind** — how shuffle orders Up Next, chosen on the shuffle card (a long press on any shuffle button, a Now Playing slot's included) or in Settings › Layout: **Real Shuffle** (every order as likely, the default), **Smart Shuffle** (the most played songs spread among the rest) or **Even Shuffle** (artists take turns, never twice in a row, then genres, then a lone artist's albums). See story 25a.
- **Orbits** ("Órbitas") — Home's person picker and 3×3 song grid. Mine ("Minha") shows the nine songs with the most counted plays in the past 14 days when nine qualify. Most played ranks all time.
- **Other orbits** ("Outras órbitas") — the public profiles the owner chooses in Orbits. Picking a person changes the grid. Tapping a song starts a Magic Queue guided by that person's taste, without teaching the owner's profile. _Avoid_: friends, following, people you follow.
- **From your library** — the personal source in Home's Playlists section ("Da sua biblioteca"): those played in the last 14 days first, then the most played of all time. Playlists only. _Avoid_: top playlists, your playlists.
- **Made for you** ("Feitas pra você") — the smart playlists in Home's Playlists section, one card for each that has songs. _Avoid_: for you, recommendations, mixes.
- **Smart playlist** ("Playlist inteligente") — a playlist Wave builds on the phone from the Library and the owner's listening and keeps up to date by itself, such as Just arrived ("Chegaram há pouco", the songs added in the last 30 days). Nobody creates, renames or deletes one: it exists, it plays. Forgotten favorites, Just arrived and Never played follow **rules** the owner can edit. _Avoid_: auto playlist, generated playlist, mix.
- **Rules** ("Regras") — what lets a song into an editable smart playlist: rules on a field ("Last played", "Date added", "Favorite"), matched all together or any one ("All rules" / "Todas as regras", "Any rule" / "Qualquer uma"), with a limit that keeps some of them. **Edit Rules** ("Editar regras") opens the editor; **Restore Original** ("Voltar ao original") goes back to Wave's own rules, its **original** ones. _Avoid_: filters, criteria, conditions.
- **Throwbacks** ("Lembranças") — the smart playlists of what the owner played most in this same week some time ago, one per step: 1, 3 or 6 months, or 1, 2, 3… years ago ("Throwbacks · 1 year ago" / "Lembranças · há 1 ano"). Steps appear and leave by themselves as the days move. _Avoid_: Retrospectiva (that is Recap), memories, on this day.
- **Magic Queue** — a queue that keeps adding songs from the Library and YouTube Music on its own, 10 at a time, and learns from what you skip, favorite, download, play through and edit. A session starts from a seed the owner picks (a song, playlist, album or artist, or the tiles selected in DJ), or continues a queue that reaches its last song, seeded from the list it started from or its last loose song. It lasts until something else plays. A song tapped in Search or opened from a link plays with the same kind of session behind it, but the owner asked for a song, so the phone calls that queue **Related** ("Related · from <song>"), never a Magic Queue. The desktop app still heads it "Magic Queue · from <song>" until #1228. _Avoid_: radio, autoplay.
- **Discovery** ("Descoberta") — Stats' page on how much of the last 30 days' listening was new, the artists it brought and where the plays came from. _Avoid_: Discover (the section of recommendations).
- **Habits** ("Hábitos") — Stats' page on when the owner listens this year: hours, days, the streak and records. _Avoid_: routine, activity.
- **Taste and Library** ("Gosto e biblioteca") — Stats' page on how old the music heard is, how much of the Library was heard and on which device. _Avoid_: taste profile (what recommendations learn from).
- **Musical age** ("Idade musical") — the age Taste and Library gives the owner from the release years they play most. _Avoid_: listening age.
- **DJ** — the screen where the owner picks the artists, albums and genre families a Magic Queue starts from, and how it should behave (Adjust). Its queue is a Magic Queue; DJ is not a kind of queue. _Avoid_: radio, station, tuner, mixer.
- **DJ tile** — one selectable item of DJ's grid: an artist (a circle), an album (a square) or a genre family (a square).
- **DJ seed** — the selected tiles a session was started from.
- **Party Requests** (Pedidos da festa) — guests on the phone's Wi-Fi or hotspot search its Library on a local page opened by QR code. Separate from Jam.
- **Jam** — DJ's other mode, where the owner picks 2 to 6 people (themselves included or not) instead of artists, and Play starts a Magic Queue that blends their taste. "Jam" is the name in both languages. _Avoid_: party, group session, blend, listen together.
- **Taste member** — one of the people whose taste a Magic Queue follows (`MagicSession.tasteMembers`): another Wave account, with the orbit summary the session started from, or the owner. One account is Other orbits; 2 to 6 members are a Jam. _Avoid_: participant, guest.
- **Taste profile** — what the owner likes beyond one Magic Queue session: a score for each song, artist and genre family, derived from the play history, favorites, downloads and dislikes (a dislike counts against its song's artists), each signal losing half its weight in 30 days. It keeps no state of its own, so it syncs with the history. _Avoid_: taste model, preferences.
- **Candidate catalog** — the YT Music songs YouTube Music has already shown Wave (its radios and artist pages), up to 5,000, each with its metadata and whose radios brought it (their seed artists), kept on the phone so recommendations can be built without the network. A cache: not synced, rebuilt as Wave reads YouTube Music. _Avoid_: song pool, candidate cache.
- **Artist graph** — which artists are close to which, derived from what Wave already keeps: who shows up in whose YouTube Music radio (the candidate catalog), the artists a saved YT Music artist page lists as "Fans might also like", and the artists the owner plays one after another. No request and no storage of its own. _Avoid_: artist map, similarity graph.
- **Recommendation snapshot** — the last completed Library index, candidate catalog, artist graph and playlist favorite/download flags. Derivation runs in the background; recommendations never wait for a snapshot part, including on a cold start. A source write queues a new derivation without discarding the last result. Core's `snapshotAsk` decides when to read again. _Avoid_: recommendation cache, shared source.
- **Play event** — one record per time a track starts playing, with how long it was listened to and how it ended.
- **Counted play** — a play event that counts towards play counts: listened to for more than 15 seconds, or, for a song of 15 seconds or less, played to the end. Each play event counts at most once, however long it goes on, for its song: from any of its files, past or present, or streamed.
- **Removed play** — a play the owner took out of Listening History. Its record stays, but it counts nowhere: no total, list or recommendation reads it, until Undo brings it back at its time. _Avoid_: deleted play.
- **Recap** — a Wrapped-style look back at one calendar month or year of listening (local time), computed on the phone from counted plays and watched as full-screen stories. A month has one once it has ended and holds at least 3 hours of counted listening; a year from 17 December with at least 20 hours (see "Recap"). _Avoid_: Wrapped, summary.
- **Sidecar** — a `.lrc` lyrics file beside an audio file (`Song.lrc` or `Song.mp3.lrc`).
- **Show** — one upcoming show by a followed artist in the owner's country, listed by one or more ticket providers.
- **New release** — a single, EP or album by a followed artist dated within the 30 days before the follow, or later, with no counted play of any of its songs and not hidden.
- **Follow** — the owner's wish to hear about one artist's news, at a **follow level**: **releases** (new releases only; "New music", "Novas músicas") or **shows** (new releases plus upcoming shows in the owner's country; "New music and shows", "Novas músicas e shows", without the country, which the Country row shows). An artist is followed once, whichever page it was followed from. _Avoid_: subscribe, favorite artist.
- **Follow suggestion** — an artist the owner plays or keeps and doesn't follow, offered in the Suggested section of Settings › Followed Artists to follow in one tap: first those with counted plays in the last 90 days, then the other played artists by all-time counted plays. A **light listener**, whose most played artist has 10 all-time counted plays or fewer (Core's `LIGHT_LISTENER_PLAYS`), gets one list instead, from what they keep: by score (each of the artist's Library songs is worth 1, and each playlist, Favorites included, adds 1 per song of theirs it holds, a song counting once per playlist even when it's there both as a YT Music entry and as its downloaded Library copy), then counted plays, then name. Their reason line reads "8 songs in your Library · 4 in playlists" (pt-BR "8 músicas na biblioteca · 4 em playlists"); with no Library songs, "4 songs in playlists" / "1 song in a playlist" (pt-BR "4 músicas em playlists" / "1 música em uma playlist"). The owner can dismiss one (×), and a dismissed artist is never suggested again. _Avoid_: recommended artist.
- **Favorite** — a starred track (Apple Music's star).
- **Dislike** — a mark on a song that keeps it out of what Wave picks on its own (the Magic Queue, Artist mixes, Genre mixes, Discover). The song still plays when the owner picks it. Dislike and Favorite exclude each other. The UI says "Dislike" ("Não gostei") and "Remove dislike" ("Remover não gostei"); Settings lists them under "Disliked songs" ("Músicas de que não gostei"). See stories 55a and 55e. _Avoid_: block, hide, ban.
- **Artist image** — the circle an artist is shown with: their **artist photo** (downloaded online, see Artist photos) when there is one, else the cover of the album that represents them, else their initial.
- **Now Playing** — the full-screen player; **Mini player** — the floating glass pill above the tab bar; **Toast** — a line with an optional leading icon on a small glass pill at the top of the screen, just under the status bar, that goes away on its own, or on a tap or a swipe up.
- **YT Music song** — a song found on YouTube Music rather than in the Library. It is identified by its YouTube video id (`yt:<videoId>` wherever a track id is expected, so it can't collide with a Library id), can be streamed or queued, and becomes a Track only once it's downloaded into the Library. A YT Music song the Library already has (see YT Music) is never offered as one. _Avoid_: online track, remote track, stream.
- **Community playlist** — a YouTube Music playlist made by one of its users, not by an artist or by YouTube Music. The UI says "Community playlists" ("Playlists da comunidade") in Search.
- **Recognize** — naming a song Wave hears: it listens for up to about 30 seconds, fingerprints the audio on the phone and asks Shazam's recognition endpoint what it is, with no server of Wave's in between. The UI says "Recognize Song" on its button and never names Shazam. A session keeps no audio and no signature. Each match is kept in Recognized songs, on this phone only and never synced, and the latest tile match also stays with its notification so a tap can show it (see "Recognize"). _Avoid_: Shazam (for the feature), identify, song search.
