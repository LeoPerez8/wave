# Architecture

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections.

## Stack (mirrors the T3 Code mobile app)

- pnpm monorepo. Expo (SDK matching T3 Code), React Native, React, TypeScript strict with erasable-syntax-only, Expo Router, uniwind (Tailwind), Effect, Legend List, Reanimated, Gesture Handler, React Native Skia, expo-sqlite + Drizzle ORM, expo-haptics. Linting with oxlint and formatting with Prettier.
- Code, UI copy, docs, issues, PRs and commits are in English.

## Modules

1. **Core** (workspace package, pure TypeScript, **zero runtime dependencies**). Holds all decision-heavy domain logic behind a small public API, so it can be tested anywhere with plain Node. Each feature's own section says what it decides; these need a word here:
   - _Queue engine_ — a pure state + command reducer that outputs the ordered list the native player should hold. When the queue has more than 100 songs that list is a window around the playing one (#840), so the media session's work on the main thread stays small however long the queue is. The whole queue stays in JS and Core, and Android Auto's queue shows the window. With Repeat All the window wraps through the queue's start. The resume snapshot also holds the whole queue (#841): resumed before JS is up, the service starts JS headless, so the window doesn't end at its last song, and JS picks the whole queue back up when the player holds only songs of it. A player holding a song the saved queue doesn't have keeps its list, and the saved queue is dropped. A queue change writes only the parts it touched, so a skip serialises nothing.
   - _Library model and scan reconciliation_ — an album is its title plus its album artist, with an album-artist fallback and compilations. Sorting ignores articles and accents. A moved or renamed file is matched by the same size, duration, title and artist, so history and favorites carry over.
   - _Crossfade_ — the setting's range and steps, and the overlap it plays for (`crossfadeDuration`; which song changes fade is the playback service's call: only a song ending on its own into another); the play tracker keeps the outgoing song's play going until its fade ends (`trackPlays`, `fadeEnded`), and ends it there too when the player tells the end of the fade before the song change, as it does for songs Smart Crossfade joins with nothing left to fade. The player says which entry's fade ended, and Android numbers each fade, so a late end isn't taken for the same entry played again (#2754).
   - _Resume on reconnect, Buffer and Normalize Volume_ — Core holds the rules and the playback service mirrors them in Kotlin, since it plays without JS.
   - _Imports_ — the M3U import resolves absolute, relative and `file://` entries and Windows separators, and matches them to Library tracks by path without regard to case, as Android's storage is.
   - _Recommendation engine_ — one ordered-radio ranking for Magic Queue, Artist mixes, Genre mixes and playlist suggestions. Radio position leads; known genre affinity, taste, session signals and popularity adjust the score. Android Genre mixes check the song's family before ranking; other rankings treat unknown genre as neutral. Seeds are drawn from distinct artists, weighted to plays or recent additions.
   - _Sync_ — the merge rules, which the app and the sync service share, so both sides always agree (see "Wave account and sync").
2. **Native player** (local Expo module, Kotlin, Media3). A `MediaSessionService` hosting ExoPlayer, so notification, lock screen, Bluetooth/headset buttons, audio focus and becoming-noisy handling come from Media3. The JS side owns ordering (from the queue engine) and pushes the ordered item list; the native side plays it gaplessly and reports state, position and song changes. Native shuffle is not used.
   - A song change made before JS's last command is ignored and a later one is followed; a song that ended just before a sync takes the queue where the player went (#2646).
   - Crossfade opens the next song on a second ExoPlayer well before the overlap. At the handoff that player becomes the media session's, with no seek, while the one it replaces fades the outgoing song out, so the media session, notification, queue sync and Android Auto still have one current song. The service fades without JS too.
   - Normalize Volume's gain is a processing stage in each player's audio sink (where an equalizer, v2, would slot in), under the player's volume, which stays the crossfade's. So a fading song's fade and its gain multiply, and it can boost above 0 dB, which the player's volume can't. The gain changes at each song's first sample, gapless playback included; turning the switch moves the playing song to its new level at once, while a gain learned mid-song applies from the song's next start.
   - Position reports cross to JS every 500 ms only while a consumer asks (active, visible Now Playing or connected-car lyrics), and wake no playback-state listeners. Play history counts from event timestamps and saves ongoing progress every 15 seconds without requesting position reports.
   - **A play's start position (#2412).** A play can start its song at a position, so nothing of the song's start is heard (a lyric line found in Search plays from there). The position goes with the step that loads or moves to the song, never a play followed by a seek. It survives a wait for a streamed song's search. A change of song before the song loads (a skip, another play, the entry gone) drops it, and a tapped song passed over (Don't play explicit) gives way at its start. Undo of "New queue playing" puts the old queue back where it was, as for any play.
3. **Native scanner** (same Kotlin module). Walks the scan roots minus exclusions, reads tags with a JVM tag library that also supports writing (needed by the v2 tag editor), extracts embedded artwork once per unique image with a small colour palette for the Now Playing tint, and finds sidecar `.lrc` files. It streams results to JS in batches, one save transaction each, and rescans only files whose path, modification time or size changed. The same module holds the YT Music client (see YT Music).
4. **Library store** (app, Drizzle on expo-sqlite). The single owner of the schema and migrations. Home sections and play counts are queries over play events.
   - _What the Wave account needs._ Nothing syncs from the store itself; it keeps what sync works from. This install's phone id is random and never changes. A missing song is a Track without a path; song lists, playback, the scan, imports and lookups read only Tracks with a file. Stats counts its plays and shows it dimmed (#3358); Recap leaves it out. Plays of songs deleted before recording keys existed have none and stay on the phone.
   - A playlist lists its entries by a fractional order key made on the phone that added or moved them, then by the entry's sync id, instead of a position.
   - A removal leaves the row as a tombstone, which no list, count or total shows. A phone never stamps two changes of one row with the same time: a change made in the same millisecond as the last one takes the next.
   - A play event's sync id is the same on every phone. An imported BlackPlayer play's is made from its song and its place among that song's imported plays, so importing the same stats on two phones uploads them once. The play going on now waits to go up until it ends.
