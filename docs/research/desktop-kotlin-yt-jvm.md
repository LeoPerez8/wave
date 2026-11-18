# The phone's Kotlin YT Music client on a bundled JVM

Spike 17 of the desktop wayfinder. The question: can Wave desktop run the phone's Kotlin
YouTube Music client (innertubex plus Wave's own `yt` files) on a Java runtime that ships inside
the Electron installer? Pass means the owner accepts the numbers below; fail means a TypeScript
client.

Measured on 2026-11-18 on one Windows 11 machine and on WSLg (Ubuntu 26.04) on the same
machine. The throwaway code is in `spikes/desktop-kotlin-yt-jvm/`. `N/` below stands for
`apps/mobile/modules/wave-native/android/src/main/java/expo/modules/wavenative/`.

## Summary

- It works. A plain JVM program searches YouTube Music with the phone's `YtSearchParser`
  unchanged, resolves a playable audio address, and googlevideo answers the first 64 KiB with
  206 on Windows and under WSLg. The web client's path, which needs proof-of-origin tokens,
  works too: Electron's main process mints them in a hidden window that runs the phone's own
  BotGuard page.
- Sign-in is built but not proven end to end. It needs a person typing a Google password into a
  visible window, and nobody did that during the spike. The JVM side (cookie to credentials to
  an account-menu check) is the phone's code, compiled unchanged.
- Download size added: about 17 MB if the installer compresses the runtime and the JAR itself
  (both stored uncompressed, LZMA in the installer), about 32 MB if they arrive already
  compressed. On disk: 57 to 89 MB.
- Memory: the JVM idles at about 60 MB working set, about 105 MB after a search, and 120 to
  190 MB after a session of searches and stream lookups, with tuned flags and a 128 MB heap
  cap. The hidden token window costs another renderer, about 100 MB.
- Cold start: the JVM says ready 190 to 290 ms after spawn. The first search returns 1.2 to
  1.3 s after spawn; a warm search takes about 0.5 s. The JVM adds about 0.7 s to the first
  search, once per app start.
- Use innertubex 0.11.9, not the phone's 0.8.6. 0.11.9 drops QuickJS natives (one JAR for
  every OS) and its first web-client lookup takes 0.5 s instead of 5 to 7 s. Under WSLg, 0.8.6
  grew to 337 MB after the token path; 0.11.9 stayed at 155 MB.
