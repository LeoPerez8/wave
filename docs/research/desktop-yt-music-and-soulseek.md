# YT Music and Soulseek on a desktop Wave

Research for the planned Windows and Linux app. The question: the phone's YT Music and
Soulseek code is Kotlin inside `wave-native`, so how can a desktop app carry the same
features, and what does each way cost? This document compares the ways and picks none.

External facts were read on 2026-11-17 from the linked repositories, registries and docs.
Anything I could not check at its source says "unverified". `N/` below stands for
`apps/mobile/modules/wave-native/android/src/main/java/expo/modules/wavenative/`.

## Summary

- The Kotlin that matters is about 11,000 lines: `yt` 5,444 (with `potoken`), `soulseek`
  1,302, `download` 2,687, `tags` 1,635. About 70% of it imports nothing from Android. The
  Android-bound rest is the part a desktop needs most: the player data
  source, the audio cache, the token web view, the sign-in web view, the foreground
  service and the MP3 decode check.
- `packages/core` already holds the decisions (recording match, download source and
  fallback, mixes, Magic Queue, playlist import, search allowance) in TypeScript with no
  dependencies. Every option reuses it unchanged if the desktop UI runs JavaScript.
- Reusing the Kotlin on a JVM is the smallest rewrite and keeps the YouTube client Wave
  already tracks. innertubex has a JVM desktop target and Metrolist ships a desktop app on
  it. It costs a bundled Java runtime, a second process, and a binary that stays a GPL-3.0
  combined work.
- A TypeScript port on youtubei.js (MIT) fits Electron best and removes the GPL library,
  but Wave's page parsers, stream fallback rules and Soulseek client need rewriting or
  replacing. youtubei.js releases about monthly; innertubex releases about every two days.
- Rust has no maintained YouTube stream client today. rustypipe's last release is from
  April 2025. Rust is in better shape for Soulseek, tagging and decoding than for YouTube.
- No option hands a web audio element a URL it can play as is. The phone sends the
  resolver's headers with each googlevideo request and resolves the address again on a 403
  or 410, so a desktop needs app code between the audio engine and the network. That same
  code is where the 1 GB cache goes.
- Proof-of-origin tokens need a real browser engine on every route. Electron has Chromium
  built in. Tauri uses WebView2 on Windows and WebKitGTK on Linux, which are different
  engines, and Metrolist's desktop source treats them differently.
- Sign-in on the phone reads the session from a web view after a normal Google sign-in.
  Both Electron and Tauri 2 expose their web view's cookies to the app's privileged side,
  so the same flow maps over. The session must stay out of the renderer.
- A mix is plausible: YouTube on one stack and Soulseek, tagging and decoding on another.
  The Soulseek client is self-contained and has the widest choice of replacements.
- Wave has no licence file in the repo root. Any route that ships innertubex or code
  ported from Metrolist needs the GPL-3.0 obligations met for the desktop binaries too.

## What the Kotlin does today

Line counts are `wc -l` on `main` at 8794eb19. "Android-free" means the file imports
nothing from `android.*`, `androidx.*` or `expo.*`. It is a count of imports, not a build
on a desktop JVM.

| Package | Files | Lines | Android-free lines |
| --- | --- | --- | --- |
| `N/yt` | 40 | 4,898 | 2,864 |
| `N/yt/potoken` | 3 | 546 | 85 |
| `N/soulseek` | 12 | 1,302 | 1,033 |
| `N/download` | 16 | 2,687 | 2,235 |
| `N/tags` | 13 | 1,635 | 1,604 |
| `N/spotify` | 8 | 1,237 | 914 |

The whole module is 27,848 lines, with 19,957 lines of JVM tests beside it
(`apps/mobile/modules/wave-native/android/src/test/`), including `yt`, `soulseek`,
`download` and `tags`.

The YouTube client is innertubex 0.8.6 with ktor 3.6.0 on OkHttp
(`apps/mobile/modules/wave-native/android/build.gradle`). The spec states the split:
"innertubex sends requests and handles sessions, ciphers and stream extraction; reading
the answers into songs is Wave's" (`docs/spec.md`, YT Music under Implementation
Decisions).

### Client and session plumbing