5. **App services** (app, Effect). Wrap the native modules as typed services and event streams; orchestrate scans (core reconciliation → store); drive the queue engine and sync it to the native player; record play events through the classifier; persist and restore playback state.
6. **UI** (app, Expo Router). Tabs the owner arranges — Home, then any of Library, Search and the Library's sections (Search rendered as a separate glass pill; see "Editable tab bar"). A custom glass tab bar, a floating glass mini player and a full-screen Now Playing presented over the tabs with an interactive drag-to-dismiss gesture. Detail screens for album, artist, playlist and genre. Settings, a list of pages (see "Settings").
7. **Sync service** (`apps/sync`, Cloudflare Worker, Turso). Checks Google ID tokens, holds sessions, merges pushed rows by Core's rules, serves pulls, asks Genius and show providers for signed-in phones and deletes accounts. The app hears of local changes, pushes and pulls, and translates local ids to recording keys through the store (see "Wave account and sync").

## Cached artwork

The scanner keeps the original embedded artwork, a thumbnail (long side at most 300 px) and a medium
JPEG (at most 640 px) for each image. Every screen picks by the physical pixels it shows: the thumbnail
through 300, the medium through 640, otherwise the original. A playlist's own image is a pair of files,
so above 300 it shows the large one. Artist photos take precedence. A size not there yet shows the next
larger one. Now Playing and image captures use originals. Libraries from before the medium covers get
them from their cached originals, without reading audio tags again.

**A mosaic is one image (#2699).** On Android a playlist's four covers show as one image once all
four are kept on the phone, so a visit loads one image instead of four. The mosaics stay in the app's
cache, up to 96 MB with Auto's, and the ones unused longest go first. With a cover missing or not yet
kept, or an image that can't be drawn, the four covers show as separate images for that visit, and the
one image is drawn unseen for the next: every later visit, also after a restart, shows it from its
first frame. No visit loads or mounts more images than the four separate covers did, and a mosaic for
Wave's own screens never downloads a cover. When covers change, those still in the mosaic stay drawn
and the others start blank until they load, so a recycled row never shows another playlist's. Image
captures, the web canvas and a mosaic over 1536 px always use the four.

An online entry's cover in a playlist cover (page, grid, large card, Home, Search, menus)
asks for the physical pixels it shows, a mosaic's cover for half the side. The stored address
never changes; the sharper ones are worked out from it. YouTube Music's image server takes the
size in the address, and is asked nothing when the stored cover is already as large. Spotify's
300 px album cover has a 640 px one at a related address; other Spotify images and other hosts
stay as they are. A video thumbnail is drawn only from its 16:9 sizes, cut to their centre square:
YouTube's 4:3 ones (hq, sd) carry black letterbox bars above and below (#2451). hq720 and maxres
crop to 720 px, and more videos have hq720, so it's asked first; mq crops to 180 px, and every
video has it, so a list row takes it and it stands in under the others. The stored cover shows
underneath until a sharper one loads, and stays when none does, so a sharp cover needs the network
or the ordinary image cache and no new storage.

**Keeping streamed covers (#2539, #3094).** The phone keeps the best cover shown for a
Library file, star or personal playlist entry (imports included), and for its album. A
counted play also qualifies for offline artwork. After 30 days without another play or
use of the image, that copy can expire unless still kept. Browsing and skipping alone
do not qualify. Audio downloads are independent. Larger displays can upgrade the saved
image online. Kept covers remain available offline and with YT Music off, when Wave
makes no provider requests.

Daily maintenance while Wave runs reclaims unused images on existing installations too.
An unreferenced cover, including one fetched ahead of playback, gets seven days. The
current queue and shared copies still needed elsewhere stay. Playlist images chosen
by the listener, audio, history and genre evidence are outside this cleanup.

Home, History, lists, Stats, Now Playing, Recap and share images repair gaps as they appear.
A song can reuse earlier artwork or a cover from the same album title and artist across
editions. A real video supplies a thumbnail. With no cover or video, Wave can look up a
confident title and artist match through the shared YT Music search allowance, including on
cellular. A synthetic song id never goes to YouTube. Past Recaps open immediately and update
as covers arrive. When sharing, a missing lead image gets three seconds before the native
prompt offers Retry or Share anyway.

**A video's album cover (#2451).** Wherever a cover is a video's thumbnail, it shows the square
cover of the album YT Music files the video under once that is known, Now Playing's cover too.
Each video is looked up once, on free turns once the screen settles, so no screen's opening waits
on it, and a row flicked past is given up until it shows again. The phone keeps what it found, a
video without an album too (not synced, the 2,000 newest). A lookup it couldn't make (offline,
YT Music off) is asked again when the cover shows again, one whose read failed on a later launch.
Until then, and for a video without an album, the thumbnail's centre square shows.

Android Auto takes artwork only as content URIs, so a playlist's online covers reach it through
Wave's artwork provider, which fetches only from YT Music's and Spotify's image hosts, into the
app's cache, where the OS can reclaim it. With an online tile that can't load, a mosaic shows its
first cover that can, and nothing but Auto's placeholder shows when none can. Song rows in Auto
stay without an online cover. The media session's bitmap loader caps decoding at 640 px for the
notification and Android Auto.
