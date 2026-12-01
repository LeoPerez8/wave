# Delivery lane: #1599 and #1577 on the weak emulator

This is the one measurement session both deliveries were checked with (owner's decision: measure per
family, not per ticket). The Xiaomi was not reachable, so its criteria stay unverified. Scripts:
`~/.wave/lane/` on the measuring PC (`build.sh`, `trace-build.sh`, `lane.sh`, `journey.sh`,
`cold.sh`, `parse.py`).

## Reading the pop counts

Wave writes a line only for a step past its budget. Since #1569 (on main before this delivery), the
budget check uses the frame Android drew on screen, while 0.93.0 checks JS's frame. A pop's JS
frame is 0 ms on every build, and its on-screen frame is 60–90 ms, so most pops on main and later
cross the 50 ms budget and 0.93.0's mostly don't. The counts (8 on 0.93.0, 37 main, 43 nav, 35
comp, 45 all) compare two instruments, not two speeds. Compare the medians: the pops are within
noise of main and 0.93.0, or faster.

## Decisions taken from this run

- ui-switch (#1601) stays an opt-in mode, not the weak phone's default: in both ui-switch runs the
  screen showed Playlists after a tap on Library (route and bar on Library). The default stays
  `freeze`.
- #1611 stays: slide to choose worked 6 of 6 on every build. Every menu opened within 100 ms of
  the delay, so the veil has no number.

The full report follows, as the lane wrote it.

**Emulator results** (the weak-phone emulator profile, not the Xiaomi). Profile line: `wave-marquee, weak profile: 2 cores on 2 host CPUs, GPU swiftshader_indirect, 4096 MB`

Builds (2–5 are perf JS repacks onto one full x86_64 perf build, `C:\w\1577-1601-out\full.apk` (99881cf8e), whose native code equals every branch tip's, so they differ only in JS):

- `v0930`: 0.93.0 release JS, perf repack on its b66 base (`C:\w\1574-out\v0930\apk\wave.apk`)
- `main`: 140fefc89 origin/main
- `nav`: 39b6e02a6 origin/feat/1599-navigation-from-lift
- `comp`: 5972d18e5 origin/feat/1577-cheaper-computations
- `all`: c5365086b origin/feat/1577-1599-faster
- `nav-ui`: 39b6e02a6 origin/feat/1599-navigation-from-lift EXPO_PUBLIC_WAVE_TABS=ui-switch
- `all-ui`: c5365086b origin/feat/1577-1599-faster EXPO_PUBLIC_WAVE_TABS=ui-switch

Journey rounds per build: v0930 3, main 3, nav 3, comp 3, all 3, nav-ui 1, all-ui 1. One seed, one instance, builds interleaved with the order rotated each round, network off, weak "simple" verdict injected. Numbers in ms unless marked s; median / p90 over every repeat of the step in every round.

"vs 0.93.0" compares the JS first frame (0.93.0 has no on-screen frame; its lines count from the finger down, which a scripted tap holds ~1 ms, and the 120 ms hold is taken off its held taps). "vs main" compares the on-screen first frame. Within noise = difference no larger than the larger round-to-round spread of the per-round medians of the two builds (at least 16 ms).

## Findings and caveats (read these first)

Session: 1 December 2026, 00:12–05:10, slot 1 of `weak-slot-fifo.sh`, emulator-5762, one seed
(3,000 songs, `seed.ts`), network off. The host was quiet tonight: most first frames are 50–150 ms,
against 400 ms–1 s in the loaded sessions of 29–30 November. The steps' absolute numbers are not
comparable with those older sessions. Compare builds only within this report.

- **Only over-budget steps write a line.** Wave logs a step only when it is past its budget (50 ms
  first frame / 100 ms response). Every tab switch and push was logged in every build, so their n is
  complete. Pops were not: of about 17 pops per run, the lines over 3 runs number 8 on 0.93.0,
  37 on main, 43 on nav, 35 on comp and 45 on all. So the pop tables cover only the slow pops, and
  a **higher count means more pops went over budget**. On that count pops are slower than 0.93.0
  on every build since main (the regression is already on main), and all is a little worse than
  main, from nav (43) rather than comp (35). Their medians alone look equal. No build wrote a long-press line: every menu opened
  within 100 ms of the delay, so the #1611 veil has no number here (see slide to choose below).
- **The emulator crashes at Now Playing opens.** qemu died with an access violation (0xc0000005,
  Windows Application log) three times, each within seconds of a Now Playing open by tap: on nav
  (01:00), comp (02:18) and main (04:16). It also happened on nav on 30 November (13:08). 0.93.0
  and all didn't crash in their runs. Comp has no navigation change, so this is the emulator's
  renderer (swiftshader_indirect), not one branch. After a crash the session booted again, put the
  same seed back and redid the run without Now Playing for that build, so **nav, comp and main
  have few or no Now Playing numbers**. The Now Playing tables compare mostly all, all-ui, nav-ui
  and 0.93.0.
- **Bug found in ui-switch mode (nav-ui and all-ui, both builds).** After the tab cycles and three
  Home › Settings pushes and pops, a tap on Library moves the route to `/library` (Wave's log:
  `Slow tab to /library from /` at 05:48:57) and the bar highlights Library, but the screen shows
  **Playlists' content** (`all-ui-r2/missing-albums.png`). Every Library step after it failed, so
  nav-ui and all-ui have no Albums, Songs, long-press, slide, Discover or album-tile numbers. The
  default mode (`freeze`) doesn't do this.
- **Settled is where the navigation family shows most.** First frames are mostly within noise of
  main, but `settled` (renders done) drops in every build with the navigation family: Home ›
  Settings 1.0 s on main against 233 ms on all, Library › Albums 1.1 s against 310 ms, the pops
  from about 650 ms to about 190 ms. Comp alone settles like main.
- **Songs › album push: 6 s down to under 0.6 s.** Opening an album from Library › Songs by slide
  to choose on Go to Album takes about 6 s to first frame on 0.93.0, main and comp, and
  0.48–0.56 s on all and nav. Slide to choose itself worked in every build (6 of 6:
  menu found, slid, album opened).
- **Cold start.** The journey's single cold start per run and the 6 rotated trace-build cold starts
  agree: Home's first frame (commit to frame) is within noise of 0.93.0 and main on every build
  (comp alone is slower than main by its median, +185 ms with a ±178 ms noise). From process
  start, all draws Home 0.76 s sooner than 0.93.0 and 0.54 s sooner than main by median, within
  noise (the spread between cold starts is ±0.8–0.9 s). Comp has one 10 s outlier (round 5).
- **Computations show in the JS blocks and reads.** "Home mix inputs" blocks: 26 per run on
  0.93.0, 8 on main, 2–3 on comp and all. Reads: "list songs" 176 ms (main) to 35 ms (comp, all),
  "read Home's mix songs" 344 to 37 ms, "read release listening" 36 to 5–8 over budget per run,
  "read the videos the owner knows" and "read Home's playlist seed ids" gone on comp and all.
  "Library read replay" blocks: 92 per run on 0.93.0, 22 on main, 9 on all. Not better:
  "rendering (tabs)" grew from 2.7 s per run (main) to 3.5 s (all; nav 2.8 s, comp 2.8 s), and
  "Recap availability" from 57 ms to 484 ms per run (comp 292 ms, so it comes from comp).
- **Memory** (PSS after 2 min idle on Home, playing): 0.93.0 551 MB, main 482, nav 513 (+31 vs
  main), comp 436 (−46), all 471 (−11). Pushing Settings adds nothing measurable on any build.
- Network was off for the whole session (the seed ships its own radio pages: 77 catalog songs,
  1,077 radios), so the Discover slider moved but no rerank line was written in any build.

## Steps

### cold start in the journey: Home (log line, 1 per run)

| build  |   n | am start -W med / p90 | first frame med / p90 | first frame JS med / p90 | content med / p90 | round spread | vs 0.93.0                 | vs main                   |
| ------ | --: | --------------------: | --------------------: | -----------------------: | ----------------: | -----------: | ------------------------- | ------------------------- |
| v0930  |   3 |       5.01 s / 5.64 s |             143 / 231 |                143 / 231 |   2.90 s / 3.50 s |          162 |                           |                           |
| main   |   3 |       5.04 s / 5.52 s |             182 / 195 |                182 / 195 |   1.90 s / 3.10 s |          117 | +39 (within noise, ±162)  |                           |
| nav    |   3 |       5.07 s / 6.46 s |             279 / 290 |                279 / 290 |   2.70 s / 3.90 s |           28 | +136 (within noise, ±162) | +97 (within noise, ±117)  |
| comp   |   3 |       5.08 s / 5.10 s |             171 / 215 |                171 / 215 |   2.50 s / 2.90 s |          104 | +28 (within noise, ±162)  | -11 (within noise, ±117)  |
| all    |   3 |       5.29 s / 5.73 s |             297 / 789 |                297 / 789 |   3.00 s / 3.50 s |          573 | +154 (within noise, ±573) | +115 (within noise, ±573) |
| nav-ui |   1 |       4.63 s / 4.63 s |             207 / 207 |                207 / 207 |   3.00 s / 3.00 s |            – | +64 (within noise, ±162)  | +25 (within noise, ±117)  |
| all-ui |   1 |       4.15 s / 4.15 s |             868 / 868 |                868 / 868 |   2.50 s / 2.50 s |            – | +725 (slower, ±573)       | +686 (slower, ±573)       |

### Now Playing open / → Now Playing

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0         | vs main            |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------- | ------------------ |
| v0930 |   1 |                               – |                  74 / 74 |            25 / 25 |   1.30 s / 1.30 s |                   – |                  – |            – |                   |                    |
| main  |   1 |                       225 / 225 |                  93 / 93 |            23 / 23 |   1.10 s / 1.10 s |                   – |                  – |            – | +19 (slower, ±16) |                    |
| comp  |   1 |                         89 / 89 |                  46 / 46 |              9 / 9 |   1.30 s / 1.30 s |                   – |                  – |            – | -28 (faster, ±16) | -136 (faster, ±16) |
| all   |   1 |                       132 / 132 |                  45 / 45 |            21 / 21 |   1.60 s / 1.60 s |             21 / 21 |            21 / 21 |            – | -29 (faster, ±16) | -93 (faster, ±16)  |

### Now Playing open / → Now Playing (playing)

| build  |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0         | vs main                 |
| ------ | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------- | ----------------------- |
| v0930  |   3 |                               – |                 65 / 104 |            17 / 21 |   1.50 s / 1.50 s |                   – |                  – |            – |                   |                         |
| main   |   1 |                       145 / 145 |                  44 / 44 |            21 / 21 |   1.10 s / 1.10 s |                   – |                  – |            – | -21 (faster, ±16) |                         |
| all    |   6 |                       118 / 178 |                  36 / 60 |             1 / 19 |   1.20 s / 1.50 s |             13 / 19 |             0 / 19 |           64 | -29 (faster, ±26) | -26 (within noise, ±64) |
| nav-ui |   3 |                       103 / 185 |                  22 / 51 |             6 / 21 |      916 / 1.10 s |             14 / 21 |             6 / 21 |            – | -43 (faster, ±16) | -42 (faster, ±16)       |
| all-ui |   3 |                        65 / 186 |                  11 / 56 |             0 / 19 |   1.10 s / 1.70 s |             18 / 18 |             0 / 19 |            – | -54 (faster, ±26) | -80 (faster, ±64)       |

### Now Playing open / → Now Playing (tap / Back)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0         | vs main                |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------- | ---------------------- |
| v0930 |   2 |                               – |                  58 / 66 |            26 / 35 |      988 / 1.00 s |                   – |                  – |            – |                   |                        |
| main  |   6 |                         82 / 98 |                  30 / 41 |            14 / 19 |   1.04 s / 1.30 s |                   – |                  – |            2 | -28 (faster, ±16) |                        |
| comp  |   3 |                         80 / 92 |                  27 / 31 |            12 / 15 |   1.00 s / 1.10 s |                   – |                  – |            – | -32 (faster, ±16) | -2 (within noise, ±16) |
| all   |   3 |                         79 / 97 |                  21 / 29 |              0 / 9 |   1.10 s / 1.10 s |               9 / 9 |              0 / 9 |            – | -38 (faster, ±16) | -3 (within noise, ±16) |

### Now Playing open / → Now Playing (tap / Close button)

| build  |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0               | vs main                 |
| ------ | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------------- | ----------------------- |
| v0930  |   1 |                               – |                  55 / 55 |            24 / 24 |   1.10 s / 1.10 s |                   – |                  – |            – |                         |                         |
| main   |   2 |                        92 / 118 |                  30 / 31 |            14 / 15 |   1.04 s / 1.10 s |                   – |                  – |           53 | -24 (faster, ±16)       |                         |
| comp   |   1 |                         82 / 82 |                  33 / 33 |            18 / 18 |         953 / 953 |                   – |                  – |            – | -22 (faster, ±16)       | -10 (within noise, ±53) |
| all    |   4 |                        66 / 132 |                  26 / 41 |              0 / 2 |   1.15 s / 1.20 s |                   – |              0 / 2 |           28 | -29 (within noise, ±30) | -25 (within noise, ±53) |
| nav-ui |   2 |                         60 / 62 |                  26 / 44 |              0 / 0 |   1.15 s / 1.30 s |                   – |              0 / 0 |            – | -29 (faster, ±16)       | -32 (within noise, ±53) |
| all-ui |   2 |                         61 / 70 |                  21 / 25 |              0 / 0 |   1.20 s / 1.40 s |                   – |              0 / 0 |            – | -34 (faster, ±30)       | -30 (within noise, ±53) |

### pop /library/album/<id> → / (held 120 ms)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0              | vs main                 |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ---------------------- | ----------------------- |
| v0930 |   1 |                               – |                    0 / 0 |              0 / 0 |         695 / 695 |                   – |                  – |            – |                        |                         |
| main  |   8 |                        64 / 104 |                    0 / 0 |              0 / 0 |         550 / 709 |                   – |                  – |           25 | +0 (within noise, ±16) |                         |
| nav   |   9 |                         85 / 95 |                    0 / 0 |              0 / 0 |         151 / 290 |                   – |                  – |           20 | +0 (within noise, ±16) | +20 (within noise, ±25) |
| comp  |   8 |                         70 / 85 |                    0 / 0 |              0 / 0 |         558 / 776 |                   – |                  – |           16 | +0 (within noise, ±16) | +5 (within noise, ±25)  |
| all   |   9 |                        73 / 208 |                   0 / 62 |             0 / 46 |          87 / 196 |                   – |                  – |           43 | +0 (within noise, ±16) | +8 (within noise, ±43)  |

### pop /library/album/<id> → / (quick tap)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0               | vs main                 |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------------- | ----------------------- |
| v0930 |   1 |                               – |                  51 / 51 |            25 / 25 |         860 / 860 |                   – |                  – |            – |                         |                         |
| main  |   6 |                         70 / 91 |                  28 / 31 |            16 / 21 |         654 / 708 |                   – |                  – |           17 | -22 (faster, ±16)       |                         |
| nav   |   6 |                        80 / 118 |                  38 / 44 |            22 / 28 |         254 / 344 |                   – |                  – |           15 | -14 (within noise, ±16) | +10 (within noise, ±17) |
| comp  |   6 |                         66 / 83 |                  28 / 44 |            15 / 17 |         690 / 767 |                   – |                  – |           19 | -24 (faster, ±16)       | -4 (within noise, ±19)  |
| all   |   6 |                        78 / 208 |                 35 / 166 |            22 / 40 |         198 / 314 |                   – |                  – |           78 | -16 (within noise, ±73) | +8 (within noise, ±78)  |

### pop /library/albums → /library

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0         | vs main                |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------- | ---------------------- |
| v0930 |   1 |                               – |                  61 / 61 |            16 / 16 |         616 / 616 |                   – |                  – |            – |                   |                        |
| main  |   8 |                         65 / 74 |                  28 / 34 |            15 / 21 |         645 / 701 |                   – |                  – |            4 | -33 (faster, ±16) |                        |
| nav   |   9 |                         67 / 83 |                  30 / 47 |            19 / 38 |         161 / 263 |                   – |                  – |            9 | -31 (faster, ±16) | +2 (within noise, ±16) |
| comp  |   7 |                         62 / 69 |                  27 / 34 |            14 / 17 |         604 / 774 |                   – |                  – |            9 | -34 (faster, ±16) | -3 (within noise, ±16) |
| all   |   9 |                         61 / 91 |                 29 / 104 |            18 / 23 |         169 / 207 |                   – |                  – |            7 | -32 (faster, ±16) | -4 (within noise, ±16) |

### pop /library/albums → /library (playing)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0 | vs main                |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | --------- | ---------------------- |
| main  |   3 |                         63 / 70 |                  33 / 33 |            15 / 16 |         747 / 831 |                   – |                  – |           19 | –         |                        |
| nav   |   3 |                         60 / 66 |                  32 / 37 |            19 / 19 |         176 / 200 |                   – |                  – |           15 | –         | -3 (within noise, ±19) |
| comp  |   3 |                         71 / 79 |                  28 / 32 |            15 / 24 |         602 / 647 |                   – |                  – |           14 | –         | +8 (within noise, ±19) |
| all   |   3 |                         66 / 72 |                  34 / 35 |            18 / 25 |         164 / 180 |                   – |                  – |           21 | –         | +3 (within noise, ±21) |

### pop /library/songs → /library

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0 | vs main                 |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | --------- | ----------------------- |
| main  |   1 |                         66 / 66 |                  36 / 36 |            21 / 21 |         649 / 649 |                   – |                  – |            – | –         |                         |
| nav   |   1 |                         79 / 79 |                  37 / 37 |            26 / 26 |         141 / 141 |                   – |                  – |            – | –         | +13 (within noise, ±16) |
| comp  |   2 |                         80 / 90 |                  32 / 35 |            22 / 25 |         588 / 595 |                   – |                  – |           21 | –         | +14 (within noise, ±21) |
| all   |   2 |                         81 / 87 |                  38 / 41 |            23 / 24 |         206 / 267 |                   – |                  – |           12 | –         | +15 (within noise, ±16) |

### pop /library/songs → /library (slide to choose)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0 | vs main                |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | --------- | ---------------------- |
| main  |   2 |                        96 / 102 |                  37 / 39 |            21 / 22 |         606 / 606 |                   – |                  – |           12 | –         |                        |
| nav   |   2 |                        92 / 101 |                  42 / 48 |            26 / 28 |         288 / 343 |                   – |                  – |           17 | –         | -4 (within noise, ±17) |
| comp  |   1 |                         91 / 91 |                  52 / 52 |            35 / 35 |         667 / 667 |                   – |                  – |            – | –         | -5 (within noise, ±16) |
| all   |   1 |                         95 / 95 |                  46 / 46 |            26 / 26 |         213 / 213 |                   – |                  – |            – | –         | -1 (within noise, ±16) |

### pop /library/yt-album/<id> → / (playing)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0 | vs main |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | --------- | ------- |
| all   |   2 |                         62 / 66 |                  31 / 35 |            22 / 25 |         319 / 398 |                   – |                  – |            – | –         | –       |

### pop /settings → /

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0         | vs main                 |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------- | ----------------------- |
| v0930 |   3 |                               – |                  64 / 75 |            19 / 38 |         754 / 759 |                   – |                  – |            – |                   |                         |
| main  |   5 |                         81 / 99 |                  33 / 35 |            18 / 22 |         685 / 790 |                   – |                  – |           34 | -31 (faster, ±16) |                         |
| nav   |   8 |                         64 / 93 |                  45 / 56 |            24 / 33 |         252 / 356 |                   – |                  – |            8 | -19 (faster, ±16) | -17 (within noise, ±34) |
| comp  |   7 |                         68 / 94 |                  26 / 61 |            17 / 22 |         669 / 877 |                   – |                  – |           13 | -38 (faster, ±16) | -13 (within noise, ±34) |
| all   |   9 |                         58 / 88 |                  32 / 36 |            18 / 21 |         189 / 211 |                   – |                  – |           14 | -32 (faster, ±16) | -23 (within noise, ±34) |

### pop /settings → / (playing)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0               | vs main                 |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------------- | ----------------------- |
| v0930 |   2 |                               – |                 79 / 100 |            15 / 16 |         840 / 861 |                   – |                  – |            – |                         |                         |
| main  |   3 |                         53 / 54 |                  29 / 49 |            15 / 16 |         666 / 671 |                   – |                  – |            4 | -50 (faster, ±42)       |                         |
| nav   |   4 |                         64 / 80 |                  45 / 50 |            20 / 22 |         226 / 316 |                   – |                  – |           25 | -34 (within noise, ±42) | +11 (within noise, ±25) |
| comp  |   1 |                         71 / 71 |                  22 / 22 |            15 / 15 |         804 / 804 |                   – |                  – |            – | -57 (faster, ±42)       | +18 (slower, ±16)       |
| all   |   4 |                         60 / 71 |                  32 / 48 |            20 / 24 |         200 / 369 |                   – |                  – |           12 | -48 (faster, ±42)       | +7 (within noise, ±16)  |

### push / → /library/album/<id>

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0         | vs main            |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------- | ------------------ |
| v0930 |   1 |                               – |                539 / 539 |          422 / 422 |   1.60 s / 1.60 s |                   – |                  – |            – |                   |                    |
| main  |   1 |                       530 / 530 |                569 / 569 |          384 / 384 |   1.30 s / 1.30 s |                   – |                  – |            – | +30 (slower, ±16) |                    |
| nav   |   1 |                       489 / 489 |                486 / 486 |          391 / 391 |         556 / 556 |             35 / 35 |          315 / 315 |            – | -53 (faster, ±16) | -41 (faster, ±16)  |
| comp  |   1 |                       711 / 711 |                630 / 630 |          533 / 533 |   1.40 s / 1.40 s |                   – |                  – |            – | +91 (slower, ±16) | +181 (slower, ±16) |

### push / → /library/album/<id> (held 120 ms)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0                | vs main                  |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ------------------------ | ------------------------ |
| v0930 |   9 |                               – |                351 / 431 |          258 / 313 |   1.28 s / 1.48 s |                   – |                  – |            – |                          |                          |
| main  |  10 |                       506 / 567 |                300 / 443 |          228 / 293 |   1.13 s / 1.38 s |                   – |                  – |           39 | -50 (within noise, ±123) |                          |
| nav   |   9 |                       460 / 989 |                368 / 748 |          282 / 675 |         578 / 998 |            80 / 142 |          217 / 637 |          152 | +17 (within noise, ±234) | -46 (within noise, ±152) |
| comp  |   9 |                       576 / 950 |                380 / 690 |          224 / 499 |   1.08 s / 1.58 s |                   – |                  – |          160 | +29 (within noise, ±247) | +70 (within noise, ±160) |
| all   |  10 |                       408 / 442 |                340 / 474 |          238 / 324 |         478 / 642 |            72 / 142 |          142 / 272 |          150 | -10 (within noise, ±93)  | -98 (within noise, ±150) |

### push / → /library/album/<id> (quick tap)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0                | vs main                  |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ------------------------ | ------------------------ |
| v0930 |   5 |                               – |                175 / 324 |           89 / 143 |      926 / 1.00 s |                   – |                  – |            – |                          |                          |
| main  |   4 |                       223 / 354 |                170 / 274 |           86 / 106 |      979 / 1.20 s |                   – |                  – |          183 | -4 (within noise, ±138)  |                          |
| nav   |   5 |                    229 / 1.20 s |             163 / 1.10 s |        62 / 1.10 s |      256 / 1.30 s |             15 / 21 |        24 / 1.10 s |          486 | -12 (within noise, ±430) | +6 (within noise, ±486)  |
| comp  |   5 |                       205 / 271 |                154 / 268 |            69 / 94 |      994 / 1.20 s |                   – |                  – |           76 | -21 (within noise, ±126) | -18 (within noise, ±183) |
| all   |   5 |                       244 / 665 |                208 / 568 |           84 / 303 |         313 / 977 |             19 / 21 |            27 / 63 |          280 | +33 (within noise, ±268) | +21 (within noise, ±280) |

### push / → /library/yt-album/<id>

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0 | vs main |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | --------- | ------- |
| all   |   2 |                       227 / 277 |                205 / 324 |          104 / 149 |         396 / 486 |             22 / 26 |            30 / 33 |            – | –         | –       |

### push / → /library/yt-album/<id> (playing)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0 | vs main |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | --------- | ------- |
| all   |   1 |                       175 / 175 |                  65 / 65 |            53 / 53 |         180 / 180 |             18 / 18 |            24 / 24 |            – | –         | –       |

### push / → /settings

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0               | vs main                  |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------------- | ------------------------ |
| v0930 |  11 |                               – |                165 / 287 |          130 / 151 |      917 / 1.00 s |                   – |                  – |            – |                         |                          |
| main  |  13 |                       220 / 403 |                161 / 265 |           97 / 169 |   1.00 s / 1.10 s |                   – |                  – |          127 | -4 (within noise, ±105) |                          |
| nav   |  13 |                       130 / 272 |                 74 / 197 |           52 / 125 |         274 / 321 |             15 / 20 |            27 / 35 |          100 | -91 (faster, ±78)       | -90 (within noise, ±127) |
| comp  |  11 |                       205 / 319 |                136 / 257 |          120 / 185 |      890 / 1.10 s |                   – |                  – |           41 | -29 (within noise, ±30) | -15 (within noise, ±127) |
| all   |   9 |                       127 / 370 |                 51 / 227 |           43 / 183 |         233 / 391 |             14 / 21 |            23 / 36 |          117 | -114 (faster, ±90)      | -93 (within noise, ±127) |

### push / → /settings (playing)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0               | vs main                 |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------------- | ----------------------- |
| v0930 |   5 |                               – |                100 / 193 |            66 / 85 |      873 / 1.10 s |                   – |                  – |            – |                         |                         |
| main  |   4 |                       216 / 281 |                104 / 269 |            74 / 91 |      826 / 1.10 s |                   – |                  – |           91 | +4 (within noise, ±168) |                         |
| nav   |   4 |                       140 / 305 |                 96 / 307 |           56 / 151 |         244 / 386 |             20 / 21 |            30 / 35 |           94 | -4 (within noise, ±123) | -76 (within noise, ±94) |
| comp  |   3 |                       185 / 356 |                 90 / 297 |           54 / 159 |      859 / 1.10 s |                   – |                  – |           82 | -10 (within noise, ±93) | -30 (within noise, ±91) |
| all   |   4 |                       123 / 167 |                 72 / 107 |            52 / 70 |         205 / 231 |             19 / 24 |            26 / 34 |            3 | -28 (within noise, ±37) | -92 (faster, ±91)       |

### push /library → /library/albums

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0                 | vs main                  |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ------------------------- | ------------------------ |
| v0930 |  10 |                               – |                269 / 344 |          148 / 256 |      986 / 1.10 s |                   – |                  – |            – |                           |                          |
| main  |  11 |                       239 / 480 |                159 / 362 |           91 / 262 |   1.10 s / 1.10 s |                   – |                  – |          123 | -110 (faster, ±83)        |                          |
| nav   |  11 |                       248 / 335 |                168 / 307 |          115 / 176 |         356 / 442 |             15 / 21 |            24 / 44 |           52 | -101 (faster, ±74)        | +9 (within noise, ±123)  |
| comp  |  10 |                       238 / 333 |                178 / 409 |          121 / 182 |      918 / 1.10 s |                   – |                  – |           30 | -90 (within noise, ±112)  | -1 (within noise, ±123)  |
| all   |  10 |                       214 / 345 |                144 / 292 |          110 / 189 |         310 / 438 |             10 / 20 |            24 / 36 |          110 | -124 (within noise, ±130) | -26 (within noise, ±123) |

### push /library → /library/albums (playing)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0                 | vs main            |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ------------------------- | ------------------ |
| v0930 |   2 |                               – |                242 / 349 |          158 / 238 |      886 / 1.00 s |                   – |                  – |            – |                           |                    |
| main  |   1 |                       163 / 163 |                133 / 133 |          107 / 107 |         840 / 840 |                   – |                  – |            – | -108 (within noise, ±215) |                    |
| nav   |   1 |                       450 / 450 |                371 / 371 |          218 / 218 |         450 / 450 |             11 / 11 |            17 / 17 |            – | +130 (within noise, ±215) | +287 (slower, ±16) |
| comp  |   2 |                       268 / 296 |                184 / 245 |          110 / 156 |         906 / 969 |                   – |                  – |           55 | -58 (within noise, ±215)  | +106 (slower, ±55) |
| all   |   2 |                       274 / 293 |                265 / 368 |          138 / 169 |         360 / 403 |             14 / 16 |            18 / 20 |           39 | +24 (within noise, ±215)  | +110 (slower, ±39) |

### push /library/songs → /library/album/<id>

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0                 | vs main             |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ------------------------- | ------------------- |
| v0930 |   1 |                               – |          6.30 s / 6.30 s |    6.00 s / 6.00 s |   7.00 s / 7.00 s |                   – |                  – |            – |                           |                     |
| main  |   2 |                 6.75 s / 6.90 s |          6.55 s / 6.70 s |    6.50 s / 6.60 s |   7.55 s / 7.70 s |                   – |                  – |          300 | +250 (within noise, ±300) |                     |
| comp  |   1 |                 6.30 s / 6.30 s |          6.20 s / 6.20 s |    6.10 s / 6.10 s |   7.10 s / 7.10 s |                   – |                  – |            – | -100 (faster, ±16)        | -450 (faster, ±300) |

### push /library/songs → /library/album/<id> (slide to choose)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0                  | vs main                    |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | -------------------------- | -------------------------- |
| v0930 |   5 |                               – |          5.80 s / 6.50 s |    5.60 s / 6.40 s |   6.60 s / 7.30 s |                   – |                  – |            – |                            |                            |
| main  |   4 |                 6.15 s / 7.10 s |          6.00 s / 7.00 s |    5.90 s / 6.90 s |   6.90 s / 8.10 s |                   – |                  – |       1.15 s | +200 (within noise, ±1050) |                            |
| nav   |   6 |                       564 / 694 |                411 / 630 |          298 / 591 |         724 / 835 |            86 / 198 |           94 / 280 |           16 | -5389 (faster, ±850)       | -5586 (faster, ±1150)      |
| comp  |   5 |                 6.70 s / 7.10 s |          6.60 s / 7.00 s |    6.50 s / 6.80 s |   7.60 s / 8.10 s |                   – |                  – |          500 | +800 (within noise, ±850)  | +550 (within noise, ±1150) |
| all   |   6 |                       481 / 698 |                402 / 547 |          262 / 437 |         657 / 907 |           122 / 189 |          148 / 196 |          138 | -5398 (faster, ±850)       | -5669 (faster, ±1150)      |

### tab / → /library

| build  |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0               | vs main                 |
| ------ | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------------- | ----------------------- |
| v0930  |  12 |                               – |                 70 / 138 |           46 / 117 |         396 / 556 |                   – |                  – |            – |                         |                         |
| main   |  10 |                       154 / 345 |                110 / 163 |            60 / 74 |         202 / 345 |                   – |                  – |           43 | +40 (within noise, ±64) |                         |
| nav    |  10 |                       129 / 343 |                 83 / 219 |           55 / 136 |         158 / 343 |             16 / 20 |            26 / 27 |           14 | +14 (within noise, ±32) | -26 (within noise, ±43) |
| comp   |  12 |                       146 / 236 |                 91 / 134 |            47 / 87 |         176 / 239 |                   – |                  – |           28 | +22 (within noise, ±36) | -8 (within noise, ±43)  |
| all    |  11 |                       132 / 210 |                 82 / 186 |            48 / 73 |         138 / 324 |             12 / 21 |            19 / 35 |           48 | +12 (within noise, ±49) | -22 (within noise, ±48) |
| nav-ui |   5 |                       142 / 205 |                 54 / 303 |           39 / 209 |         153 / 360 |               8 / 8 |            9 / 125 |            – | -16 (within noise, ±32) | -12 (within noise, ±43) |
| all-ui |   5 |                       167 / 269 |                113 / 173 |           91 / 110 |         167 / 269 |               8 / 8 |             9 / 34 |            – | +44 (within noise, ±49) | +12 (within noise, ±48) |

### tab / → /library (playing)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0               | vs main                  |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------------- | ------------------------ |
| v0930 |   1 |                               – |                  76 / 76 |            57 / 57 |         366 / 366 |                   – |                  – |            – |                         |                          |
| main  |   2 |                       119 / 151 |                  75 / 96 |            48 / 59 |         134 / 182 |                   – |                  – |           64 | -1 (within noise, ±42)  |                          |
| nav   |   2 |                       169 / 219 |                 94 / 123 |            72 / 99 |         215 / 311 |             16 / 21 |            22 / 26 |          100 | +18 (within noise, ±59) | +50 (within noise, ±100) |
| comp  |   1 |                       126 / 126 |                  72 / 72 |            48 / 48 |         126 / 126 |                   – |                  – |            – | -4 (within noise, ±16)  | +7 (within noise, ±64)   |
| all   |   1 |                         79 / 79 |                  50 / 50 |            39 / 39 |           79 / 79 |             13 / 13 |            20 / 20 |            – | -26 (faster, ±16)       | -40 (within noise, ±64)  |

### tab / → /playlists

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0 | vs main                   |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | --------- | ------------------------- |
| main  |   2 |                       224 / 245 |                  92 / 97 |            43 / 45 |         224 / 245 |                   – |                  – |           41 | –         |                           |
| nav   |   3 |                       445 / 839 |                 76 / 121 |            57 / 79 |         445 / 839 |             15 / 15 |            27 / 36 |          445 | –         | +220 (within noise, ±445) |
| all   |   3 |                       564 / 774 |                 69 / 108 |            58 / 68 |         564 / 774 |             14 / 19 |            26 / 30 |          358 | –         | +340 (within noise, ±358) |

### tab /library → /

| build  |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0                | vs main                  |
| ------ | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ------------------------ | ------------------------ |
| v0930  |   7 |                               – |                 86 / 132 |            44 / 82 |         490 / 695 |                   – |                  – |            – |                          |                          |
| main   |   5 |                       148 / 252 |                 79 / 249 |           36 / 163 |         182 / 437 |                   – |                  – |          106 | -7 (within noise, ±170)  |                          |
| nav    |   4 |                       232 / 359 |                129 / 284 |           72 / 142 |         274 / 557 |             19 / 23 |            24 / 26 |          209 | +43 (within noise, ±220) | +84 (within noise, ±209) |
| comp   |   6 |                       142 / 223 |                  76 / 81 |            38 / 41 |         184 / 271 |                   – |                  – |           52 | -10 (within noise, ±41)  | -6 (within noise, ±106)  |
| all    |   5 |                       140 / 213 |                 78 / 130 |            44 / 52 |         219 / 272 |             12 / 16 |            18 / 21 |           40 | -8 (within noise, ±41)   | -8 (within noise, ±106)  |
| nav-ui |   1 |                       114 / 114 |                  89 / 89 |            30 / 30 |         114 / 114 |                   – |              4 / 4 |            – | +3 (within noise, ±220)  | -34 (within noise, ±209) |
| all-ui |   2 |                       132 / 142 |                  70 / 82 |            39 / 51 |         132 / 142 |                   – |              4 / 5 |            – | -16 (within noise, ±41)  | -16 (within noise, ±106) |

### tab /library → / (playing)

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0         | vs main                 |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ----------------- | ----------------------- |
| v0930 |   1 |                               – |                163 / 163 |            49 / 49 |         633 / 633 |                   – |                  – |            – |                   |                         |
| main  |   1 |                       122 / 122 |                123 / 123 |            34 / 34 |         170 / 170 |                   – |                  – |            – | -40 (faster, ±16) |                         |
| nav   |   2 |                       160 / 164 |                 98 / 113 |            39 / 43 |         278 / 383 |             10 / 12 |            15 / 19 |            8 | -64 (faster, ±29) | +38 (slower, ±16)       |
| comp  |   1 |                       173 / 173 |                  94 / 94 |            31 / 31 |         230 / 230 |                   – |                  – |            – | -69 (faster, ±16) | +51 (slower, ±16)       |
| all   |   1 |                       137 / 137 |                  71 / 71 |            30 / 30 |         200 / 200 |               5 / 5 |            11 / 11 |            – | -92 (faster, ±16) | +15 (within noise, ±16) |

### tab /library → /playlists

| build  |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0                | vs main                   |
| ------ | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ------------------------ | ------------------------- |
| v0930  |   2 |                               – |                124 / 171 |           97 / 149 |         438 / 476 |                   – |                  – |            – |                          |                           |
| main   |   4 |                       250 / 368 |                109 / 276 |           88 / 109 |         250 / 368 |                   – |                  – |           96 | -15 (within noise, ±100) |                           |
| nav    |   6 |                       240 / 327 |                 85 / 207 |            56 / 84 |         290 / 435 |             12 / 22 |            19 / 26 |           21 | -39 (within noise, ±83)  | -9 (within noise, ±96)    |
| comp   |   8 |                       180 / 252 |                 86 / 223 |           60 / 112 |         204 / 284 |                   – |                  – |           51 | -38 (within noise, ±84)  | -70 (within noise, ±96)   |
| all    |   6 |                       250 / 586 |                 90 / 300 |           59 / 139 |         325 / 586 |              8 / 31 |            16 / 34 |          285 | -34 (within noise, ±146) | +0 (within noise, ±285)   |
| nav-ui |   2 |                       348 / 398 |                131 / 151 |           80 / 133 |         348 / 398 |             12 / 12 |            15 / 25 |            – | +7 (within noise, ±83)   | +98 (slower, ±96)         |
| all-ui |   3 |                       107 / 998 |                 90 / 118 |            54 / 90 |         109 / 998 |                   – |            11 / 12 |            – | -34 (within noise, ±146) | -142 (within noise, ±285) |

### tab /playlists → /

| build  |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0                | vs main                   |
| ------ | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | ------------------------ | ------------------------- |
| v0930  |   7 |                               – |                129 / 339 |           51 / 248 |         598 / 853 |                   – |                  – |            – |                          |                           |
| main   |   9 |                       313 / 791 |                196 / 245 |           54 / 101 |      350 / 1.00 s |                   – |                  – |          466 | +67 (within noise, ±118) |                           |
| nav    |   9 |                       382 / 720 |                133 / 246 |           53 / 136 |         391 / 834 |             16 / 30 |            22 / 36 |          111 | +4 (within noise, ±118)  | +69 (within noise, ±466)  |
| comp   |   6 |                       288 / 373 |                129 / 179 |            50 / 79 |         322 / 484 |                   – |                  – |           94 | +0 (within noise, ±118)  | -26 (within noise, ±466)  |
| all    |   9 |                       395 / 488 |                145 / 312 |           54 / 121 |         497 / 591 |             11 / 17 |            19 / 27 |          106 | +16 (within noise, ±118) | +82 (within noise, ±466)  |
| nav-ui |   3 |                       151 / 193 |                  69 / 90 |            46 / 50 |         151 / 193 |             12 / 18 |            15 / 23 |            – | -60 (within noise, ±118) | -162 (within noise, ±466) |
| all-ui |   3 |                       110 / 132 |                 96 / 110 |            75 / 78 |         121 / 166 |                   – |            20 / 20 |            – | -33 (within noise, ±118) | -203 (within noise, ±466) |

### tab /playlists → /library

| build |   n | first frame on screen med / p90 | first frame JS med / p90 | response med / p90 | settled med / p90 | JS waited med / p90 | dispatch med / p90 | round spread | vs 0.93.0 | vs main |
| ----- | --: | ------------------------------: | -----------------------: | -----------------: | ----------------: | ------------------: | -----------------: | -----------: | --------- | ------- |
| comp  |   2 |                       167 / 200 |                  90 / 93 |            60 / 64 |         181 / 200 |                   – |                  – |           66 | –         | –       |

## Cold start, 6 rounds, order rotated (#1618 trace builds)

Each build is its #1618 trace build (trace.js pasted into the same bundle; 0.93.0 is #1618's own trace build on its b66 base). "first frame (log)" is the `Slow screen /: first frame` line: Home's first commit to the next frame, on screen where the build has #1600's native stamp, else JS's frame; 0.93.0 has only JS's, so "vs 0.93.0" uses the JS frame. "process start to Home's frame" is analyze.mjs's proc->frame (`/proc/<pid>/stat` start to the frame callback Home's commit asked for). Noise: the larger half-IQR of the two builds (at least 16 ms).

| build |   n | first frame (log) med / p90 | first frame JS (log) med / p90 | content (log) med / p90 | process start to Home's frame med / p90 | process start to bundle med / p90 | bundle to Home's commit med / p90 | am start -W med / p90 | first frame JS vs 0.93.0  | first frame vs main      | process start to frame vs 0.93.0 | vs main                   |
| ----- | --: | --------------------------: | -----------------------------: | ----------------------: | --------------------------------------: | --------------------------------: | --------------------------------: | --------------------: | ------------------------- | ------------------------ | -------------------------------- | ------------------------- |
| v0930 |   6 |                   288 / 911 |                      288 / 911 |         2.55 s / 4.80 s |                         4.31 s / 5.36 s |                   1.92 s / 2.71 s |                   2.02 s / 2.64 s |       4.55 s / 6.39 s |                           |                          |                                  |                           |
| main  |   6 |                   248 / 421 |                      248 / 421 |         2.30 s / 3.80 s |                         4.09 s / 5.44 s |                   1.79 s / 2.64 s |                   1.88 s / 3.48 s |       4.66 s / 6.27 s | -41 (within noise, ±88)   |                          | -222 (within noise, ±898)        |                           |
| nav   |   6 |                   318 / 572 |                      318 / 572 |         2.20 s / 2.80 s |                         3.67 s / 5.33 s |                   1.68 s / 2.21 s |                   1.64 s / 3.33 s |       4.76 s / 6.31 s | +30 (within noise, ±68)   | +71 (within noise, ±88)  | -636 (within noise, ±898)        | -414 (within noise, ±848) |
| comp  |   6 |                   432 / 999 |                      432 / 999 |         2.70 s / 3.70 s |                        4.55 s / 10.12 s |                   1.80 s / 2.05 s |                   2.33 s / 7.42 s |       4.37 s / 4.82 s | +144 (within noise, ±178) | +185 (slower, ±178)      | +238 (within noise, ±955)        | +460 (within noise, ±955) |
| all   |   6 |                   346 / 698 |                      346 / 698 |         2.20 s / 4.50 s |                         3.55 s / 5.24 s |                   1.59 s / 2.20 s |                   1.59 s / 3.12 s |       4.31 s / 5.47 s | +57 (within noise, ±152)  | +98 (within noise, ±152) | -757 (within noise, ±898)        | -536 (within noise, ±792) |

Per run (round: first frame from the log / process start to the frame):

- v0930: r1: 259 / 3.38 s, r2: 53 / 4.05 s, r3: 318 / 4.57 s, r4: 218 / 3.16 s, r5: 354 / 5.18 s, r6: 911 / 5.36 s
- main: r1: 421 / 5.44 s, r2: 281 / 5.15 s, r3: 201 / 4.38 s, r4: 214 / 3.41 s, r5: 188 / 3.56 s, r6: 377 / 3.80 s
- nav: r1: 256 / 3.30 s, r2: 348 / 5.33 s, r3: 372 / 5.00 s, r4: 245 / 3.27 s, r5: 289 / 3.75 s, r6: 572 / 3.60 s
- comp: r1: 284 / 3.66 s, r2: 581 / 5.55 s, r3: 254 / 3.44 s, r4: 611 / 5.44 s, r5: 999 / 10.12 s, r6: 170 / 3.64 s
- all: r1: 247 / 2.75 s, r2: 444 / 3.33 s, r3: 452 / 4.87 s, r4: 698 / 3.52 s, r5: 138 / 3.59 s, r6: 147 / 5.24 s

## JS blocks over 50 ms (per run: count× total; median / max of one block)

| blocked by                                       | v0930                  | main                    | nav                       | comp                      | all                     | nav-ui                 | all-ui                       |
| ------------------------------------------------ | ---------------------- | ----------------------- | ------------------------- | ------------------------- | ----------------------- | ---------------------- | ---------------------------- |
| Home mix inputs                                  | 26.0× 2.13 s; 72 / 219 | 8.0× 594; 76 / 116      | 3.3× 331; 100 / 123       | 2.0× 280; 109 / 292       | 2.7× 158; 56 / 81       | 2.0× 124; 62 / 71      | 0                            |
| rendering HomeSections                           | 0                      | 5.3× 728; 102 / 493     | 5.0× 471; 86 / 188        | 6.0× 516; 68 / 164        | 6.7× 734; 102 / 215     | 3.0× 192; 63 / 67      | 4.0× 331; 71 / 137           |
| rendering HomeSection(discover)                  | 0.3× 71; 213 / 213     | 0.3× 136; 407 / 407     | 0                         | 1.0× 476; 423 / 638       | 0.3× 40; 121 / 121      | 2.0× 575; 288 / 477    | 1.0× 1.20 s; 1.20 s / 1.20 s |
| rendering HomeScreen                             | 0.7× 566; 850 / 884    | 0.3× 151; 453 / 453     | 0.3× 125; 374 / 374       | 0                         | 0.7× 338; 508 / 909     | 0                      | 0                            |
| rendering HomeSection(new-releases)              | 0.3× 267; 801 / 801    | 0                       | 0                         | 0.3× 500; 1.50 s / 1.50 s | 0                       | 0                      | 0                            |
| Artist graph                                     | 1.0× 76; 58 / 120      | 1.7× 152; 74 / 133      | 1.7× 137; 66 / 139        | 0.3× 32; 95 / 95          | 0                       | 1.0× 108; 108 / 108    | 1.0× 53; 53 / 53             |
| rendering HomeSection(most-played)               | 0.3× 24; 72 / 72       | 0.3× 30; 91 / 91        | 0.7× 61; 91 / 98          | 1.3× 107; 79 / 104        | 1.3× 127; 77 / 162      | 1.0× 55; 55 / 55       | 1.0× 67; 67 / 67             |
| rendering HomeSection(recently-added)            | 0                      | 0.7× 63; 94 / 96        | 0                         | 0.7× 47; 71 / 78          | 0.3× 50; 149 / 149      | 0                      | 1.0× 338; 338 / 338          |
| rendering HomeSection(favorites)                 | 0.7× 80; 120 / 161     | 0.7× 47; 70 / 80        | 0                         | 0.3× 47; 142 / 142        | 0                       | 1.0× 105; 105 / 105    | 1.0× 121; 121 / 121          |
| Artist mixes build                               | 0.7× 37; 56 / 60       | 0                       | 0.3× 17; 52 / 52          | 0.7× 40; 60 / 67          | 1.0× 106; 64 / 196      | 1.0× 54; 54 / 54       | 0                            |
| rendering HomeSection(in-your-orbit)             | 0                      | 0                       | 0.3× 205; 616 / 616       | 0                         | 0                       | 0                      | 0                            |
| Library write: record the play                   | 0                      | 0.7× 36; 54 / 57        | 1.3× 102; 78 / 97         | 0.3× 43; 129 / 129        | 0.3× 18; 55 / 55        | 0                      | 0                            |
| Home artist graph                                | 0.3× 24; 71 / 71       | 1.7× 151; 84 / 132      | 0                         | 0.3× 21; 63 / 63          | 0                       | 0                      | 0                            |
| rendering HomeContent                            | 1.0× 177; 130 / 278    | 0                       | 0                         | 0                         | 0                       | 0                      | 0                            |
| rendering HomeSection(from-your-library)         | 0                      | 0                       | 1.0× 176; 114 / 355       | 0                         | 0                       | 0                      | 0                            |
| rendering HomeSection(most-played-artists)       | 0.7× 44; 66 / 72       | 0.3× 44; 133 / 133      | 0                         | 0                         | 0.3× 34; 103 / 103      | 0                      | 1.0× 123; 123 / 123          |
| rendering HomeSection(recently-played)           | 0.3× 31; 93 / 93       | 0.7× 69; 104 / 105      | 0                         | 0                         | 0.3× 24; 71 / 71        | 1.0× 109; 109 / 109    | 0                            |
| Library write: save the playback position        | 0                      | 0.3× 19; 57 / 57        | 0.3× 59; 178 / 178        | 0                         | 0                       | 0                      | 0                            |
| rendering HomeSection(stats)                     | 0.3× 18; 53 / 53       | 0                       | 0                         | 0.3× 49; 148 / 148        | 0                       | 0                      | 0                            |
| Library write: update songs whose files are gone | 0                      | 0.7× 34; 52 / 52        | 0.3× 20; 60 / 60          | 0                         | 0                       | 0                      | 0                            |
| rendering HomeSection(community-playlists)       | 0.3× 17; 50 / 50       | 0                       | 0.3× 28; 85 / 85          | 0                         | 0                       | 0                      | 0                            |
| Library write: save the queue                    | 0                      | 0                       | 0.3× 34; 102 / 102        | 0                         | 0                       | 0                      | 0                            |
| rendering HomeSection(most-played-albums)        | 0                      | 0                       | 0                         | 0.3× 29; 87 / 87          | 0                       | 0                      | 0                            |
| Library read replay                              | 92.0× 8.92 s; 81 / 576 | 22.3× 2.01 s; 78 / 314  | 23.0× 2.01 s; 70 / 233    | 12.3× 1.20 s; 83 / 248    | 8.7× 755; 69 / 299      | 17.0× 1.74 s; 87 / 252 | 17.0× 1.41 s; 75 / 155       |
| rendering (tabs)                                 | 5.7× 796; 140 / 228    | 16.3× 2.69 s; 137 / 439 | 19.3× 2.83 s; 116 / 483   | 15.3× 2.76 s; 150 / 361   | 19.3× 3.52 s; 134 / 882 | 1.0× 58; 58 / 58       | 2.0× 217; 108 / 110          |
| rendering untimed components                     | 0                      | 19.3× 1.76 s; 85 / 240  | 22.7× 2.14 s; 67 / 1.00 s | 15.0× 1.22 s; 73 / 269    | 16.7× 1.54 s; 90 / 192  | 3.0× 293; 117 / 123    | 7.0× 860; 128 / 221          |
| unseen work                                      | 0                      | 7.0× 547; 70 / 194      | 6.7× 642; 74 / 184        | 7.3× 698; 86 / 174        | 7.7× 712; 80 / 207      | 2.0× 190; 95 / 127     | 3.0× 278; 76 / 141           |
| no background work                               | 22.7× 2.12 s; 74 / 443 | 0                       | 0                         | 0                         | 0                       | 0                      | 0                            |
| rendering ArrangeablePlaylists                   | 4.0× 361; 80 / 149     | 3.3× 247; 72 / 100      | 2.3× 175; 62 / 121        | 5.0× 450; 72 / 164        | 3.0× 209; 55 / 126      | 9.0× 1.00 s; 132 / 179 | 5.0× 524; 90 / 180           |
| rendering tab:library                            | 8.3× 1.38 s; 135 / 418 | 0                       | 0                         | 0.3× 35; 104 / 104        | 0                       | 0                      | 0                            |
| rendering tab:index                              | 9.0× 1.14 s; 105 / 327 | 0                       | 0                         | 0                         | 0                       | 0                      | 0                            |
| Recap availability                               | 0.3× 39; 116 / 116     | 1.0× 57; 54 / 66        | 0.3× 26; 78 / 78          | 2.3× 292; 117 / 234       | 4.0× 484; 78 / 390      | 3.0× 192; 54 / 85      | 2.0× 106; 53 / 54            |
| rendering PlayerView                             | 0.3× 22; 65 / 65       | 1.7× 148; 70 / 147      | 0                         | 2.7× 342; 102 / 284       | 1.7× 283; 171 / 305     | 1.0× 56; 56 / 56       | 1.0× 119; 119 / 119          |
| taste profile                                    | 2.7× 187; 65 / 107     | 3.3× 277; 72 / 157      | 0.3× 42; 126 / 126        | 2.0× 118; 58 / 73         | 1.3× 132; 100 / 142     | 1.0× 125; 125 / 125    | 1.0× 95; 95 / 95             |

## Reads over budget (per run: count× ; median / max)

| read                                          | v0930                | main           | nav            | comp            | all            | nav-ui         | all-ui         |
| --------------------------------------------- | -------------------- | -------------- | -------------- | --------------- | -------------- | -------------- | -------------- |
| list songs                                    | 2.0× 185 / 301       | 2.0× 176 / 206 | 2.0× 208 / 338 | 2.0× 36 / 111   | 2.0× 35 / 40   | 1.0× 191 / 191 | 1.0× 41 / 41   |
| read Home's mix songs                         | 6.0× 151 / 807       | 2.0× 344 / 604 | 2.0× 324 / 690 | 1.0× 38 / 47    | 1.0× 37 / 40   | 2.0× 386 / 599 | 1.0× 46 / 46   |
| read release listening                        | 39.3× 372 / 948      | 35.7× 65 / 470 | 31.3× 66 / 311 | 4.7× 46 / 108   | 8.3× 28 / 103  | 29.0× 51 / 329 | 3.0× 24 / 108  |
| sum up played albums and artists              | 9.0× 98 / 335        | 9.0× 101 / 303 | 9.0× 101 / 276 | 10.3× 105 / 353 | 9.0× 106 / 349 | 9.0× 101 / 140 | 9.0× 94 / 416  |
| open the playlist                             | 8.0× 34 / 72         | 7.7× 34 / 113  | 7.7× 31 / 68   | 7.7× 33 / 69    | 7.3× 32 / 59   | 9.0× 33 / 197  | 8.0× 40 / 58   |
| read Home's playlist seed ids                 | 1.0× 297 / 299       | 1.0× 294 / 418 | 1.0× 296 / 418 | 0               | 0              | 1.0× 317 / 317 | 0              |
| list playlists                                | 0                    | 0.3× 51 / 51   | 0              | 0.7× 33 / 44    | 0.3× 107 / 107 | 0              | 0              |
| read Home's plays                             | 1.3× 68 / 209        | 2.7× 37 / 79   | 2.0× 55 / 198  | 3.7× 28 / 252   | 2.3× 84 / 319  | 2.0× 214 / 400 | 2.0× 130 / 216 |
| read Home seed ids                            | 1.0× 45 / 193        | 1.0× 201 / 293 | 1.0× 120 / 145 | 1.0× 191 / 496  | 1.0× 76 / 95   | 1.0× 329 / 329 | 1.0× 195 / 195 |
| read the videos the owner knows               | 2.0× 496 / 724       | 2.0× 388 / 498 | 2.0× 581 / 647 | 0               | 0              | 2.0× 436 / 503 | 0              |
| read playlist entries to link                 | 1.0× 1.50 s / 1.60 s | 0              | 0              | 0               | 0              | 0              | 0              |
| read the Library's credits                    | 1.0× 241 / 281       | 1.0× 246 / 251 | 1.0× 244 / 268 | 1.0× 306 / 340  | 1.0× 228 / 248 | 1.0× 224 / 224 | 1.0× 199 / 199 |
| read Home's mix streamed songs                | 4.0× 126 / 348       | 1.0× 122 / 136 | 1.0× 143 / 162 | 1.0× 124 / 157  | 1.0× 132 / 142 | 1.0× 117 / 117 | 1.0× 147 / 147 |
| read Home's mix playlist entries of playlists | 0                    | 1.0× 230 / 246 | 1.0× 239 / 245 | 1.0× 224 / 237  | 1.0× 253 / 264 | 1.0× 225 / 225 | 1.0× 289 / 289 |
| read Home's mix playlist entries              | 4.0× 220 / 320       | 0              | 0              | 0               | 0              | 0              | 0              |
| read Home's mix streamed plays                | 4.0× 66 / 138        | 1.0× 71 / 72   | 1.0× 79 / 288  | 1.0× 81 / 122   | 1.0× 70 / 84   | 1.0× 107 / 107 | 1.0× 87 / 87   |
| list albums                                   | 2.0× 60 / 188        | 2.0× 64 / 66   | 2.0× 53 / 57   | 2.0× 59 / 104   | 1.3× 62 / 65   | 2.0× 72 / 74   | 2.0× 60 / 62   |

## Memory (TOTAL PSS, MB, after 2 min idle on Home with a song playing; then with Settings pushed)

| build  |   n | Home med (min–max) | Settings pushed med (min–max) |
| ------ | --: | ------------------ | ----------------------------- |
| v0930  |   3 | 551 (535–561)      | 532 (532–549)                 |
| main   |   3 | 482 (479–491)      | 471 (456–482)                 |
| nav    |   3 | 513 (512–519)      | 504 (503–506)                 |
| comp   |   3 | 436 (434–443)      | 442 (431–443)                 |
| all    |   3 | 471 (470–489)      | 470 (468–472)                 |
| nav-ui |   1 | 463 (463–463)      | 446 (446–446)                 |
| all-ui |   1 | 411 (411–411)      | 397 (397–397)                 |

## Slide to choose (#1611): finger down on a song row, slide to Go to Album, lift

| build | tries | menu found | left Songs (chose) | album push line |
| ----- | ----: | ---------: | -----------------: | --------------: |
| v0930 |     6 |          6 |                  6 |               1 |
| main  |     6 |          6 |                  6 |               2 |
| nav   |     6 |          6 |                  6 |               1 |
| comp  |     6 |          6 |                  6 |               1 |
| all   |     6 |          6 |                  6 |               0 |

## Steps the journey could not do

- **comp: the emulator (qemu, 0xc0000005) died after a Now Playing action**: 02:18:36 Now Playing open (tap, then Close). Later runs of this build skip Now Playing.
- **main: the emulator (qemu, 0xc0000005) died after a Now Playing action**: 04:16:20 Now Playing open 1 (tap). Later runs of this build skip Now Playing.
- **nav: the emulator (qemu, 0xc0000005) died after a Now Playing action**: 01:07:01 Now Playing open 2 (tap), seen from the run's log (crash at 01:00:15). Later runs of this build skip Now Playing.
- Runs redone after a failure (kept as `failed-comp-r2-021846`, `failed-main-r3-041631`, `failed-nav-r1-010617`)
- main round 3: mini-player, skipped: Now Playing (crashed the emulator earlier: 04:16:20 Now Playing open 1 (tap))
- nav round 1: mini-player, skipped: Now Playing (crashed the emulator earlier: 01:07:01 Now Playing open 2 (tap), seen from the run's log (crash at 01:00:15))
- nav round 2: mini-player, skipped: Now Playing (crashed the emulator earlier: 01:07:01 Now Playing open 2 (tap), seen from the run's log (crash at 01:00:15))
- nav round 3: mini-player, skipped: Now Playing (crashed the emulator earlier: 01:07:01 Now Playing open 2 (tap), seen from the run's log (crash at 01:00:15))
- comp round 2: mini-player, skipped: Now Playing (crashed the emulator earlier: 02:18:36 Now Playing open (tap, then Close))
- comp round 3: mini-player, skipped: Now Playing (crashed the emulator earlier: 02:18:36 Now Playing open (tap, then Close))
- nav-ui round 2: albums, songs, discover-settings, album-tile, albums-playing
- all-ui round 2: albums, songs, discover-settings, album-tile, albums-playing

## Summary (all = both families merged)

**Got faster (faster than main, and not slower than 0.93.0)**

- Now Playing open / → Now Playing [all]: -29 vs 0.93.0 (faster); -93 vs main (faster)
- Now Playing open / → Now Playing (playing) [all-ui]: -54 vs 0.93.0 (faster); -80 vs main (faster)
- push / → /settings (playing) [all]: -28 vs 0.93.0 (within noise); -92 vs main (faster)
- push /library/songs → /library/album/<id> (slide to choose) [all]: -5398 vs 0.93.0 (faster); -5669 vs main (faster)

**Got slower (slower than 0.93.0 or main)**

- cold start in the journey: Home (log line, 1 per run) [all-ui]: +725 vs 0.93.0 (slower); +686 vs main (slower)
- push /library → /library/albums (playing) [all]: +24 vs 0.93.0 (within noise); +110 vs main (slower)

**Unclear or unchanged (within noise of main and not slower than 0.93.0, or a number missing)**

- cold start in the journey: Home (log line, 1 per run) [all]: +154 vs 0.93.0 (within noise); +115 vs main (within noise)
- Now Playing open / → Now Playing (playing) [all]: -29 vs 0.93.0 (faster); -26 vs main (within noise)
- Now Playing open / → Now Playing (tap / Back) [all]: -38 vs 0.93.0 (faster); -3 vs main (within noise)
- Now Playing open / → Now Playing (tap / Close button) [all]: -29 vs 0.93.0 (within noise); -25 vs main (within noise)
- Now Playing open / → Now Playing (tap / Close button) [all-ui]: -34 vs 0.93.0 (faster); -30 vs main (within noise)
- pop /library/album/<id> → / (held 120 ms) [all]: +0 vs 0.93.0 (within noise); +8 vs main (within noise)
- pop /library/album/<id> → / (quick tap) [all]: -16 vs 0.93.0 (within noise); +8 vs main (within noise)
- pop /library/albums → /library [all]: -32 vs 0.93.0 (faster); -4 vs main (within noise)
- pop /library/albums → /library (playing) [all]: no 0.93.0 number; +3 vs main (within noise)
- pop /library/songs → /library [all]: no 0.93.0 number; +15 vs main (within noise)
- pop /library/songs → /library (slide to choose) [all]: no 0.93.0 number; -1 vs main (within noise)
- pop /library/yt-album/<id> → / (playing) [all]: no 0.93.0 number; no main number
- pop /settings → / [all]: -32 vs 0.93.0 (faster); -23 vs main (within noise)
- pop /settings → / (playing) [all]: -48 vs 0.93.0 (faster); +7 vs main (within noise)
- push / → /library/album/<id> (held 120 ms) [all]: -10 vs 0.93.0 (within noise); -98 vs main (within noise)
- push / → /library/album/<id> (quick tap) [all]: +33 vs 0.93.0 (within noise); +21 vs main (within noise)
- push / → /library/yt-album/<id> [all]: no 0.93.0 number; no main number
- push / → /library/yt-album/<id> (playing) [all]: no 0.93.0 number; no main number
- push / → /settings [all]: -114 vs 0.93.0 (faster); -93 vs main (within noise)
- push /library → /library/albums [all]: -124 vs 0.93.0 (within noise); -26 vs main (within noise)
- tab / → /library [all]: +12 vs 0.93.0 (within noise); -22 vs main (within noise)
- tab / → /library [all-ui]: +44 vs 0.93.0 (within noise); +12 vs main (within noise)
- tab / → /library (playing) [all]: -26 vs 0.93.0 (faster); -40 vs main (within noise)
- tab / → /playlists [all]: no 0.93.0 number; +340 vs main (within noise)
- tab /library → / [all]: -8 vs 0.93.0 (within noise); -8 vs main (within noise)
- tab /library → / [all-ui]: -16 vs 0.93.0 (within noise); -16 vs main (within noise)
- tab /library → / (playing) [all]: -92 vs 0.93.0 (faster); +15 vs main (within noise)
- tab /library → /playlists [all]: -34 vs 0.93.0 (within noise); +0 vs main (within noise)
- tab /library → /playlists [all-ui]: -34 vs 0.93.0 (within noise); -142 vs main (within noise)
- tab /playlists → / [all]: +16 vs 0.93.0 (within noise); +82 vs main (within noise)
- tab /playlists → / [all-ui]: -33 vs 0.93.0 (within noise); -203 vs main (within noise)
- cold start: Home's first frame (log, commit to frame) [all]: +57 vs 0.93.0 (within noise); +98 vs main (within noise)
- cold start: process start to Home's frame [all]: -757 vs 0.93.0 (within noise); -536 vs main (within noise)

**Where all is slower: which family it comes from**

- push /library → /library/albums (playing): nav: within noise vs 0.93.0, slower vs main; comp: within noise vs 0.93.0, slower vs main