`N/yt/YtClient.kt` (262) owns one process-wide client. It sets the locale, refuses
requests while YT Music is off or the phone is offline, marks the session expired on HTTP
401 and retries that request once signed out. `YtFailure.kt` (73) and `YtRefusal.kt` (27)
turn errors into the codes JavaScript sees. `YtLookupLog.kt` (135) and
`YtPlayerRecorder.kt` (45) write log lines. `YtMusicModule.kt` (286) and
`YtDownloadModule.kt` (57) are the Expo modules, `WaveYtMusic` and `WaveYtDownloads`.

### Search

`YtClient.kt` sends the four searches (songs, videos, artists, albums) through
innertubex's `search` with a filter. `YtSearchParser.kt` (199) reads the answer. Ranking,
the recording match and the search allowance are in Core: `packages/core/src/ytSearch.ts`
(536), `searchAllowance.ts` (312), `ytThrottle.ts` (150).

### Radios and watch-next

`YtRadioParser.kt` (126) and `YtWatchParser.kt` (105) read song radios, artist radios,
continuation pages and the Related tab; the requests are in `YtPages.kt` (150). Discover
mixes and Magic Queue are Core's: `magicQueue.ts` (941), `magicQueueRow.ts` (166),
`magicQueueSection.ts` (260), `magicRadioLearning.ts` (219), `radioRanking.ts` (189),
`mixRefresh.ts` (206), `ytDiscover.ts` (99).

### Artist, album and playlist pages

`YtArtistParser.kt` (241), `YtAlbumParser.kt` (148), `YtPlaylistParser.kt` (117),
`YtHomeParser.kt` (191), `YtLibraryParser.kt` (185) and `YtOwnPlaylistParser.kt` (85) read
the pages. `YtPlaylistWrites.kt` (235) creates and edits the account's playlists and
`YtLikes.kt` (15) sends a like. Core reads the results further: `ytArtist.ts` (1,008),
`ytPlaylist.ts` (153), `ytLibrary.ts` (399), `ytLibraryBatch.ts` (415),
`playlistImport.ts` (758), `ytExport.ts` (225). The nine parser files are 1,397 lines and
import nothing from Android.

### Stream address resolution

`YtStreamResolver.kt` (216) asks innertubex's extractor for an audio address and returns
a `YtStream`: URL, headers, MIME type, itag, bitrate, length, expiry and loudness. It
asks for a plain address only, with HLS, SABR and bounded ranges turned off, and rejects
an answer that needs SABR. Streaming asks for the best audio; downloads ask for M4A (itag
141 with Premium, else 140). `YtStreamCache.kt` (61) reuses an address until ten minutes
before it expires. `YtStreams.kt` (103) reads the expiry and resolves again after a 403
or 410, twice at most.

innertubex does the player-client fallback and both ciphers. Wave supplies the
proof-of-origin token: `potoken/YtPoTokens.kt` (122) implements innertubex's
`TokenProvider`, `potoken/YtPoTokenWebView.kt` (339) runs YouTube's script in a hidden
Android WebView, and `potoken/YtBotGuard.kt` (85) builds the request. The two token files
are ports of Metrolist code and are GPL-3.0. `YtVisitorData.kt` (40) keeps the visitor
data the token is bound to. When no token arrives in time the resolver falls back to
clients that need none.

### Audio caching

`YtDataSource.kt` (251) is a Media3 data source. It resolves `yt:<videoId>` at load time,
sends the stream's headers with the googlevideo request, resolves again on a 403 or 410
and reports network and cache bytes. `YtAudioCache.kt` (204) is a Media3 `SimpleCache` of
1 GB keyed `yt:<videoId>:<itag>`; a wholly cached song plays without asking YouTube.
`YtAudioEvictor.kt` (68) drops songs fetched ahead and no longer listed first, then the
least recently used. `PreDownloads.kt` (182) and `PreDownloadRun.kt` (103) fetch the
day's mix songs on Wi-Fi through Android's JobScheduler. All of this depends on Media3,
which is an Android library.

### Sign-in and account menu