- 23 of the phone's `yt` files compile on the JVM as they are. A shared Gradle module that
  both the Android module and the desktop JVM consume is feasible once the Android-bound
  seams (HTTP client, token web view, sign-in activity, the player's stream cache) are cut.

My recommendation is **pass**, with innertubex 0.11.9 and the tuned flags as conditions, and
sign-in still to verify with a real account before the desktop depends on it.

## What the spike is

```
Electron main process ──spawn──▶ java -jar yt-jvm-spike.jar   (jlink runtime, CDS archive)
   │  JSON lines on stdin/stdout, logs on stderr
   ├─ search / resolve / signIn / memory ─────────▶
   ◀──────────────────────────── poToken request ─┤
   └─ hidden BrowserWindow: wave_po_token.html (BotGuard), mints the tokens
```

- `build.gradle.kts` compiles `src/main/kotlin/spike/Main.kt` together with 23 files straight
  from `N/yt/` (no copies), against innertubex, Ktor's OkHttp engine and
  kotlinx-serialization. Kotlin 2.4.20, JVM toolchain 21, Gradle 9.8.0.
- The dependency is the phone's coordinate, `com.github.MetrolistGroup.innertubex:innertubex`.
  Gradle's module metadata resolves it to `innertubex-desktop` on the JVM and
  `innertubex-android` on Android, so one declaration serves both.
- `Main.kt` is the JSON-lines server. `resolve` calls `InnerTubeExtractor.extract` the way
  `N/yt/YtStreamResolver.kt` does, checks the stream with `YtStreams.fits`, then fetches bytes
  0 to 65535 with the resolver's headers, as the player would.
- `host/main.js` is the Electron side: it spawns the JVM, answers its token requests from a
  hidden window, and has a `SPIKE_MODE=signin` window. `host/bench-start.js` measures cold
  start and memory with Node alone, no Electron and no tokens.
- `runtime/` is a jlink image (git-ignored). Its modules came from `jdeps`: `java.base`,
  `java.logging`, `java.management`, `jdk.unsupported`, and `jdk.crypto.ec` for TLS. Built
  with `--strip-debug --no-man-pages --no-header-files`, then `java -Xshare:dump` for a
  class-data-sharing archive.

Maven Central, JitPack and the Adoptium JDK were all reachable, so nothing here is estimated
from documentation.

## End to end

| Check | Windows | WSLg |
| --- | --- | --- |
| Search (WEB_REMIX, phone's parser) | 20 songs | 20 songs |
| Stream address, default client mix | VISIONOS, itag 251 (opus) and 140 (m4a), no token, probe 206 | same |
| Stream address, web client only, no token | `NO_PLAYABLE_STREAM` | not run |
| Stream address, web client only, token from Electron | 206 | 206 |
| Sign-in | built, not run with an account | not run |

The default mix doesn't need a token today. The web-only case is there because YouTube moves
clients in and out of the no-token group often, and the phone already depends on tokens for the
web client.

## Size

`xz -9e` (LZMA) stands in for the installer's compression; NSIS installers usually use LZMA.
Megabytes are MiB.

| Piece | On disk | LZMA |
| --- | --- | --- |
| jlink runtime, `--compress=zip-9`, with CDS (Windows) | 43.0 | 18.7 |
| jlink runtime, `--compress=zip-0`, with CDS (Windows) | 57.6 | 12.2 |
| jlink runtime with CDS (Linux, zip-9) | 53 | not measured |
| Fat JAR, 0.8.6, as Gradle builds it (all QuickJS natives) | 14.4 | 13.4 |
| Fat JAR, 0.8.6, stored, Windows natives only | 29.9 | 4.8 |
| Fat JAR, 0.11.9, as Gradle builds it (no natives) | 13.1 | 12.1 |
| Fat JAR, 0.11.9, stored | 31.1 | 4.8 |

Ship both stored and let the installer compress them: about **17 MB more to download** and
about 89 MB on disk. Shipping them compressed instead gives about 32 MB to download and 56 MB
on disk. A stored runtime also starts a little faster (below). Linux's runtime is bigger on
disk because `libjvm.so` alone is 26 MB and the CDS archive 13 MB. No shrinker (R8 or
ProGuard) ran on the JAR; it would cut more.

## Memory

Working set (Windows) or RSS (Linux) of the JVM process, in MB. "Tuned" is
`-XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xss512k -Xmx128m`, plus `-Xshare:auto` in the
Electron runs and `-XX:MaxHeapFreeRatio=20 -XX:MinHeapFreeRatio=10` in the Node runs.

Electron runs (`host/main.js`: 3 searches, 3 default lookups, 2 web-only lookups with tokens):

| Run | At rest | After 3 searches | After 5 lookups |
| --- | --- | --- | --- |
| Windows, 0.8.6, `-Xmx256m` | 62.7 | 120 | 135 |
| Windows, 0.8.6, tuned | 61.8 | 105.9 | 186.2 |
| Windows, 0.8.6, `-Xmx64m` | 59.2 | 88.9 | 169.8 |
| Windows, 0.11.9, tuned | 61.9 | 107.5 | 161.1 |
| WSLg, 0.8.6, tuned | 68 | 110 | 336.9 |
| WSLg, 0.11.9, tuned | 66.6 | 108.5 | 155.5 |

Node runs (`host/bench-start.js`, median of 5; 2 searches, a lookup, then 10 more searches):

| Run | Idle after 1st search | After 2nd search | After lookup and 10 searches |
| --- | --- | --- | --- |
| Windows, 0.11.9, default flags | 125 | 128 | 161 |
| Windows, 0.11.9, tuned | 103 | 104 | 121 |
| WSL, 0.8.6, default flags | 137 | | 194 |
| WSL, 0.8.6, tuned | 107 | | 127 |
| WSL, 0.11.9, default flags | 137 | 146 | 210 |
| WSL, 0.11.9, tuned | 106 | 108 | 127 |

Default flags let the heap grow and keep it: 161 to 210 MB after a dozen calls. The tuned flags
hold it near 125 MB on both OSes, at no cost in speed (next table).

The heap itself stays small: 64.5 MB used of 123.75 MB committed after the full Electron run,
with 28.3 MB non-heap. Most of the rest is the runtime's code and thread stacks. The 337 MB
under WSLg with 0.8.6 appeared only after the web-client lookups, which run YouTube's player
script in QuickJS (native code); glibc's per-thread malloc arenas are the likely cause, and
`MALLOC_ARENA_MAX=2` would be the first thing to try. I didn't test it, since 0.11.9 removes
QuickJS and with it the problem.

Electron's own processes in the same Windows run: browser 123 MB, GPU 119, utility 82, and two
renderers at 111 and 99. One of those renderers is the hidden token window, so tokens cost
about 100 MB whichever language the client is written in. The desktop app could close that
window between uses, at the price of 0.4 to 0.6 s to set it up again.

## Cold start and speed

All times from spawning `java`.

| Run | Ready | First search done | Warm search | First lookup |
| --- | --- | --- | --- | --- |
| Windows, 0.11.9, default flags (Node, median of 5) | 287 | 1337 | 519 | 882 |
| Windows, 0.11.9, tuned (Node, median of 5) | 240 | 1311 | 505 | 855 |
| Windows, runtime zip-9 (Node) | 248 | 1248 | about 520 | |
| Windows, runtime zip-0 and stored JAR (Node) | 231 | 1216 | about 520 | |
| WSL, 0.8.6, default flags (Node) | 224 | 1237 | 530 | 891 |
| WSL, 0.8.6, tuned (Node) | 189 | 1119 | 507 | 858 |
| WSL, 0.11.9, default flags (Node, median of 5) | 220 | 1204 | 515 | 855 |
| WSL, 0.11.9, tuned (Node, median of 5) | 194 | 1165 | 509 | 831 |
| Windows, 0.8.6, tuned (Electron) | 295 | 987 after ready | 518 to 542 | |
| WSLg, 0.11.9, tuned (Electron) | 237 | 1004 after ready | 519 to 536 | |

A warm search is about 0.5 s, all of it network and YouTube. The first is about 0.7 s slower:
class loading and the interpreter, paid once per app start. The app can spend that time
before the person searches by starting the JVM at launch and sending it a throwaway request.

Web-client lookups with tokens:

| Run | Token setup | Each mint | First web lookup | Second |
| --- | --- | --- | --- | --- |
| Windows, 0.8.6 | 451 ms | 0 to 1 ms | 7313 ms | 904 ms |
| Windows, 0.11.9 | | | 500 ms | 225 ms |
| WSLg, 0.8.6 | 593 ms | | 5709 ms | 942 ms |
| WSLg, 0.11.9 | | | 507 ms | 445 ms |

0.8.6's 5 to 7 s first lookup is QuickJS loading and running the player script's cipher.
0.11.9's Kotlin JS engine does the same in a fraction of that.

## Proof-of-origin tokens on desktop

The phone mints tokens with BotGuard in a hidden Android web view (`N/yt/potoken/`, page
`wave_po_token.html`). On desktop the spike does the same in Electron's main process:

1. A hidden, sandboxed `BrowserWindow` in its own session partition loads the phone's
   `wave_po_token.html` as a data URL with `https://www.youtube.com/` as its base, as the
   phone does.
2. The main process fetches the BotGuard challenge (`/api/jnn/v1/Create`), runs it in the
   window, exchanges the answer for an integrity token (`/api/jnn/v1/GenerateIT`), and sets
   up the minter. This is `YtBotGuard` ported to about 60 lines of JS.
3. The JVM asks for tokens over the same pipe (`{"id":"j1","method":"poToken","params":
   {"identifiers":[visitorData, videoId]}}`), and innertubex gets them through its
   `TokenProvider` interface, the seam the phone's `YtPoTokens` already fills.

Metrolist's desktop app does the same job in a Compose web view on wry (WebView2 on Windows,
WebKitGTK on Linux). Its `DesktopPoTokenJavaScriptRuntime.kt` notes that the minting view's user
agent must name the engine it really runs, or YouTube keeps the session's attestation pending
and tokenized addresses return 403. Electron runs Chromium on every OS, and its default user agent
names Chrome, so the spike's window keeps it and that rule holds.

## Sign-in

The phone's `YtSignInActivity` opens
`https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmusic.youtube.com` in a web
view, waits for a `SAPISID` cookie on music.youtube.com, reads `ytcfg` for the data-sync id and
session index, and builds credentials with `YtSignInPage.credentials`. `SPIKE_MODE=signin`
does the same in a visible Electron window with an in-memory session partition, hands the
cookie and config to the JVM, and the JVM checks them with `YtAccountMenu`, then resolves a
stream as the account. The spike prints only whether it worked, never the cookie or the
account name.

Nobody signed in during the spike, so this path is unproven. The known risk is Google refusing
the window as an embedded browser. The spike strips `Electron/x` from the user agent, which
is what other Electron apps do. Metrolist's Windows build signs in through a separate WebView2
helper (`metro-wv2-helper.exe`, `WindowsLoginHelper.kt`), which hints that an embedded view
can be turned away there. If Google refuses Electron's window, finding another way in needs its
own spike, and it would be the same problem for a TypeScript client. In any language the cookie
stays in the main process and the JVM, never in a renderer.

## How Electron talks to the JVM

What the spike does, and what I'd keep:

- **Child process, JSON lines over stdio.** One JSON object per line. Requests are
  `{id, method, params}`, replies `{id, result}` or `{id, error: {code, message}}`, events
  `{event, ...}`. stdout carries protocol lines only; the JVM points `System.out` at stderr so
  a stray library print can't corrupt the stream. No port, so nothing else on the machine can
  talk to it, and nothing to authenticate.
- **Both directions.** The JVM sends requests too (`poToken`), with string ids so the two
  sides' ids never collide. The host answers them like any reply.
- **Error codes are the phone's.** `StreamResolveException.Reason` names (`NO_PLAYABLE_STREAM`,
  ...) and `YtFailure`'s categories travel as `error.code`, so the app's handling can mirror
  the phone's.
