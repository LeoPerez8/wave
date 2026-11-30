# #1600 The timing line counts from the lift, on the weak emulator

Ticket #1600, part of spec #1599. Branch `feat/1600-lift-timing-line`. The code is `fb3d51bac`, on
`feat/1599-navigation-from-lift` at `140fefc89` (main's tip).

**Every timing below is an emulator result.** Emulator: `wave-marquee`, weak profile
(`scripts/perf/weakEmulator.ts`: 2 cores on 2 host CPUs, GPU `swiftshader_indirect`, 4096 MB). It
was my own instance, `emulator-5620`, run inside `~/.wave/weak-slot.sh` (its own two host CPUs).
Runs were on 30 November 2026, 01:43 to 02:02 and 02:56 to 03:06 UTC. The Xiaomi wasn't measured, so its criterion is unverified.

## What the log shows

The new fields appear on the weak emulator for a tab switch and for Now Playing open. All tab
switches logged count `from the lift`: 19 lines.

```text
Slow tab to /library from /: held 0 ms, JS waited 108 ms, dispatch +122 ms, response 259 ms,
first frame 415 ms, settled 647 ms (budget 100 ms response / 50 ms first frame, from the lift);
meanwhile: none; longest JS block 178 ms; renders over 30 ms: (tabs) 129 ms at +132 ms,
tab:library 123 ms at +137 ms, LibraryScreen 123 ms at +138 ms, HomeSection(recently-added) 80 ms
at +180 ms

Slow Now Playing open to Now Playing from /: held 0 ms, JS waited 2.0 s, dispatch +2.0 s,
response 2.0 s, first frame 2.9 s, settled 8.6 s (budget 50 ms response / 50 ms first frame, from
the lift); meanwhile: none; longest JS block 1.2 s
```

**Push and pop on this branch's build are unverified.** In both slotted runs of `push-settings`,
the runner didn't find the Settings button: Wave was still on its splash screen after its first
launch following a seed, and that launch outlasted the runner's wait. A third run, which first
waits until Settings is on screen, never got a weak slot within two hours, so it never ran. The
push and pop paths stamp their dispatch from the same probe as a tab switch
(`TimingDispatchProbe`, on expo-router's routing queue), and the app tests cover them.

## Numbers

Taken from the app log's `Slow …` lines, `python -I routes.py wave.log`: the first frame, median /
max in ms. `adb shell input tap` lifts within about 1 ms of the touch, so the old zero (finger
down) and the new one (lift) are the same here, and before and after compare directly.

| Step                  | Before (integration tip) | After (this branch) | 0.93.0 (#1574, two runs) |
| --------------------- | -----------------------: | ------------------: | -----------------------: |
| Tab to Home           |            212 / 312 (9) |       311 / 612 (9) |  866 / 1572, 1062 / 2013 |
| Tab to Library        |           277 / 431 (10) |      133 / 415 (10) |    467 / 660, 792 / 1497 |
| Push: Home › Settings |            290 / 479 (6) |          unverified |   579 / 1073, 360 / 1157 |
| Pop: Settings › Home  |             82 / 119 (6) |          unverified |     481 / 870, 446 / 631 |
| Now Playing open      |             66 / 140 (5) |    652 / 2900 (6)\* |    not measured in #1574 |

The number in brackets is how many steps the log holds.

\* This branch's Now Playing open ran in the first minutes after a fresh launch on a new seed,
with JS still busy: `JS waited` was 210 ms median and 2.0 s at most. The integration tip's opens
followed a warm push-settings run in the same launch. The two rows don't compare.

The new fields on this branch's tab switches, median / max in ms:

| Step           | JS waited | Dispatch |  Response |
| -------------- | --------: | -------: | --------: |
| Tab to Home    |   30 / 70 | 40 / 108 | 176 / 281 |
| Tab to Library |  29 / 108 | 46 / 122 |  74 / 259 |

The runner's own table (`perf.ts run`, first frame from the touch, median / p90) agrees for tab
switches: integration tip 106 / 157 ms, this branch 112 / 154 ms, over 20 switches each.

### Against 0.93.0

**No step measured here is slower than 0.93.0.** Every first-frame median of either build is under
0.93.0's runs. Push and pop weren't measured on this branch's build, and #1574 didn't measure Now
Playing open, so those have no comparison.

### Against the integration tip

**Tab to Home is about 100 ms slower on this branch's median (311 against 212 ms).** Tab to Library
is 144 ms faster (133 against 277 ms). #1574 found medians moving 200 to 400 ms between runs of
the same build on this profile. Both differences are inside that range, and they go opposite ways.
The branch adds one effect per routing-queue change and a few timestamps per step; nothing in it
runs on a tab switch's render path.

## How each build was measured

- **APKs.** Both are repacked perf builds (`EXPO_PUBLIC_WAVE_PERF=1`) on the full x86_64 release
  in `/c/w/b66`, built from `e983af1b2`, the base #1574 used for 0.93.0. Before is the JS of
  `140fefc89`, after is `fb3d51bac`. That base has neither `AndroidFirstFrames` nor the new
  `awaitTimingUiFrame`, so `first frame` is JS's frame after the commit in all three columns. #1608
  (instant push and pop on simple effects) came after both builds.
- **Library.** `scripts/perf/seed.ts` from this branch: 3,000 songs, 60 playlists, 12,000 plays,
  5 follows with releases. The same `wave.db` was restored before each build.
- **Steps.** `perf.ts run` with `tab-switch` (2 iterations of 10 switches), then `push-settings`
  and `now-playing` (5 each), `--song "Breathing Again" --launch-settle 15000`. The app log was
  cleared before each build and copied after.
- **Install.** `adb install` crashed the guest's system_server twice. The APK was pushed and
  installed with `pm install`, with install-time dexopt skipped, and checked by `md5sum`.
- **0.93.0.** These are #1574's numbers (`docs/performance/1574-bisect-093.md`), the app log's JS
  first frame on the same profile, base APK and seed. They are from the touch, which equals the
  lift for these scripted taps.
