# #1610 Press feedback drawn by a native view, on the weak emulator

Ticket #1610, part of spec #1599. Branch `feat/1610-native-press-feedback`. The code is
`7bdf68325`, merged with `feat/1599-navigation-from-lift` at `8c3cceaaf` (`71625025c`), and later
with its tip `c1a429b3d` (`0907a3559`), which only brought #1590 and #1600.

**Every device timing below is an emulator result.** Emulator: `wave-marquee`, weak profile
(`scripts/perf/weakEmulator.ts`: 2 cores on 2 host CPUs, GPU `swiftshader_indirect`, 4096 MB),
Android 15, my own instance `emulator-5610`, run inside `~/.wave/weak-slot.sh` (slot 3) on 30
November 2026. The Xiaomi wasn't measured, so its criterion is unverified. The 120 fps recording
of a press is unverified too: the emulator draws at 60 Hz. The press curve (140 ms ease-out, as
Reanimated's `withTiming`) is checked by `PressLookTest.kt` instead.

## What changed

Every `Press` is a native `WavePressView` (`modules/wave-glass`) around a plain `Pressable`. The
box sinks and dims itself on the UI thread from its own `dispatchTouchEvent`: finger down, the
finger leaving and re-entering the press rect, lift and cancel. JS only tells it what it can't
see (a press in the hit slop, a press a gesture handler ended), with the touch's timestamp so a
late signal is dropped (`PressTouch.kt`). Press no longer renders on press in or out, and holds no
shared value or animated style. Core's `splitPressStyle` splits the style: the box takes where the
press sits, the `Pressable` how it looks.

## Numbers

The perf runner (`scripts/perf/perf.ts run`), because #1600's timing line wasn't on the
integration branch when these builds were made. It arrived later (`c1a429b3d`), after the
measuring session. Steps: `tab-switch`, `push-settings` and `hold-song`,
`--song "Breathing Again 3" --iterations 5 --launch-settle 15000`, one launch per step.

Builds, all full x86_64 release perf builds (`EXPO_PUBLIC_WAVE_PERF=1`):

- **before**: `8c3cceaaf`, the integration branch this ticket was merged onto.
- **after**: `71625025c`, this ticket on that base.
- **0.93.0**: #1574's perf APK (`/c/w/1574-out/v0930/apk/wave.apk`).

Each build ran twice in the same session (before, after, before2, after2), on one seed
(`scripts/perf/seed.ts`: 3,000 songs) restored before each build, with the simple verdict.
Median / p90 in ms; long tasks in ms.

| Step               | Build   |  Response | First frame | Long tasks |
| ------------------ | ------- | --------: | ----------: | ---------: |
| tab-switch         | 0.93.0  |         — |           — |          — |
| tab-switch         | before  |  957/2238 |    722/1228 |        494 |
| tab-switch         | after   |  925/1854 |    970/1957 |        882 |
| tab-switch         | before2 |  744/1705 |    681/1579 |        594 |
| tab-switch         | after2  |  587/1581 |    732/2155 |        512 |
| push-settings push | 0.93.0  | 1579/4322 |   1502/1885 |        126 |
| push-settings push | before  |   494/897 |    725/1595 |         25 |
| push-settings push | after   | 1062/1387 |   2058/2499 |         71 |
| push-settings push | before2 |  672/2232 |    505/1739 |         40 |
| push-settings push | after2  |   513/748 |    934/1220 |         26 |
| push-settings pop  | 0.93.0  | 1451/4249 |   1277/2177 |        119 |
| push-settings pop  | before  |   396/497 |     511/748 |         24 |
| push-settings pop  | after   |  821/1412 |    802/1688 |         62 |
| push-settings pop  | before2 |   305/446 |     355/379 |         39 |
| push-settings pop  | after2  |   458/826 |     631/835 |         18 |

0.93.0's tab-switch wasn't measured: the runner didn't find Library in that round.

| hold-song menu | First frame | Long tasks |
| -------------- | ----------: | ---------: |
| 0.93.0         |     179/292 |        143 |
| before         |     384/395 |         32 |
| after          |     166/531 |         49 |
| before2        |     480/574 |         40 |
| after2         |     397/418 |         26 |

The runner's tab spans, before / after / before2 / after2: `tab.commit` 606, 612, 432, 375 ms;
`tab.layout` 847, 804, 636, 528 ms. Settle is left out: some of its values are negative.

Rounds of the same build differ by 200 to 600 ms here, as #1574 found on this profile. Before and
after overlap on every step; the second round has after ahead on tab-switch, behind on push and
pop's first frame.

### Against 0.93.0

- **The hold-song menu's first frame is slower than 0.93.0's 179 ms** in before (384), before2
  (480) and after2 (397); after's first round (166) isn't. It's slower on the base too, so this
  ticket didn't cause it.
- **The push's first frame in after's first round (2058 ms) is slower than 0.93.0's 1502 ms.**
  after2 (934 ms) is faster.
- Every other measured step is faster than 0.93.0.

### Desktop (Node) mount timing

`apps/mobile/src/motion/pressMountCost.test.ts` mounts 150 tiles and rows in the render harness.
Run alternately five times each on this machine, with the base's `motion/` and harness checked
out for "before": before 41.0–84.1 ms (median 57.5), after 53.8–74.1 ms (median 70.7), about
380 and 470 µs per press. The ranges overlap; the harness doesn't show a per-row JS saving. Both
make no shared value or animated style at mount (the base was already lazy, #1423). After makes
none on a touch either, and a touch renders nothing in JS; before created the press animation on
the first touch.

## On the device

**The native box shows a held touch as the old press did.** One session (`diag.sh`, inside
`~/.wave/weak-slot-fifo.sh`, slot 2, 30 November 09:56 to 10:13) held the Home header's Settings
gear with `input motionevent DOWN`, took screenshots at 0.25, 0.6, 1.0 and 1.4 s, then lifted, in
before and after. In both builds the gear is unpressed at 0.25 s (the `input` command's own start
on this profile) and dimmed and sunk at 0.6, 1.0 and 1.4 s, pixel for pixel the same: the gear's
darkest pixel goes from 25 to 98 and its mean from 220 to 226 in both.

Not shown on the device: the same hold on a song row. The seed failed in that session (the
guest's shared storage was gone: `Transport endpoint is not connected`), so Library › Songs was
empty. In the measuring session, a 1.5 s `input swipe` on "Breathing Again 3" caught the row
pressed at 1.3 s in before and not yet pressed in after; with the gear result, that is the
`input` command starting late rather than the box missing the touch, but it is unverified for a
row. Once the menu is open both builds look the same: the origin row stays highlighted.

## What the family session should look at

- The hold: on Library › Songs, hold "Breathing Again 3". The row should look pressed (dimmed
  and slightly smaller) from the finger down until the menu opens, and the origin row stays
  highlighted while the menu is open. Same for a tile on Home and the Settings gear.
- A scroll that starts on a row: the row stops looking pressed as the list scrolls.
- The steps above, with #1600's `Slow …` lines now on the branch (tab switch, push, pop).
- Ready scripts on the build machine, in `C:\w\1577-1610-out\`: `session.sh` (boot, seed, the
  runner rounds per build, a hold screenshot) and `diag.sh` (held-touch screenshots, with
  `input motionevent` DOWN and UP so a screenshot can be taken mid-hold). Both wait until Library
  is on screen before measuring; the first launch after a seed outlasts the runner's own wait.