- **Lifecycle.** Spawn at app start, `ready` event when listening, close stdin to quit.
  Production needs a restart on crash with backoff, a per-request timeout (the spike's Node
  bench uses 30 s), and failing every pending request when the child exits.
- **Audio bytes don't cross the pipe.** The JVM hands out an address and headers. The player
  side (a protocol handler or a small range proxy in the main process) fetches googlevideo
  itself and asks the JVM for a fresh address on 403 or 410, as `YtDataSource` does on the
  phone. That part wasn't built here.

A typed client for this protocol is a few dozen lines in the Electron main process. If the
desktop later wants the JVM's API in its renderer, it goes through Electron IPC to the main
process, never to the JVM directly.

## Can the Android module use the same Gradle module?

Yes, once four seams are cut. The spike compiles these from `N/yt/` with no change:
YtAccountMenu, YtAlbumParser, YtArtistParser, YtFailure, YtHomeParser, YtLibraryParser, YtLikes,
YtLookupLog, YtLoudness, YtMedia, YtMediaUrls, YtOwnPlaylistParser, YtPlayerRecorder,
YtPlaylistParser, YtRadioParser, YtRefusal, YtSearchParser, YtSession, YtSessionStore,
YtSignInPage, YtStreams, YtWatchParser and `potoken/YtBotGuard`.

