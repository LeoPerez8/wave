# Desktop stack candidates for Wave on Windows and Linux

Research note, 2026-11-17. It answers one question and leaves the choice to a later session:
which desktop stacks can carry Wave on Windows and Linux, and what does each cost?

Versions and dates come from the npm registry and each project's GitHub releases, read on
2026-11-17. A claim with no link next to it is marked unverified. Nothing here was built or
measured: no stack was run with Wave's code.

## What Wave needs from a desktop stack

From `docs/spec.md` (Stack, Modules, Performance rules) and `apps/mobile/package.json`:

- `packages/core` runs unchanged. It has zero runtime dependencies and uses erasable TypeScript
  with `.ts` import extensions. Its non-test source is about 59,800 lines.
- Effect 4 (`effect` 4.0.2 on the phone) runs the app services.
- The Library store is Drizzle (`drizzle-orm` 0.45.4) on `expo-sqlite`. The schema is the single
  owner of tables and migrations. 20 files also import `expo-sqlite/kv-store`.
- A scanner walks the music folders, reads tags, extracts artwork once per unique image and sends
  results in batches of 100 files. On the phone it is Kotlin, so no stack reuses it.
- Lists are virtualized (rule 12), rows are pure (rule 4), and time-driven UI stays off the JS
  thread (rule 7).
- The UI is React Native 0.88 with uniwind 1.12.1 classes, Legend List 3.3.5, Reanimated 4.7,
  Gesture Handler 3.2, Skia 2.13 and Expo Router.

How much of `apps/mobile/src` touches React Native, by a grep over its 808 non-test files (about
107,000 lines). This is a count of imports, not an audit of what would port:

| What a file imports                                    | Files |
| ------------------------------------------------------ | ----- |
| `react-native`                                         | 261   |
| a `className=` prop (uniwind)                          | 191   |
| `effect`                                               | 162   |
| `expo-router`                                          | 58    |
| `react-native-reanimated`                              | 55    |
| `react-native-gesture-handler`                         | 23    |
| `@legendapp/list`                                      | 17    |
| `@shopify/react-native-skia`                           | 7     |
| `.ts` files importing no React, React Native or Expo   | 349   |

The 349 plain `.ts` files and Core are the code every stack below can share. The desktop layout
(sidebar, fixed player bar, table lists) is new in every stack: the phone has tabs, a floating
mini player and a drag-to-dismiss Now Playing, and none of those screens is a desktop screen.

## Summary

| | Electron 45 | Tauri 2.12 | react-native-windows 0.85 | react-native-web 0.21 in a shell |
| --- | --- | --- | --- | --- |
| Windows | Yes, x64 and arm64 | Yes, on WebView2 | Yes | Whatever the shell supports |
| Linux | Yes, x64 and arm64 | Yes, on WebKitGTK 4.1 | No | Whatever the shell supports |
| Core and Effect unchanged | Yes, in Node 24 and Chromium 156 | Yes, in the webview only | Yes, in Hermes | Yes |
| Phone UI reuse | None of the React Native components; tokens and plain `.ts` | Same as Electron | Core components run; Reanimated, Gesture Handler, Screens and Expo modules list no Windows support | Components render through React DOM; its maintainer advises against porting a phone app this way |
| uniwind | No (plain Tailwind 4 reads the same CSS tokens) | Same as Electron | Unverified | Yes, documented with Vite |
| SQLite and Drizzle | `better-sqlite3` driver in 0.45.4, in Node | `sqlite-proxy` driver over the SQL plugin, or SQL in Rust | No driver found for Windows | Shell's answer, or `expo-sqlite` on WebAssembly |
| Tags and scan | `music-metadata` and a watcher, in Node | Rust crates (`lofty`, `notify`), or the fs plugin's watch | A native Windows module to write | Shell's answer |
| Long lists | Any React DOM virtualizer | Same | FlatList or Legend List (unverified on Windows) | Legend List's React entry or a DOM virtualizer |
| Download size | Electron's own zip is 150.9 MB (win32-x64), 118.2 MB (linux-x64) | Under 600 KB minimal; deb 2-6 MB; AppImage 70+ MB | Unverified | Shell's size |
| Rendering engine | Chromium, the same on both systems | Chromium on Windows, WebKit on Linux | Windows Composition | Shell's engine |
| Second language | None | Rust | C++ or C# for native modules | Shell's |
| Release cadence | Major every 8 weeks, three majors supported | 2.0 stable since 2024-10-02; 3.0 in alpha | Three minors behind React Native | Fixes only |

