# #1566 Choose how hidden tabs are kept from Settings › Developer

> Removed by #1893: Settings › Developer and this choice are gone, every phone keeps the default,
> and a start deletes `wave.tabs.choice`. What follows is the record of the setting as it was.

Ticket #1566, part of spec #1568. Branch `feat/1566-hidden-tabs-setting`, commit `e983af1b2`.

**Every number below is an emulator result**: `wave-marquee`, weak profile (2 cores on 2 host
CPUs, GPU `swiftshader_indirect`, 4096 MB), Android 15, a perf build of `e983af1b2` on a native
build of the same commit, the reference Library seeded (`scripts/perf/seed.ts`), network off. The
Xiaomi wasn't touched.

## What it does

Settings › Developer › Hidden tabs keeps a choice on the phone (`wave.tabs.choice`) that applies
from the next start, over the measured verdict's default: Default, Freeze, Thaw, Keep layout,
Attach, Overlay. A bundle's `EXPO_PUBLIC_WAVE_TABS` still wins. The app log's `WaveTabs` start
line names the setting when it picked, and a perf run's `tabs.screens` names the choice in force
(`detach,display-none,freeze,retain=5`, `attach,keep-layout,retain=5` and so on).

Overlay is new: a hidden tab stays attached and laid out under the shown one at opacity 0, out of
touches and screen readers, so its return neither re-attaches nor redraws its views
(the first change #1568's Xiaomi traces rank). On the emulator, with Library and Playlists hidden under Home, a tap on
a Home card opened that card, and Playlists' rows weren't in the accessibility tree.

The Developer screen is on the untranslated-text allowlist (`scripts/ci/untranslated-text.mjs`), as
the rest of its text is, so its new rows are English only.

## The blank screen after choosing Freeze

Choosing Freeze and starting Wave again left a blank screen on emulator-5560. It wasn't this
ticket's code and it wasn't Freeze. The APK was a repack of this branch's JS into the kept base APK
(`~/.wave/base-apk`, built from `e06e19757`, 0.85.2). Its native module predates #1502 and has no
`WaveSoulseek.setDownloadWifiOnly`. When the startup work "downloads" ran, `tellJournal`
(`settings/downloadWifiOnly.ts`) threw `TypeError: undefined is not a function`. React Native tore
the surface down and left the empty FrameLayout. Logcat has the error under `ReactNativeJS` and
`BridgelessReact`, with no `FATAL` line.

Default failed the same way on the same APK, only later: about 68 s after the start against about
11 s with Freeze, since startup work waits for a settled screen and quiet frames. On a native build
of `e983af1b2`, every choice started and switched tabs, Freeze included, with no host exception.
Any current JS repacked onto that base APK has the same problem, so a repack for the emulator
needs a newer base.

## A return to Home

`perf.ts run --scenario tab-switch` (ten warm switches across Home, Library and Playlists, three
iterations after a warm-up), one choice a run, set through the setting before each run. Rows are
the switches to Home (steps 2, 5 and 8, nine a run), median / p90 in ms. "Longest frame" is the
step's longest frame. The emulator has no measured verdict, so its Default is Thaw.

**Session 1**, 04:49 to 05:22 UTC, the PC quiet, runs in the order overlay, thaw, overlay, thaw,
freeze, overlay (a first freeze run couldn't find the Library tab after its launch and measured
nothing):

| Choice  | Runs | Returns | `tab.commit` |  Response | First frame | First frame, each run | Longest frame |
| ------- | ---: | ------: | -----------: | --------: | ----------: | --------------------- | ------------: |
| Freeze  |    1 |       9 |     80 / 269 | 186 / 485 |   256 / 360 | 256                   |     474 / 594 |
| Thaw    |    2 |      18 |      52 / 85 | 112 / 198 |   293 / 444 | 226, 326              |    409 / 2383 |
| Overlay |    3 |      27 |     87 / 237 | 150 / 513 |   245 / 487 | 249, 220, 243         |     457 / 856 |

**Session 2**, 05:59 to 06:30 UTC, other agents' installs and builds running, in the order
freeze, thaw, overlay, freeze, thaw. Every choice was two to four times slower than in session 1:

| Choice  | Runs | Returns | `tab.commit` |   Response | First frame | First frame, each run | Longest frame |
| ------- | ---: | ------: | -----------: | ---------: | ----------: | --------------------- | ------------: |
| Freeze  |    2 |      18 |   480 / 1479 | 816 / 2307 |  965 / 2581 | 960, 1149             |    764 / 2228 |
| Thaw    |    2 |      18 |    243 / 412 |  413 / 754 |  826 / 1177 | 854, 826              |     635 / 978 |
| Overlay |    1 |       9 |   199 / 2085 | 281 / 3001 |  659 / 2433 | 659                   |    763 / 2153 |

Two more runs, freeze and thaw at 05:23 and 05:29, overlapped another worktree's Gradle build and
are left out. They were 1,083 and 975 ms at the first frame.

## What the numbers say

- **The setting works for measuring.** Each run's `tabs.screens` matched the choice, with no new
  build and no data loss between runs: what the Xiaomi needs.
- **The emulator doesn't separate the three.** In the quiet session the first-frame medians are
  within 50 ms of each other, inside one choice's run-to-run spread (Thaw: 226 and 326). Overlay
  was fastest or level in both sessions. Freeze was never faster than Thaw, as on the Xiaomi's logs
  (#1557's evidence against #1550's traces).
- **Why it can't answer the question.** On the Xiaomi the cost is one UI frame of 400 to 470 ms:
  Home re-attached and its whole tree redrawn. On the emulator its software GPU takes most of each
  frame whatever the choice: on average 30 to 32 ms issuing and 73 to 77 ms after the swap, against
  1 to 3 ms drawing (session 1's freeze, thaw and overlay runs). The attach and redraw Overlay avoids
  are a small share of that. Measure it on the Xiaomi through this setting.
- **What Overlay costs.** Its frames spent more on sync (9.4 ms mean against 3.6 to 3.9) and on
  drawing (2.8 against 0.9 to 1.5): the hidden tabs stay in the window's display list. PSS after `tab-switch` didn't
  differ: 376 to 411 MB for Overlay, 363 to 386 for Freeze, 378 to 427 for Thaw (each run but
  Overlay's first, the first after the seed, at 582).

## How the numbers were taken

A native x86_64 release build of `e983af1b2` (`scripts/emulator-apk.sh`'s steps, with the
Calibration workarounds in `1559-weak-emulator-profile.md`), then its JS swapped for a perf bundle
(`EXPO_PUBLIC_WAVE_PERF=1`, no `EXPO_PUBLIC_WAVE_TABS`). A second weak-profile instance
(`weakEmulator.ts --port 5562`, its qemu process moved to two other physical cores), since another
session was using emulator-5560. Seeded, network off, then for each run:

```sh
# the choice, as Settings › Developer writes it (one run's choice was picked in the UI itself)
adb -s emulator-5562 shell "sqlite3 /data/data/dev.leoperez.wave/files/SQLite/ExpoSQLiteStorage \
  \"insert or replace into storage(key,value) values('wave.tabs.choice','<choice>')\""
node scripts/perf/perf.ts run --serial emulator-5562 --scenario tab-switch \
  --label 1566-<choice>-r<n> --commit e983af1b2 --meta choice=<choice>
```

The fixture wasn't changed: the emulator's tab bar has Playlists.
