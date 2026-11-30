# #1601 The tab bar switches kept tabs on the UI thread (`ui-switch`), on the weak emulator

Ticket #1601, part of spec #1599. Branch `feat/1601-ui-thread-tab-switch`, code at `8a5aa53ee`, on
`feat/1599-navigation-from-lift` at `7b317db50`.

**Every timing below is an emulator result.** Emulator: `wave-marquee`, weak profile
(`scripts/perf/weakEmulator.ts`: 2 cores on 2 host CPUs, GPU `swiftshader_indirect`, 4096 MB). It
was my own instance, `emulator-5660`, run inside `~/.wave/weak-slot.sh`. The run was on 30 November
2026, 09:40 to 10:30 UTC. The host was loaded: JS waited 170 to 280 ms on a tap in every build.
**The Xiaomi wasn't measured, so its criterion is unverified.** The weak phone's default is
unchanged (`freeze`).

## What changed

Settings › Developer › Hidden tabs has a new choice, **UI switch** (`ui-switch`). It is built on
`overlay`: every kept tab stays in the window. Home and the two latest other kept tabs stay
attached and laid out (Core's `attachedTabs`, at most `ATTACHED_TABS_LIMIT` = 3). Each of those
tabs' views takes its opacity and touches from one shared value: the tab the UI thread shows. A
worklet on each tab of the bar sets that value on the lift and hands the tap to JS, which navigates
as before. The bar draws both faces of each tab, and the highlight follows the same value. Other
kept tabs are `display: none` and take JS's switch. While a screen reader runs, every tap takes JS's
switch.

The UI thread doesn't change z-order. Fabric reorders siblings by removing and adding their views
again, and that is the re-attach this change avoids. A tab the UI thread hides goes to opacity 0
and stops taking touches.

## Numbers

Three repacks of one full x86_64 perf build of this branch (`99881cf8e`, with #1600's native
UI-frame stamp, `awaitTimingUiFrame`), all on the same seed and the same instance:

- **Before:** the integration tip `7b317db50`, default hidden tabs. A weak verdict gives `freeze`.
- **ui-switch:** this branch, `EXPO_PUBLIC_WAVE_TABS=ui-switch`.
- **overlay:** this branch, `EXPO_PUBLIC_WAVE_TABS=overlay`.

### The runner's first frame on screen

From `perf.ts run` (its frame observer, counted from the touch; `adb input tap` lifts within about
1 ms). Median / p90 / max in ms.

| Step                                      |           Before |           ui-switch |           overlay |
| ----------------------------------------- | ---------------: | ------------------: | ----------------: |
| Tab switch (20: Home, Library, Playlists) | 641 / 896 / 1146 | **267 / 434 / 594** | 810 / 1214 / 1742 |
| Push to Settings (10)                     |   680 / – / 1404 |      458 / – / 1373 |     503 / – / 825 |

### The app log's timing line (#1600)

`python -I routes.py wave.log`, the first frame, median / max in ms (number of lines in brackets).
Under `ui-switch` a switch to an attached tab counts its first frame from the worklet's frame stamp,
so the commit doesn't gate it.

| Step                  |          Before |          ui-switch |          overlay | 0.93.0 (#1574, two runs) |
| --------------------- | --------------: | -----------------: | ---------------: | -----------------------: |
| Tab to Home           | 1100 / 1500 (9) |  **543 / 689** (9) |  1000 / 2300 (9) |  866 / 1572, 1062 / 2013 |
| Tab to Library        | 766 / 1700 (10) | **433 / 858** (10) | 1200 / 3000 (10) |    467 / 660, 792 / 1497 |
| Push: Home › Settings | 1600 / 4300 (6) |    1450 / 9500 (6) |  1500 / 2200 (6) |   579 / 1073, 360 / 1157 |
| Pop: Settings › Home  |  890 / 2100 (6) |     548 / 1100 (6) |    480 / 825 (6) |     481 / 870, 446 / 631 |

Other fields on the tab switches, median ms:

| Build     | Home: JS waited / dispatch / response | Library: JS waited / dispatch / response |
| --------- | ------------------------------------: | ---------------------------------------: |
| Before    |                       252 / 257 / 376 |                          278 / 342 / 424 |
| ui-switch |                        209 / 10 / 201 |                          172 / 127 / 288 |
| overlay   |                       257 / 262 / 314 |                          282 / 288 / 376 |

The switch is made before JS's commit. Several `ui-switch` lines have a first frame earlier than
the response, which can't happen when the commit draws the tab: 433 against 549 ms, 245 against 403,
142 against 348.

### Not one or two frames on this emulator

**The criterion "draws in one or two frames from the lift" isn't met on the emulator.** The first
frame begun after the worklet's stamp finishes 140 to 860 ms after the lift. This profile draws on
the CPU (SwiftShader): the runner's mean "GPU after swap" is 142 ms a frame in this run under
`ui-switch`, and every frame it counted was late. Showing an attached Home means drawing its whole
tree in that frame. The spec says the emulator can't show this gain: on the Xiaomi's GPU that draw
is the 215–265 ms of #1568's traces, without the 155–179 ms re-attach. The Xiaomi has to settle
whether a kept tab draws within 50 ms of the lift.

### Memory

`dumpsys meminfo` after each build's tab-switch run, with all three tabs visited (Home, Library and
Playlists, all attached under `ui-switch`):

| Build     | Total PSS | Total RSS | Native heap | Views |
| --------- | --------: | --------: | ----------: | ----: |
| Before    |    344 MB |    498 MB |      133 MB |  2615 |
| ui-switch |    359 MB |    527 MB |      127 MB |  2651 |
| overlay   |    398 MB |    567 MB |      152 MB |  2737 |

The runner's PSS: 370, 367 and 407 MB. `ui-switch` costs about 15 MB of PSS over `freeze` with three
tabs attached. `overlay`, which keeps every kept tab laid out, costs about 55 MB.
`perf/memoryGuards.test.ts` holds the limit: Home and two other tabs at most, kept tabs past that
out of sight, and no phone on `ui-switch` by default.

### Against 0.93.0

- **Tab switches:** `ui-switch`'s medians are under both 0.93.0 runs, for Home and for Library.
  Before's Tab to Home (1100 ms) is above both 0.93.0 runs, and overlay's tab medians are above
  one or both.
- **Push and pop are slower than #1574's 0.93.0 numbers in every build here, before included.**
  Push: 1450 to 1600 ms against 360 to 579 ms. Pop under `ui-switch` is 548 against 446 to 481 ms.
  The comparison isn't like for like. #1574's 0.93.0 numbers are JS's frame after the commit, on
  the `b66` base without native frame timing, on a quieter host. This run's first frame is the
  native frame on screen, and JS waited 170 to 310 ms before every step. This change doesn't
  touch push or pop. A push or pop under `ui-switch` is no slower than before on the same host:
  push 1450 against 1600 ms, pop 548 against 890 ms.

## How it was measured

- **APKs.** A full x86_64 release perf build of `99881cf8e` (`/c/w/1577-1601-out/full.apk`). The
  three variants were repacked onto it, so they share one native build. They were installed with
  `pm install`, install-time dexopt skipped, and checked by `md5sum`.
- **Library.** `scripts/perf/seed.ts` (3,000 songs, 60 playlists, 12,000 plays). Wave was started
  twice (150 s, then 90 s), then the database and the key-value store were saved. Both were restored
  before each build, with the weak verdict (`simple`) set.
- **Steps.** `perf.ts run --scenario push-settings --iterations 5`, then `--scenario tab-switch
--iterations 2` (10 switches each over Home, Library and Playlists), `--song "Breathing Again"
--launch-settle 15000`. Each scenario waited until Settings was on screen. The log was cleared
  before each build and copied after.
- **Correctness.** `chrome/tabRenders.test.ts` checks that an attached tab shows from the shared
  value before any commit, and that a hidden tab can't be touched and is hidden from screen
  readers. It also checks that a kept tab past the limit stays out of sight, that with a screen
  reader on the tabs follow JS's commit, and that nested routes and a re-tap's pop work as before.
  Core's `tabSwitch.test.ts` checks that rapid taps settle on the last tab.

## For the family measurement

This ticket's one emulator session (above) showed the UI-thread switch working on the device. The
family session on `feat/1599-navigation-from-lift` should look at:

- **Which build.** `ui-switch` isn't the default, so measure it in a bundle built with
  `EXPO_PUBLIC_WAVE_TABS=ui-switch`, or pick Settings › Developer › Hidden tabs › UI switch and
  start Wave again. The startup line confirms it: `WaveTabs: Hidden tabs:
attach,keep-layout,ui-switch,retain=5 (…)`. The default (`freeze`) is the comparison.
- **Native base.** The first frame of a UI-thread switch needs #1600's `awaitTimingUiFrame`, so
  repack onto a full build that has it, for example `C:\w\1577-1601-out\full.apk` (`99881cf8e`), not
  the `b66` base.
- **Steps.** `perf.ts run --scenario tab-switch --iterations 2` (Home, Library and Playlists, all
  three attached under `ui-switch`). Compare the runner's `first frame` per switch with the
  `Slow tab to …` lines (`python -I routes.py wave.log`). A UI-thread switch can have a first frame
  earlier than its `response`.
- **Memory.** `dumpsys meminfo dev.leoperez.wave` after the tab switches: `ui-switch` should stay
  within about 15 MB of PSS of `freeze`, and `overlay` costs about 55 MB.
- **Ready scripts.** `C:\w\1577-1601-out\run-session.sh` runs `session.sh` (boot `emulator-5660`,
  install, seed, then measure `before`, `ui-switch` and `overlay`, then shut down) inside
  `weak-slot-fifo.sh`. `repack-all.sh` makes the three APKs, and `measure.sh`, `seed.sh`,
  `install.sh` and `routes.py` are the steps. Point `before` at the family's comparison build.
- **The Xiaomi.** The gain this targets (no re-attach, Home drawn by the GPU) shows only on the
  phone: compare `default`, `overlay` and `UI switch` in one session through Settings › Developer.