## Electron

**Version.** 45.3.4, published 2026-11-17, with Chromium 156.0.8078.100 and Node 24.22.3
(https://releases.electronjs.org/releases.json). A new major ships every 8 weeks and the latest
three majors are supported (https://www.electronjs.org/docs/latest/tutorial/electron-timelines).
An app that stops upgrading is on an unsupported Chromium within about six months.

**Platforms.** Electron ships x64 and arm64 binaries for Windows 10 and up and for Linux, and
supports "major Linux distributions (e.g., Ubuntu, Fedora, Debian) in versions that are still
supported by both Chromium and the distro maker"
(https://github.com/electron/electron/blob/main/README.md). The renderer is the same Chromium on
both systems, so one CSS and JS baseline covers Windows and Linux.

**Core and Effect.** The main process is Node and each window is a Chromium renderer
(https://www.electronjs.org/docs/latest/tutorial/process-model). Core and Effect are plain
JavaScript once the types are erased, so they run in either. Core's `.ts` import extensions need a
bundler or Node's type stripping; unverified which of the two Electron's Node 24 accepts for an
app's main script.

**UI reuse.** The renderer is a web page, so the UI is React DOM. No React Native component runs
there without react-native-web (see that section). uniwind is a React Native library; a React DOM
renderer would use Tailwind 4 directly, and `apps/mobile/global.css` holds the colour tokens as
Tailwind theme CSS, which plain Tailwind can read. Unverified how much of that file is
uniwind-only syntax.

**SQLite and Drizzle.** Three paths:

- `better-sqlite3` 13.2.0 (2026-11-14). `drizzle-orm` 0.45.4 ships a `better-sqlite3` driver (it
  is in the installed package). The module is native: Electron has a different ABI from Node, so
  native modules must be rebuilt for it with `@electron/rebuild`, which Electron Forge runs
  automatically (https://www.electronjs.org/docs/latest/tutorial/using-native-node-modules). Its
  API is synchronous and it supports worker threads
  (https://github.com/WiseLibs/better-sqlite3/blob/master/README.md).
- `node:sqlite`, built into Node since 22.5.0 and a release candidate since 24.15.0
  (https://github.com/nodejs/node/blob/main/doc/api/sqlite.md). It needs no native rebuild.
  Drizzle's current docs list a `node:sqlite` driver
  (https://orm.drizzle.team/docs/get-started-sqlite), but those docs install `drizzle-orm@rc`
  and the installed 0.45.4 has no such driver folder. Using it means moving to Drizzle 1.0.
- `@libsql/client`, which Drizzle also supports (same page).

The schema files import only `drizzle-orm/sqlite-core` and work with any of these drivers. The
phone's tests already run the store on `drizzle-orm/sql-js` in Node. `expo-sqlite/kv-store`
needs a replacement. The database lives in the main process or a utility process, and the
renderer reaches it over IPC.

**Tags and scanning.** `music-metadata` 12.6.0 (2026-11-17) reads MP3, MP4, FLAC, Ogg, WAV, AIFF
and more, reads ReplayGain tags, and now writes tags and cover art for FLAC, Ogg Vorbis and Opus,
MP3, WAV and MP4. It is ESM-only and needs Node 22 or later. Its `parseFile` is Node-only and
reads by random access, which its README says is faster than streaming
(https://github.com/Borewit/music-metadata/blob/master/README.md). Throughput on a large library
is unverified.

For file watching, Node's `fs.watch` uses inotify on Linux and `ReadDirectoryChangesW` on Windows,
"is not 100% consistent across platforms", and can be unreliable or impossible on network file
systems (https://github.com/nodejs/node/blob/main/doc/api/fs.md#caveats). Two libraries sit on top:

- `chokidar` 6.0.0 (October 2026, needs Node 22.22) watches recursively through one native
  subscription on Windows and one per directory on Linux. Its README names the Linux failure,
  `ENOSPC: System limit for number of file watchers reached`, and the fix, raising
  `fs.inotify.max_user_watches` (https://github.com/paulmillr/chokidar/blob/main/README.md).
- `@parcel/watcher` 2.6.0 (2026-07-20) is a native C++ module that throttles events in C++ and
  can answer "what changed since this snapshot" after a restart. That query is brute force on
  Linux and Windows unless Watchman is installed
  (https://github.com/parcel-bundler/watcher/blob/master/README.md).

A music library with tens of thousands of folders needs one inotify watch per folder on Linux,
whichever library is used.

**Long lists.** Any React DOM virtualizer works: `@tanstack/react-virtual` 3.14.26 (2026-11-03),
`react-virtuoso` 4.18.23, or Legend List's React DOM entry, `@legendapp/list/react`,
which the installed 3.3.5 exports.

**Size and memory.** Electron's own download is 150.9 MB for `win32-x64` and 118.2 MB for
`linux-x64` (zip assets of
https://github.com/electron/electron/releases/tag/v45.3.4). An installer compresses differently
and adds the app, so the final installer size is unverified. Every app carries its own Chromium.
Memory is unverified: no primary source gives a number. The process model is one main process,
one renderer per window and Chromium's helper processes.

**Updates.** Electron's built-in `autoUpdater` uses Squirrel on Windows and macOS; its tutorial
describes no Linux path (https://www.electronjs.org/docs/latest/tutorial/updates). `electron-updater`
6.8.11, from the electron-builder project, is the usual answer for Linux; its Linux formats are
unverified here.

## Tauri 2

**Version.** `tauri` 2.12.6 and `@tauri-apps/cli` 2.12.5, both 2026-11-16
(https://github.com/tauri-apps/tauri/releases). 2.0 went stable on 2024-10-02
(https://v2.tauri.app/blog/tauri-20/). A 3.0 line is in alpha: `tauri` 3.0.0-alpha.0 came out on
2026-09-13 and alpha.6 on 2026-11-06. Its notes move features onto a runtime crate,
"`tauri-runtime-wry` or `tauri-runtime-cef`"
(https://github.com/tauri-apps/tauri/releases/tag/tauri-v3.0.0-alpha.0), so 3.0 can run on a
bundled Chromium (CEF) instead of the system webview. The Tauri team's CEF bindings list Linux,
macOS and Windows on x86_64 and ARM64 (https://github.com/tauri-apps/cef-rs). No 3.0 release date
was found, and the CEF runtime's maturity is unverified.

**How it works.** The UI is a web page in the system's webview and the backend is a Rust binary.
JS calls Rust commands over IPC (https://v2.tauri.app/start/). There is no Node: anything Wave
does outside the webview is written in Rust or runs as a separate bundled binary.

**Webviews.** Windows uses Microsoft Edge WebView2, Linux uses WebKitGTK 4.1
(https://v2.tauri.app/start/prerequisites/). They are different engines with different release
schedules:

- WebView2's Evergreen runtime updates itself on the Edge stable schedule, is part of Windows 11,
  and is already on "the vast majority" of Windows 10 devices
  (https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution). It is
  Chromium, so on Windows the engine matches Electron's closely.
- WebKitGTK's version is whatever the distribution ships. Upstream is 2.54.2, released 2026-10-23
  (https://webkitgtk.org/). Ubuntu 24.04 has 2.52.6 in its updates and Ubuntu 22.04 has 2.50.4
  (Launchpad's published sources for `webkit2gtk`, read through its API at https://api.launchpad.net/1.0/ubuntu/+archive/primary; the package page is https://launchpad.net/ubuntu/+source/webkit2gtk);
  both shipped older versions at release (2.44.0 and 2.36.0), so a machine without updates is
  behind. Tauri's own table stops at 2.36, which it maps to Safari 16.0
  (https://v2.tauri.app/reference/webview-versions/).
- Tailwind 4 needs Safari 16.4, Chrome 111 or Firefox 128
  (https://tailwindcss.com/docs/compatibility). Which WebKitGTK version equals Safari 16.4 is
  unverified; 2.36 is below it by Tauri's table.

The most upvoted open issue in Tauri's repo that mentions WebKitGTK is "Bundle chromium renderer"
(#14963, opened 2023-11-08, 218 thumbs up, 76 comments, still open on 2026-10-19). Its author
writes that "the performances of WebkitGTK are really bad and the implementation often breaks"
(https://github.com/tauri-apps/tauri/issues/14963). That is a user's report, not a measurement.
Other open issues cover Nvidia GPUs (#9394, #9304), a Wayland protocol error (#10702) and loading
audio or video as an asset (#3725)
(https://github.com/tauri-apps/tauri/issues?q=is%3Aissue+is%3Aopen+webkitgtk+linux). Wave's
scrolling and playback on WebKitGTK are unverified until someone runs them.

Audio in the webview on Linux goes through GStreamer. An AppImage that plays audio must set
`bundleMediaFramework`, which Tauri says "is currently only fully supported on Ubuntu build
systems", and some GStreamer plugins have licences that make them hard to redistribute
(https://v2.tauri.app/distribute/appimage/).

**Core and Effect.** Both run in the webview unchanged after bundling. They cannot run in the
Rust backend. Decisions Core makes for the scanner (reconciliation) and the queue stay in JS, and
Rust does only the I/O, if the split follows the phone's.

**UI reuse.** Same as Electron: React DOM, Tailwind 4 with the phone's tokens, new components.

**SQLite and Drizzle.** Two paths:

- Tauri's SQL plugin (`@tauri-apps/plugin-sql` 2.6.0) exposes SQLite to JS through
  sqlx with `select` and `execute` calls, and has its own migrations
  (https://v2.tauri.app/plugin/sql/). Drizzle's `sqlite-proxy` driver, present in 0.45.4, takes a
  callback that runs the SQL Drizzle built and returns rows
  (https://orm.drizzle.team/docs/connect-drizzle-proxy), so the two connect with a short adapter.
  The schema and queries are reused; every query crosses IPC. Whether a multi-statement
  transaction driven from JS stays on one sqlx connection is unverified, and the store's scan
  saves depend on transactions (one per batch of 100 files).
- SQL in Rust. Then Drizzle and the phone's store code are not reused.

**Tags and scanning.** In Rust, `lofty` reads and writes ID3v2, Vorbis comments, MP4 ilst and APE
across MP3, FLAC, MP4, Opus, Ogg Vorbis, WAV, AIFF, WavPack and others
(https://github.com/Serial-ATA/lofty-rs). `notify` watches through inotify on Linux and
`ReadDirectoryChangesW` on Windows (https://github.com/notify-rs/notify), so the inotify watch
limit applies here too. From JS, the fs plugin (`@tauri-apps/plugin-fs` 2.7.1) has `readDir` and
a debounced recursive `watch`, behind permission scopes that must list the allowed paths
(https://v2.tauri.app/plugin/file-system/). `music-metadata` also runs in a browser with
`parseBlob` and `parseWebStream`, which its README says is slower than direct file access; in
Tauri each file's bytes would also cross IPC.

**Long lists.** Same libraries as Electron. Their scroll performance on WebKitGTK is unverified.

**Size and memory.** "A minimal Tauri app can be less than 600KB" (https://v2.tauri.app/start/).
On Linux a package is in "the 2-6 MB range" and an AppImage, which bundles its dependencies, is
"70+ MB" (https://v2.tauri.app/distribute/appimage/). On Windows the installer adds 0 MB when it
downloads the WebView2 bootstrapper, about 1.8 MB with the bootstrapper embedded, about 127 MB
with the offline installer and about 180 MB with a fixed WebView2 version
(https://v2.tauri.app/distribute/windows-installer/). Memory is unverified. WebView2 "uses the
same process model as the Microsoft Edge browser": a browser process, renderer processes, a GPU
process and others
(https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/process-model), so on Windows
a Tauri app runs Chromium processes as an Electron app does. Microsoft says the Evergreen runtime
shares one copy across apps and hard-links its binaries with Edge's, "which saves disk space" and
helps "memory, and performance" (distribution page above).

**Updates.** The updater plugin (`@tauri-apps/plugin-updater` 2.14.1) covers Windows and Linux
AppImage, and "needs a signature to verify that the update is from a trusted source. This cannot
be disabled" (https://v2.tauri.app/plugin/updater/). That matches the phone's rule that only
CI-signed updates run.

## React Native on the desktop

### react-native-windows

**Version.** 0.85.2 (2026-11-13); 0.85.0 came out on 2026-10-20
(https://github.com/microsoft/react-native-windows/releases). React Native itself is at 0.88.1
(2026-10-27) and the phone is on 0.88.0-rc.4, so the Windows port is three minor versions behind
the phone. Wave could not share one React Native version across phone and desktop today.

**Platforms.** Windows 10 and 11 only, and development only on Windows
(https://microsoft.github.io/react-native-windows/docs/rnw-dependencies). React Native's list of
out-of-tree platforms has no maintained Linux desktop target: the one Linux entry, React Native
Skia (https://reactnative.dev/docs/out-of-tree-platforms), says in its README that "the project is
still in proof of concept" and supports "only Linux (Ubuntu 18)"
(https://github.com/react-native-skia/react-native-skia). This stack covers Windows and leaves
Linux to a second stack.

**Architecture.** The New Architecture (Fabric) is the default for new Windows projects since
0.80.0 and makes them Win32 Windows App SDK apps. Microsoft says it "is not yet at 100% feature
parity with its Old Architecture experience, nor at 100% parity with the upstream platforms", and
that a library that shows its own native UI "will need to re-implement that native UI for Windows"
(https://microsoft.github.io/react-native-windows/docs/new-architecture).

**Core and Effect.** Both run in Hermes on the phone already, so they run here.

**UI reuse.** Core components (`View`, `Text`, `ScrollView`, `FlatList`) exist. The libraries the
phone's UI leans on do not list Windows support in React Native Directory's data
(https://reactnative.directory/api/libraries, read 2026-11-17): `react-native-reanimated`,
`react-native-gesture-handler`, `react-native-screens`, `react-native-safe-area-context`,
`expo-image` and `expo-sqlite` are all `windows: false`; `react-native-svg` is `true`. Expo's
modules target Android, iOS, macOS, tvOS and web (the platform list on
https://docs.expo.dev/versions/latest/sdk/sqlite/), so Expo Router, expo-sqlite and expo-updates
have no Windows build. Reanimated 4 also requires the New Architecture
(https://docs.swmansion.com/react-native-reanimated/docs/guides/compatibility/). Skia's and
uniwind's Windows support is unverified; uniwind's docs name iOS, Android, tvOS and web
(https://docs.uniwind.dev/llms.txt). The 55 files on Reanimated and 23 on Gesture Handler would
need other answers.

The maintainer of react-native-web describes the same limit from the other side: "you can't simply
run an existing RN mobile app on Windows, you need to use the RNfWindows API extensions otherwise
you get no mouse support, no multi-window support"
(https://github.com/necolas/react-native-web/discussions/2646).

**SQLite, tags, scanning.** No Drizzle driver for a Windows React Native SQLite module was found;
this is unverified beyond `expo-sqlite` and the drivers in `drizzle-orm` 0.45.4 (`expo-sqlite`,
`op-sqlite`). The scanner, watcher and player would be native Windows modules in C++ or C#.

**Long lists.** `FlatList` is a core component. Legend List is "100% JS" with no native module
(https://github.com/LegendApp/legend-list), which suggests it runs; unverified on Windows.

**Size and memory.** Unverified. No webview and no Chromium; the app is native Windows UI with
Hermes.

### react-native-web inside a shell

This is a web app whose components come from `react-native-web` instead of React DOM directly. It
needs a shell, which is Electron or Tauri, and inherits that shell's answers for SQLite, tags,
scanning, size, memory, Linux and updates. What it changes is the UI layer.

**Version and status.** 0.21.4 (2026-10-08). The releases before it were 0.21.3 on 2026-09-25 and
0.21.2 on 2025-10-16, an eleven-month gap
(https://github.com/necolas/react-native-web/releases). Its maintainer wrote on 2024-04-01: "I
will continue to review PRs and merge fixes. But I don't expect to put significant time into major
development initiatives", and "there is no investment at Meta in RNfWeb by either the Web or RN
teams". In the same thread he wrote that "using RNfWeb to bring existing RN apps to Web is not a
good use case. We tried this internally at Meta and found that RN apps are simply missing too
much semantic information to produce quality web apps as output", and confirmed the view on
2025-05-06 (https://github.com/necolas/react-native-web/discussions/2646). He points new projects
to React Strict DOM, whose last npm release is 0.0.55 (2026-01-09). Expo still documents
react-native-web as its web target (https://docs.expo.dev/workflow/web/).

**What carries over.**

- uniwind documents a Vite setup "through React Native Web, Tailwind, and the Uniwind Vite
  plugin", for Vite 7 and 8 (https://docs.uniwind.dev/vite.md). The phone's `className` strings
  and `global.css` would work as they are.
- Legend List has a React DOM entry (`@legendapp/list/react`).
- Reanimated runs in a browser with everything "implemented purely in JavaScript, hence the
  efficiency of the animations might be lower"
  (https://docs.swmansion.com/react-native-reanimated/docs/guides/web-support/). Rule 7 (time-driven
  UI off the JS thread) does not hold there in the phone's sense.
- `expo-sqlite` runs on web as WebAssembly. It needs `Cross-Origin-Embedder-Policy` and
  `Cross-Origin-Opener-Policy` headers for `SharedArrayBuffer`, and its web build has no full-text
  search unless rebuilt (https://docs.expo.dev/versions/latest/sdk/sqlite/). Where that database
  is stored on disk, and whether a desktop shell can serve those headers, is unverified. The
  shell's native SQLite avoids the question.
- Skia's and Gesture Handler's web support is unverified in this run (their docs pages did not
  load).

**What does not.** The two local Expo modules (`wave-native`, `wave-glass`) are Kotlin. Every
screen that calls them needs a desktop implementation behind the same Effect service. Mouse
hover, right-click menus, keyboard navigation, resizable columns and drag between panes are not in
the phone's components.

## Costs that are the same in every stack

- The scanner, the player and the YT Music client are Kotlin on the phone. Each stack rewrites
  them: in Node, in Rust, or as Windows native modules.
- The desktop layout is new UI. Reuse below the screens (Core's view models, the catalogue, the
  Effect services' interfaces, colour tokens) is available to all four.
- `expo-sqlite/kv-store`, `expo-updates`, `expo-router` and `expo-image` have no desktop build
  outside react-native-web.
- Linux needs one inotify watch per watched folder, and the default limit can be too low for a
  large library.

## Open risks

1. **Playback was not researched.** The phone's player is Media3 with gapless playback, a
   two-player crossfade and a per-song gain stage. Whether a webview's audio element or Web Audio
   can do the same, on Chromium and on WebKitGTK with GStreamer, decides more than anything in
   this note. A native audio path (Rust in Tauri, a native module or a helper process in
   Electron) is the alternative and has its own cost.
2. **WebKitGTK is unmeasured for Wave.** The reports of poor performance are from users in issue
   threads. A long virtualized table and audio playback on Ubuntu and Fedora need a real run
   before Tauri 2 on Linux can be judged.
3. **Tauri 3 timing.** Its CEF runtime would give Linux a Chromium engine, at a size closer to
   Electron's. It is alpha, with no date found.
4. **Drizzle over IPC in Tauri.** Transaction behaviour through the SQL plugin and the
   `sqlite-proxy` driver is unverified. Scan saves use one transaction per 100 files.
5. **Drizzle 1.0.** The `node:sqlite` driver is in the 1.0 release candidate docs, not in 0.45.4.
   Moving the phone and the desktop to 1.0 together is a separate decision.
6. **Memory has no number.** No primary source gives memory use for any of the four. It needs a
   measurement with Wave's own UI and a large library.
7. **react-native-windows lags and stops at Windows.** It is three minors behind React Native,
   and the animation, gesture and navigation libraries the phone uses list no Windows support.
   Choosing it means a second stack for Linux.
8. **react-native-web gets fixes only.** Its maintainer advises against using it to port a phone
   app. The phone's styling would carry over, and the phone's interaction model would come with
   it.
9. **Electron's upgrade pace.** A major every 8 weeks with three supported means regular
   upgrades, and a native module such as `better-sqlite3` is rebuilt on each.
10. **Signing and updates.** The phone runs only CI-signed updates. Tauri's updater enforces
    signatures. Electron's built-in updater has no Linux path, and code signing on Windows was
    not researched for either.