`YtSignInActivity.kt` (179) and `YtSignInPage.kt` (63) are the sign-in (see "YouTube
sign-in on desktop" below). `YtSession.kt` (78) and `YtSessionStore.kt` (95) hold the
three states and write the session file. `YtAccountMenu.kt` (62) reads the account's
name, e-mail and photo and tells a live session from a dead one. Core's `ytAccount.ts`
(62) decides what Settings shows.

### Soulseek

`N/soulseek/SoulseekClient.kt` (619) is Wave's own TCP client: login, automatic account
creation, search, direct and indirect peer connections, queueing and transfer.
`SoulseekWire.kt` (102) is the message codec. `Mp3Validation.kt` (95) checks that every
frame is MPEG-1 Layer III at 320 kbps; `AndroidMp3Decode.kt` (77) decodes the file with
MediaCodec. `SoulseekSessionStore.kt` (65) encrypts the credentials under Android
Keystore. `SyncServiceSoulseek.kt` (43) and `WaveAccountSoulseek.kt` (23) fetch the Wave
account's Soulseek account from the sync Worker. `docs/soulseek.md` has the protocol
notes and the bounds. Core picks the recording (`soulseekDownload.ts`, 266) and builds
the query.

### Downloads and tagging

`N/download/DurableDownloads.kt` (1,434) owns the queue: a journal on disk, five slots,
and decisions leased to JavaScript (prepare, confirm, publish, import).
`RangeDownload.kt` (147) and `N/yt/YtAudioDownload.kt` (118) fetch M4A in 1 MiB ranges
and resume. `DownloadFiles.kt` (72) writes a hidden part file and renames it.
`AndroidDownloads.kt` (375) and `N/yt/YtDownloadService.kt` (189) are the Android
foreground service around it. `N/tags/DownloadTagWriter.kt` (146) and `SongTagWriter.kt`
(270) write tags with jaudiotagger 3.0.1. `FragmentedMp4.kt` (247) is Wave's own code for
tagging the fragmented MP4 YouTube serves. Core decides the rest: `ytDownload.ts` (292),
`ytDownloads.ts` (299), `ytSongsDownload.ts` (372), `qualityReplacement.ts` (545),
`missingSongDownload.ts` (335), `queuedDownloads.ts` (142).

### What is already TypeScript

Core is zero-dependency TypeScript and holds the decisions listed above. The app's side
is `apps/mobile/src/ytmusic/`: Effect services (`YtMusic.ts`, `YtDownloads.ts`,
`downloadJournal.ts`, `downloadRecovery.ts`, `searchAllowance.ts`, `playlistRead.ts`,
`recordingSearch.ts`) that call the native modules. A desktop in Electron or Tauri keeps
Core as is and can keep most of those services if its backend offers the same functions
the Expo modules do: the 29 of `WaveYtMusic`, the three of `WaveYtDownloads` and about
20 of `WaveSoulseek`. That function list is the contract every option below has to meet.

## Comparison

| | Kotlin on a JVM | TypeScript | Rust | Mix |
| --- | --- | --- | --- | --- |
| YouTube client | innertubex, as today | youtubei.js 18.3.0 | none maintained with streams | innertubex or youtubei.js |
| Last release | 0.11.9, 2026-11-17 | 2026-10-23 | rustypipe 0.11.4, 2025-04-23 | as chosen |
| Release rhythm | about every two days | about monthly | stalled | as chosen |
| Licence of the YouTube part | GPL-3.0 | MIT | GPL-3.0 (rustypipe) | as chosen |
| Wave code reused | most of `yt`, `soulseek`, `download`, `tags` | Core and app services only | Core and app services only | varies |
| Wave code rewritten | cache, player source, token host, sign-in, service, decode check | all of the above plus parsers, resolver rules, Soulseek, journal, tagging | everything native, and a YouTube client | the non-JVM half |
| Soulseek | Wave's client, unchanged | slsk-client 2.0.2 (MIT) or a port | soulseek-rs-lib 20.0.0 (MIT) or a port | any |
| Tagging | jaudiotagger and `FragmentedMp4.kt` | a JS tag library plus a port of `FragmentedMp4` | lofty 0.25.5 plus a port of `FragmentedMp4` | any |
| Shipped weight | a Java runtime, tens of MB (unverified) | nothing beyond Electron | a native library | varies |
| Called from Electron | child process | main or utility process | napi-rs addon | both |
| Called from Tauri | sidecar | Node sidecar, or in the web view with limits | in process | both |
| Token minting | host supplies a browser | hidden Chromium window | host supplies a browser | as chosen |

## Option 1: run the Kotlin on a JVM

### What exists

innertubex describes itself as an "Android, JVM, and iOS Kotlin Multiplatform client" and
its build has a `jvm("desktop")` target for Java 17
(https://github.com/MetrolistGroup/innertubex, `build.gradle.kts`). Metrolist 14.0.0
(2026-11-14) ships a desktop app built on it with Compose
(https://github.com/MetrolistGroup/Metrolist, `desktopApp/`). So the client runs on a
desktop JVM in a released product.

Wave pins 0.8.6 from 2026-10-12. Since 0.11.0 (2026-10-21) innertubex deciphers player
scripts in pure Kotlin through QuackJS, "with no QuickJS runtime, JNI cipher loader or
bundled EJS scripts" (innertubex `CHANGELOG.md`). Version 0.8.6 used a native QuickJS,
and I did not check whether it publishes desktop natives. A desktop build should plan on
0.11 or later, which means the phone and the desktop either move together or run
different versions for a while. The README says "experimental 0.x versioning" and to pin
exact versions; 0.11.5 changed JVM binary signatures.

### What Wave would write

About 70% of the Kotlin is free of Android by import count. The rest
needs desktop twins:

- A token host. The innertubex README says "platform token minting, persistence,
  playback engines, UI, and application settings remain host-owned". The library's own
  JVM test harness drives a Chromium process (`harness/`, Linux only). Metrolist's desktop
  app mints in a web view (`shared/src/desktopMain/.../DesktopPageBoundPoTokenMinter.kt`).
  In Wave the natural host is the shell's own web view, with the JVM asking it for tokens
  over the process link.
- A cache and a player source. `YtDataSource` and `YtAudioCache` are Media3 classes and
  do not exist on a desktop. See "Stream playback on desktop".
- Storage. `noBackupFilesDir`, SharedPreferences and Android Keystore become a data
  directory and the OS credential store.
- The service. `YtDownloadService` and JobScheduler have no desktop meaning; a desktop
  process that stays open replaces them.
- The MP3 decode check. `AndroidMp3Decode.kt` uses MediaCodec.
- A request layer. The Expo module functions become messages over stdio or a local
  socket, including the journal's leased decisions and the two event streams.

### Bundling and calling

The sidecar is a Java runtime cut down with `jlink` plus the jars. I did not measure it;
a trimmed runtime with ktor and kotlinx is usually tens of megabytes (unverified).
Electron starts it as a child process from the main process. Tauri 2 ships it as a
sidecar binary (https://v2.tauri.app/develop/sidecar/). Both need the runtime per OS and
CPU. An in-process JVM through JNI from a Rust addon is possible in principle and I found
no reason to prefer it.

GraalVM native-image would remove the Java runtime and give one executable per platform.
Nothing I read shows innertubex, QuackJS or jaudiotagger built that way, so reflection
and resource configuration are unknowns (unverified). Treat it as a spike, not a plan.

### Licence

innertubex is GPL-3.0, and the spec already calls the APK "a GPL-3.0 combined work". A
desktop binary that ships the same library and the same ported files is in the same
position. Whether a sidecar that talks to an Electron or Tauri shell over a pipe makes
the whole installer one work is a legal question the FSF answers case by case
(https://www.gnu.org/licenses/gpl-faq.html#MereAggregation). The repo is public, which
covers source availability, but it has no licence file today.

### How it follows YouTube

This is the route's strength. innertubex had about 41 releases between 2026-08-21 and
2026-11-17, and Metrolist (14,533 stars) depends on it daily. The cost of that pace is
churn: an experimental API, and Wave already sits three minor versions behind.

## Option 2: port to TypeScript

### YouTube: youtubei.js

youtubei.js (https://github.com/LuanRT/YouTube.js) is MIT, at 18.3.0 from 2026-10-23,
with 5,427 stars and 84 open issues. Releases this year: 17.0.0 in March, 17.1.0 and
17.2.0 in June, 18.0.0 in August, 18.1.0 in September, 18.2.0 and 18.3.0 in October. Most
release notes are parser additions for new page shapes.

Its Music client (`src/core/clients/Music.ts`) has `search`, `getHomeFeed`, `getExplore`,
`getLibrary`, `getArtist`, `getAlbum`, `getPlaylist`, `getUpNext`, `getRelated`,
`getLyrics`, `getInfo` and `getSearchSuggestions`. That covers Wave's reads by name. I
did not check each against Wave's needs, for example artist radios, chart artists, or
liking and editing playlists through the Music client (unverified). The session takes a
`cookie`, an `account_index`, `visitor_data` and a `po_token`
(`src/core/Session.ts`), so the phone's session shape has a place to go.

Two things it leaves to the host:

- A JavaScript evaluator for deciphering. The default throws "To decipher URLs, you must
  provide your own JavaScript evaluator" (`src/platform/jsruntime/default.ts`). In
  Electron that is a few lines in a Node process. It also means running YouTube's player
  script, so where it runs matters; a utility process with no Node integration beyond
  what the evaluator needs is the careful choice.
- Tokens. BgUtils (https://github.com/LuanRT/BgUtils, MIT, 4.0.3 from 2026-08-04) wraps
  the token exchange and says of itself that "you still need a runtime environment that
  meets its checks". Electron's hidden window is a real Chromium, which is the desktop
  twin of the phone's hidden WebView.

SABR is covered by a separate package, googlevideo
(https://github.com/LuanRT/googlevideo, MIT, 5.0.1 from 2026-10-23). The phone avoids
SABR on purpose, so this is a fallback if plain addresses stop being served.

youtubei.js also has a React Native build (`src/platform/react-native.md`). A TypeScript
client could in principle serve the phone later; nothing here depends on that.

### What Wave would write

- The parsers. Wave's nine Kotlin parsers give the shapes Core reads. A port either
  translates them (they follow Metrolist's parsers, so the GPL lineage comes along) or
  maps youtubei.js's parsed nodes onto the same shapes (MIT, but a new mapping to test).
- The resolver rules: plain addresses only, the M4A choice for downloads, address reuse,
  re-resolving, the client skip list, session renewal. About 400 lines of Kotlin
  (`YtStreamResolver`, `YtStreams`, `YtStreamCache`) whose behaviour the spec fixes.
- The session, the account check and playlist writes.
- The download journal (1,434 lines), ranged downloads and file publication.
- Tagging. I did not survey JavaScript tag libraries (unverified). Whatever is chosen,
  `FragmentedMp4.kt` is Wave's own format code and needs a port.
- Soulseek, below.

The Kotlin JVM tests do not carry over. Their fixtures in
`apps/mobile/modules/wave-native/android/src/test/` can feed new tests.

### Soulseek in JavaScript

slsk-client (https://github.com/f-hj/slsk-client) is MIT TypeScript, 2.0.2 from
2026-09-14, 215 stars. Its README lists search, downloads with queueing, retries and
resume, sharing and private messages, and says "You must already have a Soulseek
account". Wave makes its account by logging in with an unused name, so that needs
checking against the library. Wave also refuses uploads, shares nothing, bounds every
allocation from remote input and validates each MP3 frame; none of that comes from a
library. Porting Wave's own 1,302 lines to TypeScript on Node's `net` is the other way
and keeps those properties by construction.

Two more exist and fit badly. slskd (https://github.com/slskd/slskd, AGPL-3.0, 0.26.2
from 2026-10-23) is a C# daemon with an HTTP API. Soulseek.NET
(https://github.com/jpdillingham/Soulseek.NET, GPL-3.0, 10.0.2 from 2026-06-10) is a .NET
library. Either adds a runtime and a copyleft licence to solve a problem Wave has already
solved in 1,302 lines.

### Bundling and calling

In Electron this is plain Node code in the main process or a utility process
(https://www.electronjs.org/docs/latest/api/utility-process), with no extra binary.
Electron is at 45.3.4 (2026-11-17). In Tauri the same code needs a Node sidecar, or it
runs in the web view, where requests to YouTube hit CORS and the session would sit in
the renderer. That second form breaks the spec's rule that the session never reaches the
page, so on Tauri a TypeScript port means a sidecar.

### Licence

youtubei.js, BgUtils, googlevideo and slsk-client are MIT. A desktop built on them and on
fresh Wave code carries no GPL part. Translating the files Wave ported from Metrolist
(`YtPoTokens`, `YtBotGuard`) or wrote after Metrolist's parsers would bring GPL-3.0 back
for those files.

### How it follows YouTube

Slower than innertubex by the calendar: about one release a month against one every two
days. Parser gaps tend to show as warnings rather than failures, and fixes land on
`main` before a release, so a pinned git revision is the usual stopgap. Issue 724,
"Streaming URLs failing due to PoToken experiment", was opened 2024-08-06 and closed
2026-10-18 (https://github.com/LuanRT/YouTube.js/issues/724); stream access is the part
the library leaves to hosts, and it is the part that breaks. With youtubei.js Wave would
own more of that than it does today.

## Option 3: port to Rust

### YouTube

- rustypipe (https://codeberg.org/ThetaDev/rustypipe) is the only Rust client I found
  with both YouTube Music pages and stream extraction. It is GPL-3.0. Its last release is
  0.11.4 from 2025-04-23; the last code commit is from June 2025 and the only later
  commit, in August 2026, changes a licence identifier. Its token tool, rustypipe-botguard
  (MIT, 0.1.2 from 2025-08-09), embeds a cut-down Deno with JSDOM. A YouTube client
  with no code change since June 2025 is not something to build on.
- ytmapi-rs (https://github.com/nick42d/youtui, MIT, 0.3.4 from 2026-11-07) is maintained
  and covers YouTube Music's pages. Its README says stream features "are not currently
  planned" and points to rusty_ytdl. The youtui player built on it offers yt-dlp as a
  downloader and asks the user to supply a token by hand when its native one fails.
- rusty_ytdl (https://github.com/Mithronn/rusty-ytdl, MIT) last released 0.7.4 on
  2024-08-10.

So a Rust route means writing stream extraction, both ciphers and the client fallback in
Wave, and then keeping up with YouTube alone. That is the job innertubex's maintainers
release for every two days. The other way out is a yt-dlp child process for addresses
(https://github.com/yt-dlp/yt-dlp, Unlicense, 2026.10.26). yt-dlp follows YouTube fast,
but it is a second runtime to ship and update, and I did not check its start-up time per
song or how it would take Wave's session (unverified).

### Soulseek, tagging and decoding

Rust is stronger here.

- soulseek-rs-lib (https://github.com/michel/soulseek-rs, MIT, 20.0.0 from 2026-11-03,
  101 stars) claims the whole current message set, tested against a real server, with
  resumable downloads and server-brokered connections. Its author calls the project "a
  learning exercise in Rust".
- soulseek-client (https://github.com/reseek-rs/soulseek-client, Apache-2.0, 0.2.0 from
  2026-11-16) lists bounds on remote input and application-owned sinks. The repository
  was created on 2026-11-15, two days before this was written. Too new to judge.
- lofty (https://github.com/Serial-ATA/lofty-rs, MIT or Apache-2.0, 0.25.5 from
  2026-10-25) is a widely used tag library. Whether it writes the fragmented MP4 YouTube
  serves is unverified; `FragmentedMp4.kt` exists because jaudiotagger does not.
- Symphonia (https://github.com/pdeljanov/Symphonia, MPL-2.0, 0.6.1 from 2026-08-13) is a
  pure Rust decoder and could replace the MediaCodec check.

### Bundling and calling

From Electron, a napi-rs addon (https://github.com/napi-rs/napi-rs, 3.16.2 from
2026-11-11) loaded in the main or a utility process, built per OS and CPU. From Tauri,
plain commands in the app's own process (Tauri 2.12.6, 2026-11-16). This is the one
route where Tauri needs no second process.

## Option 4: a mix

The pieces separate along lines that already exist in the code.

- YouTube client and stream resolution: innertubex on a JVM, or youtubei.js in Node.
- Token minting and sign-in: always the shell's web view, whatever the client is.
- Playback proxy and audio cache: the shell's privileged side, in TypeScript or Rust.
- Soulseek: self-contained behind about 20 module functions. Wave's Kotlin, a TypeScript port,
  or a Rust crate all fit.
- Downloads journal, ranged fetch, tagging, MP3 checks: file work with no YouTube
  knowledge beyond the address.

Two mixes stand out. The first keeps a small JVM sidecar for YouTube only and does the
rest in Rust or TypeScript; it keeps innertubex's pace but still ships a Java runtime and
the GPL part. The second uses youtubei.js for YouTube and a Rust addon for Soulseek,
tagging, decoding and the cache; it matches the owner's Electron and napi-rs lean, has no
GPL library, and rewrites the most.

Every mix adds a boundary where the journal's leases, cancellation and progress events
must cross, and a second place for the phone and the desktop to drift apart. The phone
stays Kotlin in all of them, so each fix to a parser or a resolver rule is made twice
unless the desktop runs the same Kotlin.

## Stream playback on desktop

On the phone the address is not handed to the player as is. `YtDataSource` resolves at
load time, attaches `YtStream.headers`, reads through the cache, and resolves again on a
403 or 410. Three facts carry over to any desktop:

- The address expires. The resolver reports the time, or Wave reads it from the address,
  and reuses the address until ten minutes before (`N/yt/YtStreams.kt`,
  `N/yt/YtStreamCache.kt`). A long pause outlives it.
- The request carries headers from the resolver. An HTML audio element cannot set
  request headers.
- The address belongs to the session and network that resolved it, so the process that
  resolves should be the one that fetches.

A desktop therefore puts app code between the audio engine and googlevideo. The forms:

- Electron with web audio: a custom scheme served from the main process with
  `protocol.handle`, registered as a streaming scheme so range requests and seeking work
  (https://www.electronjs.org/docs/latest/api/protocol). The handler resolves, fetches
  with the headers, answers ranges and writes the cache.
- Tauri with web audio: a custom URI scheme handled in Rust, or a loopback HTTP server.
  On Linux the web view is WebKitGTK and its media goes through GStreamer, so Opus in
  WebM and AAC in MP4 depend on the plugins installed. I did not test it (unverified).
- A native audio engine in a Rust addon or the Tauri core: the engine reads from Wave's
  own cache reader and no URL reaches a web view. Metrolist's desktop app plays this way,
  with its own FFmpeg player (`shared/src/desktopMain/.../playback/ffmpeg/`).
- A JVM sidecar: it serves audio on a loopback port to whichever engine plays. A loopback
  port is reachable by other local programs, so it needs a per-run secret.

The phone's cache maps onto that layer one to one. Its rules come from the spec and
`YtAudioCache.kt`: 1 GB, keyed by video id and itag, byte ranges filled as they arrive, a
wholly cached song playable without asking YouTube, other formats of the same song
dropped, loudness stored beside the audio, and the evictor's order. Media3's
`SimpleCache` does that bookkeeping on the phone; no desktop stack has an equivalent, so
it is new code on every route, the JVM one included. Pre-downloading the day's mixes
becomes a timer in a running app, with "unmetered network" having no clear desktop
meaning.

Streaming asks for the best audio, which is usually Opus, and downloads fetch M4A.
Chromium plays both. Normalisation uses the loudness value the resolver returns, so the
desktop player needs a gain stage that takes it.

## YouTube sign-in on desktop

### What the phone does

`N/yt/YtSignInActivity.kt` opens Google's sign-in page in an Android WebView with YouTube
Music as the return address. It clears cookies and web storage before and after, so the
web view starts and ends empty. When the page lands on `music.youtube.com`, it reads that
site's cookies and two values from the page's own configuration: the account's sync id
and its account index (`N/yt/YtSignInPage.kt`). `YtSignInPage` counts the result as
signed in when one of the cookies YouTube's API authorisation uses is present.

`YtClient.signIn` passes the result to innertubex's `replaceSession` and accepts it only
if the account menu answers (`N/yt/YtAccountMenu.kt`). `YtSessionStore` writes the
session to the app's no-backup directory. JavaScript sees only the status and the
account's name, e-mail and photo. A 401, or an empty account menu, marks the session
expired and Wave carries on signed out (`N/yt/YtClient.kt`). The spec's rules: the cookie
stays in the native module, never reaches JS and never appears in a log (`docs/spec.md`,
YT Music, Session privacy, and Security).

### What a desktop would do

The direct equivalent is a sign-in window owned by the app.

- Electron: a window on its own session partition, cleared before and after. The main
  process reads that partition's cookies through `session.cookies`
  (https://www.electronjs.org/docs/latest/api/cookies) and the two page values through a
  script it runs in the window. Nothing passes through the app's renderer.
- Tauri 2: a second webview window. Its Rust side can read the webview's cookies for a
  URL (`cookies_for_url` in `crates/tauri/src/webview/mod.rs`,
  https://github.com/tauri-apps/tauri). I did not check which Tauri version added it or
  how it behaves on WebKitGTK (unverified). Clearing one webview's data without touching
  the app's own needs a separate data directory.
- Metrolist's desktop app runs sign-in outside its main window: on Windows it starts a
  helper process and reads its output (`desktopApp/.../auth/WindowsLoginHelper.kt`), and
  it keeps separate web view profile directories that sign-out deletes
  (`shared/src/desktopMain/.../utils/WebCookieUtils.desktop.kt`). It also has a screen
  that accepts a session pasted as text (`shared/src/commonMain/.../ui/TokenLoginScreen.kt`).
  I read file names and headers, not the whole flow.

youtubei.js also carries an example of YouTube's TV device sign-in
(`examples/auth/yttv-oauth2.js`). Whether that session works for YouTube Music's pages
and Premium audio is unverified, and the phone does not use it.

The storage rules need desktop twins. The session file goes in the app's data directory
with user-only permissions, or in the OS credential store: Credential Manager on
Windows, the Secret Service on Linux, which not every Linux desktop runs. The Soulseek
credentials, which Android Keystore protects today (`docs/soulseek.md`), need the same.
On Electron the session lives in the main or utility process and on Tauri in Rust or the
sidecar. On a JVM route the sign-in window is in the shell and the client is in the
sidecar, so the session crosses a pipe once at sign-in; that crossing needs the same care
as the file.

Google's sign-in page decides which embedded browsers it accepts. The phone's WebView
passes today. I did not test Electron's Chromium, WebView2 or WebKitGTK against it
(unverified), and this should be the first spike on whichever shell is chosen.

## Open risks

- Token minting on Linux under Tauri. Metrolist's desktop source gives the WebKit-based
  web views different handling from WebView2 and notes that tokens depend on the engine.
  Electron avoids the question by shipping Chromium on both systems.
- Google sign-in in an embedded desktop browser is untested on all three engines.
- Plain addresses may not last. The phone turns SABR off and rejects answers that need
  it. If YouTube stops serving plain audio addresses, innertubex has SABR support in the
  library and JavaScript has googlevideo; a Rust route has neither.
- Two clients for one service. Unless the desktop runs the same Kotlin, the phone and the
  desktop break and get fixed separately. Moving the phone to a shared TypeScript client
  later is a separate decision with its own costs.
- innertubex's pace cuts both ways. Wave is on 0.8.6 and the desktop would need 0.11 or
  later; the API is experimental and binary signatures have changed within a minor.
- youtubei.js leaves stream access to the host. Wave would own the decipher evaluator,
  the token exchange and the fallback rules, which is the part YouTube changes most.
- The JVM sidecar's size and start-up time are unmeasured, and GraalVM native-image is
  untried for this dependency set.
- Licence housekeeping. The repo has no licence file. A desktop release that ships
  innertubex or the Metrolist-derived files needs GPL-3.0 notices and matching source for
  each binary, as the APK does. The effect of a sidecar boundary on the rest of the app
  is a legal question, not an engineering one.
- Soulseek library fit. Wave's client refuses uploads, shares nothing, bounds remote
  input, makes its own account and validates every frame. Any replacement has to be
  checked for each, and none of the candidates documents all of them. slsk-client says it
  expects an existing account. soulseek-client is two days old.
- Fragmented MP4 tagging is Wave's own code with no library twin confirmed. It is needed
  for every YouTube download on every route.
- The MP3 decode check needs a decoder that judges a file the way the phone's does, or
  the two platforms will accept different files.
- Background work. The journal assumes a process that Android restarts. A desktop app
  that the user closes has no such thing; whether downloads continue in a tray process is
  a product decision the spec does not make.
- A web view's network stack is not the resolver's. If audio is fetched by a different
  process or stack from the one that resolved the address, expect rejects the phone does
  not see.
- Nothing here was run. Every claim about a library comes from its source, README,
  release list or registry entry on 2026-11-17, and no option was built or played.