The rest is Android-bound in ways a plain JVM module can't hold:

| File | Why | Seam |
| --- | --- | --- |
| `YtClient` | Android HTTP and context | an HTTP client and store passed in |
| `YtPages`, `YtPlaylistWrites` | take `YtClient` | follow once `YtClient` moves |
| `YtStreamResolver`, `YtStreamCache` | tied to `YtStream` and the player | the resolver moves; the cache stays per platform |
| `YtPoTokens`, `YtPoTokenWebView` | Android web view | innertubex's `TokenProvider`, filled by each host |
| `YtSignInActivity` | Android activity | stays on Android; desktop has its own window |
| `YtDataSource`, `YtAudioCache`, downloads, `YtMusicModule` | ExoPlayer, Expo, services | stay on Android |

So a `packages/yt-kotlin` Gradle module (Kotlin/JVM, no Android plugin) would hold the parsers,
the session, the resolver and the YouTube calls; the Android module depends on it as a project
dependency and keeps its web views, player and Expo bindings; the desktop builds it into the
fat JAR with the JSON-lines server. Two prerequisites:

- The phone moves from innertubex 0.8.6 to the same version as desktop (0.11.9 or later). The
  module pins one version for both.
- The phone's Gradle build gains a composite or included build pointing at
  `packages/yt-kotlin`. The Expo module's `android/build.gradle` already declares its own
  dependencies, so this is an `includeBuild` in the app's settings plus one `implementation`
  line. Not tried in the spike.

## Risks

- **GPL-3.0.** innertubex is GPL-3.0, so the desktop JVM part is a GPL-3.0 combined work, as
  the phone already is. Wave's repo is public, so this changes nothing today, but it rules out
  ever shipping the desktop client closed.
- **Two processes and two runtimes.** A crash or hang in the JVM needs supervision, and the
  installer carries Java security updates: a JDK CVE means rebuilding the runtime and
  releasing.
- **The token window's 100 MB.** It belongs to any client language. It can be closed between
  uses.
- **Linux memory with natives.** The 337 MB under WSLg with 0.8.6. Moot with 0.11.9, worth a
  check if a later innertubex brings natives back.
- **Measurements come from one machine**, a fast Windows box and WSLg on it. A slower laptop
  will start slower; the ratio between the first and a warm search should hold.
- **macOS wasn't in scope.** Nothing in the spike is Windows- or Linux-specific, apart from
  the runtime being per OS.

## Not done

- Sign-in with a real account, on either OS.
- A Node bench of 0.8.6 on Windows with the fixed script; its Windows numbers come from the
  Electron runs.
- Playback: feeding the resolved address to an audio element with the headers, and the
  re-resolve on 403 or 410.
- R8 shrinking of the JAR; an installer actually built with electron-builder.
