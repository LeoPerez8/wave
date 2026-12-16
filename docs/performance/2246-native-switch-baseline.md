# Native switch baseline (#2246)

## Lab

wave-marquee, weak profile: 2 cores on 2 host CPUs, GPU swiftshader_indirect, 4096 MB
(emulator-5564), 60 Hz. Every arm ran on a fresh boot. The qemu pin was checked at 0x14 (host
CPUs 2 and 4) after every boot of the round-three make-up and of the 10,000-song rounds. Builds
come from 5df930132 with one switch on (`main+<switch>`) or all of them on (`main+all`); 1.70.0-ti is
62f04002c. They predate the review fixes on the integration branch, so they can't speak for
later changes to Library, Related, Search or release-date reads.

Times are nearest-rank, in milliseconds, from the named source: the response mark, the menu log
line or Home content at launch. A missing mark counts as infinite, so a percentile behind it
reads ∞. No run had a verified Android presentation (untraced runs; Perfetto captures move to
#2254), so every number below is an app mark, not presentation. Reproduce a table with
`node scripts/perf/perf.ts arms <manifest-valid.json>` on the results under
`C:/w/apk-2246/results/<fixture>-quiet/`. `manifest-valid.json` is `manifest.json` without the
quarantined runs listed below.

### Reference library (3,000 songs), quiet: three paired rounds

Six arms × 13 scenarios × 3 rounds = 234 runs; 220 kept. Round order was shuffled per round
(seed 2246). Rounds one and two ran on 15 December; round three ran from 15:33 UTC on 15 December
to 01:40 UTC on 16 December, with arms resumed in make-up mode after two orchestrator
interruptions.

Each cell: the pooled p50 in bold, then each round's p50 and the spread between rounds (Δ, max −
min; Δ∞ when a round's p50 is missing). Coverage below 100% is shown. `main+tabs` has two rounds for
the ten scenarios whose round-two runs are quarantined.

| Action (source)                      | 1.70.0-ti                                    | main                                         | main+tabs                                  | main+home                                | main+viewport                                | main+menus                               |
| ------------------------------------ | -------------------------------------------- | -------------------------------------------- | ------------------------------------------ | ---------------------------------------- | -------------------------------------------- | ---------------------------------------- |
| hold-home-card/menu (menu)           | **148** [126, 77, 258] Δ181                  | **137** [126, 90, 151] Δ61                   | **323** [∞, 176] Δ∞ (63% of 8)             | **173** [168, 175, 159] Δ16              | **157** [157, 96, 344] Δ248                  | **147** [142, 746, 134] Δ612             |
| hold-library-row/menu (menu)         | **393** [393, 77, 459] Δ382                  | **361** [405, 80, 361] Δ325                  | **1000** [2500, 443] Δ2057 (88% of 8)      | **325** [385, 202, 251] Δ183 (92% of 12) | **506** [506, 98, 823] Δ725                  | **275** [275, 141, 224] Δ134             |
| hold-playlist/menu (menu)            | **609** [696, 65, 699] Δ634                  | **272** [272, 43, 690] Δ647                  | **1600** [3100, 446] Δ2654                 | **371** [371, 65, 654] Δ589              | no mark                                      | **312** [312, 463, 187] Δ276 (83% of 12) |
| hold-song/menu (menu)                | **354** [491, 98, 497] Δ399                  | **232** [269, 111, 308] Δ197                 | **700** [∞, 430] Δ∞ (50% of 8)             | **356** [362, 293, 245] Δ117             | **696** [696, 78, 817] Δ739                  | **174** [163, 234, 166] Δ71 (75% of 12)  |
| now-playing-skipped/close (response) | **849** [849, 663, ∞] Δ∞ (67% of 12)         | **881** [881, 665, 1125] Δ460                | **3784** [4350, 1834] Δ2516 (88% of 8)     | **912** [954, 685, 955] Δ270             | **932** [932, 671, 1337] Δ665                | **856** [953, 683, 856] Δ270             |
| now-playing-skipped/open (response)  | **20** [7, 18, ∞] Δ∞ (67% of 12)             | **8** [6, 8, 6] Δ1                           | **155** [155, 35] Δ120                     | **9** [7, 37, 9] Δ30                     | **11** [7, 5, 12] Δ7                         | **8** [8, 8, 8] Δ0                       |
| now-playing/close (response)         | **876** [876, 674, 1480] Δ805                | **999** [999, 675, 1065] Δ390 (92% of 12)    | **1215** [1124, 1281] Δ157 (91% of 11)     | **735** [690, 950] Δ260                  | **917** [917, 671, 1419] Δ748                | **951** [967, 676, 998] Δ321             |
| now-playing/open (response)          | **8** [6, 7, 85] Δ79                         | **8** [8, 7, 7] Δ0                           | **19** [14, 19] Δ5                         | **9** [24, 8] Δ15                        | **8** [7, 7, 13] Δ6                          | **11** [9, 13, 7] Δ5                     |
| push-library/pop (response)          | **64** [77, 52, 63] Δ24                      | **84** [84, 55, 226] Δ171                    | **111** [204, 79] Δ125                     | **99** [89, 199, 95] Δ109                | **73** [58, 65, 131] Δ73                     | **94** [76, 64, 97] Δ33                  |
| push-library/push (response)         | **277** [317, 184, 526] Δ343                 | **348** [267, 267, 614] Δ347                 | **319** [504, 209] Δ296                    | **392** [377, 523, 298] Δ225             | **324** [257, 282, 565] Δ308                 | **447** [459, 253, 512] Δ258             |
| queue/close (none)                   | no mark                                      | no mark                                      | no mark                                    | no mark                                  | no mark                                      | no mark                                  |
| queue/open (response)                | **87** [53, 76, 149] Δ96                     | **105** [105, 64, 229] Δ165                  | **404** [344, 404] Δ60                     | **149** [248, 127, 119] Δ130             | **262** [262, 67, 526] Δ459                  | **231** [241, 214, 43] Δ198              |
| scroll-songs/fling-down (none)       | no mark                                      | no mark                                      | no mark                                    | no mark                                  | no mark                                      | no mark                                  |
| scroll-songs/fling-up (none)         | no mark                                      | no mark                                      | no mark                                    | no mark                                  | no mark                                      | no mark                                  |
| search-typing/type (response)        | **432** [1115, 245] Δ870                     | **1234** [1234, 130, ∞] Δ∞ (67% of 12)       | **1933** [6173, 1561] Δ4612                | **904** [904, 307, 1086] Δ779            | **978** [978, 329, 1715] Δ1386 (83% of 12)   | **1079** [859, 1079] Δ221                |
| startup/cold (homeContent)           | **3217** [2937, 2639, 5150] Δ2511 (89% of 9) | **3502** [4864, 2562, 3502] Δ2302 (89% of 9) | **–** [∞, 2546, ∞] Δ∞ (44% of 9)           | **5168** [4790, ∞] Δ∞ (67% of 6)         | **3948** [4486, 2820, 7848] Δ5028 (89% of 9) | **2414** [3540, 2414, 1943] Δ1597        |
| tab-first/first (response)           | **95** [80, 92, 110] Δ30                     | **114** [83, 150, 98] Δ66                    | **480** [512, 298, 465] Δ213               | **412** [102, 412, ∞] Δ∞ (67% of 18)     | **120** [104, 112, 194] Δ90                  | **99** [99, 98, 102] Δ4                  |
| tab-switch/tab (response)            | **99** [90, 70, 125] Δ55 (80% of 30)         | **116** [107, 56, 144] Δ88 (83% of 30)       | **276** [1915, 204, 178] Δ1737 (87% of 30) | **151** [104, 316, 105] Δ212 (87% of 30) | **104** [93, 62, 302] Δ240 (83% of 30)       | **117** [117, 91, 198] Δ107 (80% of 30)  |

**What separates from `main`.** Only `main+tabs` falls outside `main`'s round range on several
actions. First tab visit: 298–512 against 83–150. Queue open: 344–404 against 64–229.
Now Playing open after a skip: 35–155 against 6–8. Its close: 1,834–4,350 against 665–1,125.
Three of its four holds are slower or lose marks; only the Playlists hold overlaps. Its
round two is quarantined and its round-one boot settled at guest load 2.80, so this rests on two
rounds, one of them on a loaded boot. For 1.70.0-ti, `main+home`,
`main+viewport` and `main+menus`, every action's round range overlaps `main`'s, except `main+home`'s
Home card hold (159–175 against 90–151). Round medians of the same arm often differ by more than
the gap between arms: `main`'s Playlists hold ran 43, 272 and 690. `main+viewport`'s Playlists hold
never logged a menu mark in any round (0 of 12), so it has no latency. The native viewport's menu
doesn't write the log line the harness reads. Queue close and fast scrolling have no source on
any arm.

### 10,000-song library, quiet: three paired rounds

`main` against `main+all` (every native switch on), 6 scenarios × 2 arms × 3 rounds = 36 runs, all
kept: Full effects, 10,000 songs, no skipped step, one boot per arm and round, no bad boot or ANR
dialog. Round order seed 22461. Both arms ran with compilation `run-from-apk`, while the reference
runs used `verify`, so don't compare across fixtures.

| Action (source)                | main                                   | main+all                                     |
| ------------------------------ | -------------------------------------- | -------------------------------------------- |
| hold-library-row/menu (menu)   | **528** [389, 579, 448] Δ190           | **469** [705, 469, 330] Δ375                 |
| hold-song/menu (menu)          | **556** [455, 420, 672] Δ252           | no mark                                      |
| push-tracklist/pop (response)  | **104** [81, 114, 101] Δ33             | **97** [97, 113, 80] Δ33                     |
| push-tracklist/push (none)     | no mark                                | no mark                                      |
| scroll-songs/fling-down (none) | no mark                                | no mark                                      |
| scroll-songs/fling-up (none)   | no mark                                | no mark                                      |
| search-typing/type (response)  | **1175** [1155, 1175, 1349] Δ195       | **1146** [1140, 1123, 1146] Δ23 (92% of 12)  |
| startup/cold (homeContent)     | **5169** [5169, 2816, ∞] Δ∞ (78% of 9) | **4644** [3401, 4644, 5011] Δ1610 (89% of 9) |

Typing (1,175 against 1,146), the tracklist pop (104 against 97) and the Library row hold (528
against 469) all overlap between rounds. Launch to Home content lost marks on both arms (`main`
78%, `main+all` 89%). `main+all`'s song hold logged no menu mark (0 of 12): the native menu
sheet doesn't write the line. The tracklist push has no response mark on either arm. The first
frame after the gesture was measured but is not the action's latency. For context only: song
hold 183 (`main`) against 590 (`main+all`), push 207 against 589. Missed frame deadlines were
98.8–100% on every action of both arms.

### Invalid and quarantined runs

| Run                                                                                                                         |  Steps | Why it is out                                                                       |
| --------------------------------------------------------------------------------------------------------------------------- | -----: | ----------------------------------------------------------------------------------- |
| r1 `main+home` now-playing                                                                                                  | 6 of 8 | Android closed the connection during a frame dump; no end line                      |
| r2 `main+tabs` push-library, now-playing, now-playing-skipped, queue, the four holds, search-typing, scroll-songs (10 runs) |    all | The app switched to Simple effects after 40 slow animation windows in tab switching |
| r2 `main+home` startup, r2 `main+menus` search-typing, r3 1.70.0-ti search-typing                                           |    all | No effects or library metadata to confirm the fixture                               |

Three round-three runs measured nothing and stay in the denominator as failed sessions:
1.70.0-ti now-playing-skipped (Next track not found), `main+home` tab-first and `main` scroll-songs
(Library tab not found). Discarded attempts are kept under `results/discarded/reference-quiet/`.
The 1.70.0-ti, `main+home`, `main` and `main+menus` round-three first attempts are there, plus
round two's `main` and `main+tabs` bad boots and the interrupted `main+viewport`.

### Crashes, ANRs and boot failures (reference, round three)

| Arm             | Fresh boots |      Unplanned emulator losses | ANR dialogs tapped | Bad boots (arm restarted)                                           | Failure kept as a run                   |
| --------------- | ----------: | -----------------------------: | -----------------: | ------------------------------------------------------------------- | --------------------------------------- |
| 1.70.0-ti       |           6 | 1 (during now-playing; re-run) |                  2 | Home card hold: input ANR, then Playlists tab missing               | now-playing-skipped: Next track missing |
| `main+tabs`     |           1 |                              0 |                  0 | –                                                                   | –                                       |
| `main+home`     |           3 |                              0 |                  3 | Next track missing (boot settled at load 21.14 during a host build) | tab-first: Library missing              |
| `main`          |           2 |                              0 |                  2 | tab-switch: Library missing                                         | scroll-songs: Library missing           |
| `main+menus`    |           3 |                              0 |                  0 | Now playing: missing                                                | –                                       |
| `main+viewport` |           1 |                              0 |                  1 | –                                                                   | –                                       |

Fresh boots count every boot that started a round-three attempt, including the interrupted
1.70.0-ti pass at 15:33 UTC and the two orchestrator deaths. The 15:33 pass stopped after the
playlist hold. The other died at 22:15 UTC, while booting for `main+menus`' second attempt.
No arm needed three fresh boots after the same failure. Kept runs across all rounds have no
Android ANR record and no crash. Their 28 "closed by Android" records are the harness's own
force stops (`killedByAm`).

**Diagnosis.** The missing "Now playing:" button (`main+menus`), the missing Next track and Library
tab, and the 1.70.0-ti Home card ANR all share one stack. Wave's main thread waits on the
RenderThread in `DrawFrameTask::drawFrame` (`HardwareRenderer.syncAndDrawFrame`) for 3–8 s. The
app's freeze watchdog logged 10–20 such freezes per failed attempt. The ANR record shows input
dispatch waiting 5.8 s on the same frame. Some freezes are in `handleDumpGfxInfo`: the harness's own
`dumpsys gfxinfo`, which waits on the same RenderThread (109 stack dumps in `main+tabs`
logs, 32 in `main`, 14 in 1.70.0-ti, 1 in `main+home`, none in `main+menus` or `main+viewport`).
SwiftShader draws on the guest's two pinned CPUs, so a slow GPU frame stalls the draw, the
harness's dump and input together. The missing targets are stalled draws, not app crashes.
Round three's slowest boot settled at load 21.14 while a host build ran. The make-up pass's four
boots settled at 1.19–1.44 with the host idle and had no bad boot.

### Full tables

The arms report for each fixture, as `perf.ts arms` prints it from `manifest-valid.json`.

#### Reference, quiet

| Action                    | Arm           | Source      |   n | Coverage |  p50 |     Range |  p90 |  p99 | Round p50s       | Missed deadlines | JS blocks > 50 ms | Peak PSS | p90 ≤ 2 frames | p99 ≤ 50 ms | < 1% missed |
| ------------------------- | ------------- | ----------- | --: | -------: | ---: | --------: | ---: | ---: | ---------------- | ---------------: | ----------------: | -------: | -------------- | ----------- | ----------- |
| hold-home-card/menu       | 1.70.0-ti     | menu        |  12 |     100% |  148 |    74–457 |  280 |  457 | 126, 77, 258     |     81.0% of 179 |  152 (≤ 12800 ms) |   375 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main          | menu        |  12 |     100% |  137 |    83–309 |  216 |  309 | 126, 90, 151     |     81.3% of 193 |    86 (≤ 1100 ms) |   360 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main+tabs     | menu        |   8 |      63% |  323 |     160–∞ |    ∞ |    ∞ | ∞, 176           |     100.0% of 72 |   183 (≤ 3500 ms) |   339 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main+home     | menu        |  12 |     100% |  173 |   133–386 |  301 |  386 | 168, 175, 159    |     99.4% of 160 |   116 (≤ 1300 ms) |   346 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main+viewport | menu        |  12 |     100% |  157 |   86–1100 |  370 | 1100 | 157, 96, 344     |     75.8% of 182 |   129 (≤ 1500 ms) |   346 MB | FAIL           | FAIL        | FAIL        |
| hold-home-card/menu       | main+menus    | menu        |  12 |     100% |  147 |  123–1200 | 1000 | 1200 | 142, 746, 134    |    100.0% of 140 |   258 (≤ 1800 ms) |   357 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | 1.70.0-ti     | menu        |  12 |     100% |  393 |    73–525 |  486 |  525 | 393, 77, 459     |     73.4% of 203 |   147 (≤ 1800 ms) |   370 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main          | menu        |  12 |     100% |  361 |    51–737 |  593 |  737 | 405, 80, 361     |     76.0% of 208 |   127 (≤ 1000 ms) |   398 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main+tabs     | menu        |   8 |      88% | 1000 |     348–∞ |    ∞ |    ∞ | 2500, 443        |     100.0% of 66 |   174 (≤ 3100 ms) |   367 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main+home     | menu        |  12 |      92% |  325 |     143–∞ |  855 |    ∞ | 385, 202, 251    |     94.8% of 172 |   392 (≤ 2200 ms) |   375 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main+viewport | menu        |  12 |     100% |  506 |   74–1000 | 1000 | 1000 | 506, 98, 823     |     74.5% of 192 |   209 (≤ 3400 ms) |   351 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu     | main+menus    | menu        |  12 |     100% |  275 |    97–477 |  416 |  477 | 275, 141, 224    |     89.9% of 199 |    158 (≤ 723 ms) |   377 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | 1.70.0-ti     | menu        |  12 |     100% |  609 |   57–1200 | 1100 | 1200 | 696, 65, 699     |     76.5% of 213 |   195 (≤ 1700 ms) |   413 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | main          | menu        |  12 |     100% |  272 |    39–763 |  706 |  763 | 272, 43, 690     |     78.8% of 208 |   144 (≤ 1500 ms) |   387 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | main+tabs     | menu        |   8 |     100% | 1600 |  436–4100 | 4100 | 4100 | 3100, 446        |     100.0% of 70 |  220 (≤ 19100 ms) |   383 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | main+home     | menu        |  12 |     100% |  371 |    64–894 |  692 |  894 | 371, 65, 654     |     82.9% of 199 |   138 (≤ 1800 ms) |   365 MB | FAIL           | FAIL        | FAIL        |
| hold-playlist/menu        | main+viewport | none        |  12 |       0% |    – |         – |    – |    – | –                |     68.9% of 257 |   107 (≤ 2200 ms) |   332 MB | –              | –           | FAIL        |
| hold-playlist/menu        | main+menus    | menu        |  12 |      83% |  312 |      94–∞ |    ∞ |    ∞ | 312, 463, 187    |     99.3% of 150 |   198 (≤ 1400 ms) |   392 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | 1.70.0-ti     | menu        |  12 |     100% |  354 |    72–758 |  640 |  758 | 491, 98, 497     |     78.8% of 212 |   135 (≤ 1700 ms) |   395 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main          | menu        |  12 |     100% |  232 |   110–677 |  605 |  677 | 269, 111, 308    |     85.9% of 206 |   121 (≤ 1900 ms) |   401 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main+tabs     | menu        |   8 |      50% |  700 |     266–∞ |    ∞ |    ∞ | ∞, 430           |     100.0% of 76 |   248 (≤ 3200 ms) |   373 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main+home     | menu        |  12 |     100% |  356 |   170–564 |  535 |  564 | 362, 293, 245    |     97.5% of 199 |   138 (≤ 2300 ms) |   375 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main+viewport | menu        |  12 |     100% |  696 |   75–1600 | 1200 | 1600 | 696, 78, 817     |     81.2% of 191 |   161 (≤ 1300 ms) |   379 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu            | main+menus    | menu        |  12 |      75% |  174 |     117–∞ |    ∞ |    ∞ | 163, 234, 166    |     90.9% of 175 |   293 (≤ 8300 ms) |   386 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | 1.70.0-ti     | response    |  12 |      67% |  849 |     659–∞ |    ∞ |    ∞ | 849, 663, ∞      |     38.1% of 278 |   144 (≤ 4100 ms) |   371 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main          | response    |  12 |     100% |  881 |  663–2405 | 1430 | 2405 | 881, 665, 1125   |     53.2% of 344 |   195 (≤ 6500 ms) |   432 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main+tabs     | response    |   8 |      88% | 3784 |    1700–∞ |    ∞ |    ∞ | 4350, 1834       |     100.0% of 71 |   415 (≤ 3500 ms) |   372 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main+home     | response    |  12 |     100% |  912 |  674–1260 | 1174 | 1260 | 954, 685, 955    |     85.8% of 260 |   349 (≤ 2000 ms) |   408 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main+viewport | response    |  12 |     100% |  932 |  660–1378 | 1340 | 1378 | 932, 671, 1337   |     54.5% of 345 |   237 (≤ 5200 ms) |   392 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/close | main+menus    | response    |  12 |     100% |  856 |  667–1105 |  967 | 1105 | 953, 683, 856    |     67.8% of 332 |   153 (≤ 1200 ms) |   425 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/open  | 1.70.0-ti     | response    |  12 |      67% |   20 |       5–∞ |    ∞ |    ∞ | 7, 18, ∞         |     66.1% of 183 |   144 (≤ 4100 ms) |   371 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/open  | main          | response    |  12 |     100% |    8 |      6–18 |   13 |   18 | 6, 8, 6          |     71.9% of 253 |   195 (≤ 6500 ms) |   432 MB | pass           | pass        | FAIL        |
| now-playing-skipped/open  | main+tabs     | response    |   8 |     100% |  155 |    30–650 |  650 |  650 | 155, 35          |      97.6% of 85 |   415 (≤ 3500 ms) |   372 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/open  | main+home     | response    |  12 |     100% |    9 |     6–125 |   42 |  125 | 7, 37, 9         |     90.9% of 209 |   349 (≤ 2000 ms) |   408 MB | FAIL           | FAIL        | FAIL        |
| now-playing-skipped/open  | main+viewport | response    |  12 |     100% |   11 |      5–41 |   21 |   41 | 7, 5, 12         |     64.4% of 264 |   237 (≤ 5200 ms) |   392 MB | pass           | pass        | FAIL        |
| now-playing-skipped/open  | main+menus    | response    |  12 |     100% |    8 |      5–24 |   22 |   24 | 8, 8, 8          |     71.1% of 253 |   153 (≤ 1200 ms) |   425 MB | pass           | pass        | FAIL        |
| now-playing/close         | 1.70.0-ti     | response    |  12 |     100% |  876 |  662–3071 | 1798 | 3071 | 876, 674, 1480   |     51.9% of 324 |   220 (≤ 2800 ms) |   383 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main          | response    |  12 |      92% |  999 |     667–∞ | 1805 |    ∞ | 999, 675, 1065   |     50.3% of 336 |  216 (≤ 18300 ms) |   428 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main+tabs     | response    |  11 |      91% | 1215 |     994–∞ | 1780 |    ∞ | 1124, 1281       |    100.0% of 171 |   183 (≤ 3500 ms) |   409 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main+home     | response    |   8 |     100% |  735 |  663–1263 | 1263 | 1263 | 690, 950         |     67.7% of 220 |   562 (≤ 3900 ms) |   425 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main+viewport | response    |  12 |     100% |  917 |  667–1691 | 1464 | 1691 | 917, 671, 1419   |     48.8% of 344 |   224 (≤ 1900 ms) |   399 MB | FAIL           | FAIL        | FAIL        |
| now-playing/close         | main+menus    | response    |  12 |     100% |  951 |  672–1063 | 1014 | 1063 | 967, 676, 998    |     67.8% of 314 |   185 (≤ 1100 ms) |   437 MB | FAIL           | FAIL        | FAIL        |
| now-playing/open          | 1.70.0-ti     | response    |  12 |     100% |    8 |     5–793 |  118 |  793 | 6, 7, 85         |     69.1% of 223 |   220 (≤ 2800 ms) |   383 MB | FAIL           | FAIL        | FAIL        |
| now-playing/open          | main          | response    |  12 |     100% |    8 |      5–28 |   25 |   28 | 8, 7, 7          |     63.6% of 261 |  216 (≤ 18300 ms) |   428 MB | pass           | pass        | FAIL        |
| now-playing/open          | main+tabs     | response    |  11 |     100% |   19 |     8–267 |  231 |  267 | 14, 19           |     98.7% of 158 |   183 (≤ 3500 ms) |   409 MB | FAIL           | FAIL        | FAIL        |
| now-playing/open          | main+home     | response    |   8 |     100% |    9 |      6–31 |   31 |   31 | 24, 8            |     83.5% of 164 |   562 (≤ 3900 ms) |   425 MB | pass           | pass        | FAIL        |
| now-playing/open          | main+viewport | response    |  12 |     100% |    8 |     4–187 |   66 |  187 | 7, 7, 13         |     66.1% of 257 |   224 (≤ 1900 ms) |   399 MB | FAIL           | FAIL        | FAIL        |
| now-playing/open          | main+menus    | response    |  12 |     100% |   11 |      6–44 |   21 |   44 | 9, 13, 7         |     74.0% of 246 |   185 (≤ 1100 ms) |   437 MB | pass           | pass        | FAIL        |
| push-library/pop          | 1.70.0-ti     | response    |  12 |     100% |   64 |    41–122 |  118 |  122 | 77, 52, 63       |     49.5% of 293 |   137 (≤ 1100 ms) |   402 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main          | response    |  12 |     100% |   84 |    53–560 |  479 |  560 | 84, 55, 226      |     50.2% of 285 |   198 (≤ 2100 ms) |   401 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main+tabs     | response    |   8 |     100% |  111 |    68–970 |  970 |  970 | 204, 79          |     100.0% of 89 |   266 (≤ 4300 ms) |   368 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main+home     | response    |  12 |     100% |   99 |    58–338 |  311 |  338 | 89, 199, 95      |     94.1% of 187 |   233 (≤ 1900 ms) |   384 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main+viewport | response    |  12 |     100% |   73 |    52–201 |  164 |  201 | 58, 65, 131      |     52.0% of 279 |   174 (≤ 3100 ms) |   376 MB | FAIL           | FAIL        | FAIL        |
| push-library/pop          | main+menus    | response    |  12 |     100% |   94 |    62–102 |  100 |  102 | 76, 64, 97       |     48.8% of 297 |   135 (≤ 1600 ms) |   401 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | 1.70.0-ti     | response    |  12 |     100% |  277 |   180–663 |  601 |  663 | 317, 184, 526    |     65.2% of 305 |   137 (≤ 1100 ms) |   402 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main          | response    |  12 |     100% |  348 |   146–809 |  782 |  809 | 267, 267, 614    |     62.8% of 293 |   198 (≤ 2100 ms) |   401 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main+tabs     | response    |   8 |     100% |  319 |  201–1509 | 1509 | 1509 | 504, 209         |    100.0% of 103 |   266 (≤ 4300 ms) |   368 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main+home     | response    |  12 |     100% |  392 |  293–1084 |  644 | 1084 | 377, 523, 298    |     93.4% of 241 |   233 (≤ 1900 ms) |   384 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main+viewport | response    |  12 |     100% |  324 |   165–751 |  630 |  751 | 257, 282, 565    |     63.3% of 300 |   174 (≤ 3100 ms) |   376 MB | FAIL           | FAIL        | FAIL        |
| push-library/push         | main+menus    | response    |  12 |     100% |  447 |   216–635 |  620 |  635 | 459, 253, 512    |     63.4% of 333 |   135 (≤ 1600 ms) |   401 MB | FAIL           | FAIL        | FAIL        |
| queue/close               | 1.70.0-ti     | none        |  12 |       0% |    – |         – |    – |    – | –                |     51.9% of 266 |   168 (≤ 1400 ms) |   414 MB | –              | –           | FAIL        |
| queue/close               | main          | none        |  12 |       0% |    – |         – |    – |    – | –                |     45.1% of 275 |   142 (≤ 9400 ms) |   402 MB | –              | –           | FAIL        |
| queue/close               | main+tabs     | none        |   8 |       0% |    – |         – |    – |    – | –                |      98.9% of 90 |   304 (≤ 4600 ms) |   361 MB | –              | –           | FAIL        |
| queue/close               | main+home     | none        |  12 |       0% |    – |         – |    – |    – | –                |     81.1% of 212 |   164 (≤ 1500 ms) |   390 MB | –              | –           | FAIL        |
| queue/close               | main+viewport | none        |  12 |       0% |    – |         – |    – |    – | –                |     47.8% of 270 |   229 (≤ 2100 ms) |   365 MB | –              | –           | FAIL        |
| queue/close               | main+menus    | none        |  12 |       0% |    – |         – |    – |    – | –                |     67.6% of 219 |   217 (≤ 1300 ms) |   390 MB | –              | –           | FAIL        |
| queue/open                | 1.70.0-ti     | response    |  12 |     100% |   87 |    40–222 |  173 |  222 | 53, 76, 149      |     47.3% of 391 |   168 (≤ 1400 ms) |   414 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main          | response    |  12 |     100% |  105 |    45–437 |  344 |  437 | 105, 64, 229     |     47.7% of 350 |   142 (≤ 9400 ms) |   402 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main+tabs     | response    |   8 |     100% |  404 |  147–1460 | 1460 | 1460 | 344, 404         |     100.0% of 93 |   304 (≤ 4600 ms) |   361 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main+home     | response    |  12 |     100% |  149 |   107–404 |  320 |  404 | 248, 127, 119    |     73.3% of 307 |   164 (≤ 1500 ms) |   390 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main+viewport | response    |  12 |     100% |  262 |    54–646 |  545 |  646 | 262, 67, 526     |     43.7% of 359 |   229 (≤ 2100 ms) |   365 MB | FAIL           | FAIL        | FAIL        |
| queue/open                | main+menus    | response    |  12 |     100% |  231 |   38–1267 |  361 | 1267 | 241, 214, 43     |     61.4% of 324 |   217 (≤ 1300 ms) |   390 MB | FAIL           | FAIL        | FAIL        |
| scroll-songs/fling-down   | 1.70.0-ti     | none        |   9 |       0% |    – |         – |    – |    – | –                |     33.4% of 422 |   163 (≤ 1500 ms) |   396 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main          | none        |   9 |       0% |    – |         – |    – |    – | –                |     24.8% of 322 |   127 (≤ 3200 ms) |   394 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main+tabs     | none        |   6 |       0% |    – |         – |    – |    – | –                |     100.0% of 83 |   322 (≤ 3600 ms) |   363 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main+home     | none        |   9 |       0% |    – |         – |    – |    – | –                |     95.6% of 203 |   170 (≤ 1600 ms) |   387 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main+viewport | none        |   9 |       0% |    – |         – |    – |    – | –                |     32.3% of 384 |   135 (≤ 3000 ms) |   368 MB | –              | –           | FAIL        |
| scroll-songs/fling-down   | main+menus    | none        |   9 |       0% |    – |         – |    – |    – | –                |     94.6% of 204 |  262 (≤ 15200 ms) |   447 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | 1.70.0-ti     | none        |   9 |       0% |    – |         – |    – |    – | –                |     42.8% of 428 |   163 (≤ 1500 ms) |   396 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main          | none        |   9 |       0% |    – |         – |    – |    – | –                |     25.0% of 364 |   127 (≤ 3200 ms) |   394 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main+tabs     | none        |   6 |       0% |    – |         – |    – |    – | –                |     100.0% of 90 |   322 (≤ 3600 ms) |   363 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main+home     | none        |   9 |       0% |    – |         – |    – |    – | –                |     94.7% of 228 |   170 (≤ 1600 ms) |   387 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main+viewport | none        |   9 |       0% |    – |         – |    – |    – | –                |     26.5% of 385 |   135 (≤ 3000 ms) |   368 MB | –              | –           | FAIL        |
| scroll-songs/fling-up     | main+menus    | none        |   9 |       0% |    – |         – |    – |    – | –                |     97.7% of 177 |  262 (≤ 15200 ms) |   447 MB | –              | –           | FAIL        |
| search-typing/type        | 1.70.0-ti     | response    |   8 |     100% |  432 |  142–1284 | 1284 | 1284 | 1115, 245        |     55.0% of 220 |    99 (≤ 1300 ms) |   361 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main          | response    |  12 |      67% | 1234 |      99–∞ |    ∞ |    ∞ | 1234, 130, ∞     |     52.1% of 215 |   218 (≤ 2900 ms) |   355 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main+tabs     | response    |   8 |     100% | 1933 | 1078–7499 | 7499 | 7499 | 6173, 1561       |    100.0% of 138 |   325 (≤ 3300 ms) |   344 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main+home     | response    |  12 |     100% |  904 |  254–1544 | 1376 | 1544 | 904, 307, 1086   |     82.6% of 264 |   201 (≤ 2500 ms) |   368 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main+viewport | response    |  12 |      83% |  978 |     277–∞ |    ∞ |    ∞ | 978, 329, 1715   |     65.5% of 290 |   275 (≤ 3200 ms) |   352 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type        | main+menus    | response    |   8 |     100% | 1079 |  832–1801 | 1801 | 1801 | 859, 1079        |     99.3% of 153 |   164 (≤ 1400 ms) |   373 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | 1.70.0-ti     | homeContent |   9 |      89% | 3217 |    2253–∞ |    ∞ |    ∞ | 2937, 2639, 5150 |     60.4% of 202 |    99 (≤ 1500 ms) |   292 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main          | homeContent |   9 |      89% | 3502 |    2553–∞ |    ∞ |    ∞ | 4864, 2562, 3502 |     55.8% of 199 |   111 (≤ 2000 ms) |   294 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main+tabs     | homeContent |   9 |      44% |    ∞ |    2531–∞ |    ∞ |    ∞ | ∞, 2546, ∞       |     48.6% of 185 |   116 (≤ 4800 ms) |   284 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main+home     | homeContent |   6 |      67% | 5168 |    4286–∞ |    ∞ |    ∞ | 4790, ∞          |     100.0% of 19 |  114 (≤ 10100 ms) |   252 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main+viewport | homeContent |   9 |      89% | 3948 |    2532–∞ |    ∞ |    ∞ | 4486, 2820, 7848 |     54.5% of 187 |    95 (≤ 1400 ms) |   289 MB | FAIL           | FAIL        | FAIL        |
| startup/cold              | main+menus    | homeContent |   9 |     100% | 2414 | 1747–5520 | 5520 | 5520 | 3540, 2414, 1943 |     52.3% of 216 |   107 (≤ 1600 ms) |   294 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | 1.70.0-ti     | response    |  18 |     100% |   95 |    61–165 |  145 |  165 | 80, 92, 110      |     69.5% of 282 |   406 (≤ 2100 ms) |   352 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main          | response    |  18 |     100% |  114 |    68–449 |  401 |  449 | 83, 150, 98      |     65.2% of 293 |   376 (≤ 1600 ms) |   364 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main+tabs     | response    |  18 |     100% |  480 |    90–867 |  850 |  867 | 512, 298, 465    |     72.1% of 251 |   584 (≤ 3500 ms) |   349 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main+home     | response    |  18 |      67% |  412 |      80–∞ |    ∞ |    ∞ | 102, 412, ∞      |     94.1% of 153 |   414 (≤ 4200 ms) |   361 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main+viewport | response    |  18 |     100% |  120 |    98–414 |  326 |  414 | 104, 112, 194    |     67.6% of 222 |   415 (≤ 1900 ms) |   355 MB | FAIL           | FAIL        | FAIL        |
| tab-first/first           | main+menus    | response    |  18 |     100% |   99 |    77–164 |  138 |  164 | 99, 98, 102      |     63.7% of 292 |   371 (≤ 1500 ms) |   389 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | 1.70.0-ti     | response    |  30 |      80% |   99 |      54–∞ |    ∞ |    ∞ | 90, 70, 125      |     61.8% of 510 |   142 (≤ 1300 ms) |   409 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main          | response    |  30 |      83% |  116 |      45–∞ |    ∞ |    ∞ | 107, 56, 144     |     62.7% of 523 |   160 (≤ 1600 ms) |   416 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main+tabs     | response    |  30 |      87% |  276 |      81–∞ |    ∞ |    ∞ | 1915, 204, 178   |     63.8% of 541 |  675 (≤ 11100 ms) |   523 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main+home     | response    |  30 |      87% |  151 |      58–∞ |    ∞ |    ∞ | 104, 316, 105    |     96.0% of 405 |   425 (≤ 2400 ms) |   408 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main+viewport | response    |  30 |      83% |  104 |      44–∞ |    ∞ |    ∞ | 93, 62, 302      |     63.2% of 446 |   225 (≤ 2500 ms) |   367 MB | FAIL           | FAIL        | FAIL        |
| tab-switch/tab            | main+menus    | response    |  30 |      80% |  117 |      67–∞ |    ∞ |    ∞ | 117, 91, 198     |     63.2% of 554 |   146 (≤ 1600 ms) |   420 MB | FAIL           | FAIL        | FAIL        |

Where the time went (p50 / p90 ms; frame parts: each attempt's slowest frame):

| Action                    | Arm           | Input delay |  Processing | Presentation | Verified presented | Verified coverage | Menu JS frame | Menu on screen | UI traversal |  UI draw |  RenderThread sync | RenderThread issue |                 GPU |
| ------------------------- | ------------- | ----------: | ----------: | -----------: | -----------------: | ----------------: | ------------: | -------------: | -----------: | -------: | -----------------: | -----------------: | ------------------: |
| hold-home-card/menu       | 1.70.0-ti     |           – |           – |            – |                  – |                 – |     158 / 309 |      148 / 280 |       3 / 66 |   3 / 14 |            13 / 57 |          129 / 157 |            96 / 140 |
| hold-home-card/menu       | main          |           – |           – |            – |                  – |       0/12 (0.0%) |     139 / 218 |      137 / 216 |        1 / 4 |   4 / 50 |            12 / 40 |           80 / 141 |            99 / 158 |
| hold-home-card/menu       | main+tabs     |           – |           – |            – |                  – |        0/8 (0.0%) |       422 / ∞ |        323 / ∞ |       2 / 79 |   3 / 65 |            10 / 59 |         231 / 1266 |           132 / 970 |
| hold-home-card/menu       | main+home     |           – |           – |            – |                  – |       0/12 (0.0%) |     213 / 331 |      173 / 301 |        2 / 5 |   4 / 40 |            13 / 24 |           76 / 126 |           101 / 154 |
| hold-home-card/menu       | main+viewport |           – |           – |            – |                  – |       0/12 (0.0%) |     269 / 498 |      157 / 370 |       3 / 26 |   3 / 19 |            40 / 86 |           88 / 198 |           131 / 175 |
| hold-home-card/menu       | main+menus    |           – |           – |            – |                  – |       0/12 (0.0%) |     253 / 696 |     147 / 1000 |       5 / 42 |   5 / 18 |            33 / 50 |           91 / 161 |            92 / 182 |
| hold-library-row/menu     | 1.70.0-ti     |           – |           – |            – |                  – |                 – |     336 / 399 |      393 / 486 |       1 / 32 |   6 / 30 |             6 / 31 |          129 / 192 |           139 / 185 |
| hold-library-row/menu     | main          |           – |           – |            – |                  – |       0/12 (0.0%) |     250 / 412 |      361 / 593 |        1 / 3 |   8 / 34 |            11 / 46 |           91 / 176 |           115 / 197 |
| hold-library-row/menu     | main+tabs     |           – |           – |            – |                  – |        0/8 (0.0%) |       503 / ∞ |       1000 / ∞ |        1 / 7 |  8 / 265 |           30 / 147 |         159 / 1154 |           276 / 822 |
| hold-library-row/menu     | main+home     |           – |           – |            – |                  – |       0/12 (0.0%) |     306 / 823 |      325 / 855 |       1 / 15 |  17 / 44 |            14 / 34 |          108 / 275 |           117 / 272 |
| hold-library-row/menu     | main+viewport |           – |           – |            – |                  – |       0/12 (0.0%) |    289 / 1000 |     506 / 1000 |        1 / 4 |  10 / 27 |             6 / 68 |          120 / 259 |           158 / 187 |
| hold-library-row/menu     | main+menus    |           – |           – |            – |                  – |       0/12 (0.0%) |     181 / 503 |      275 / 416 |        2 / 6 |   8 / 36 |             7 / 41 |           97 / 148 |           149 / 188 |
| hold-playlist/menu        | 1.70.0-ti     |           – |           – |            – |                  – |                 – |     366 / 954 |     609 / 1100 |        1 / 5 |   9 / 24 |            12 / 60 |           95 / 240 |           124 / 218 |
| hold-playlist/menu        | main          |           – |           – |            – |                  – |       0/12 (0.0%) |    336 / 1100 |      272 / 706 |        3 / 7 |  13 / 53 |            8 / 100 |          182 / 317 |           146 / 254 |
| hold-playlist/menu        | main+tabs     |           – |           – |            – |                  – |        0/8 (0.0%) |      1600 / ∞ |    1600 / 4100 |       3 / 49 |   9 / 66 |           51 / 178 |          199 / 859 |           386 / 711 |
| hold-playlist/menu        | main+home     |           – |           – |            – |                  – |       0/12 (0.0%) |     370 / 577 |      371 / 692 |       2 / 61 |  15 / 42 |            12 / 41 |          105 / 162 |           115 / 200 |
| hold-playlist/menu        | main+viewport |           – |           – |            – |                  – |       0/12 (0.0%) |             – |              – |    132 / 497 |   3 / 71 |             9 / 33 |           90 / 188 |           194 / 452 |
| hold-playlist/menu        | main+menus    |           – |           – |            – |                  – |       0/12 (0.0%) |       499 / ∞ |        312 / ∞ |       4 / 48 |   8 / 59 |            18 / 46 |          118 / 189 |           149 / 220 |
| hold-song/menu            | 1.70.0-ti     |           – |           – |            – |                  – |                 – |      99 / 337 |      354 / 640 |        1 / 4 |   9 / 57 |            11 / 49 |           91 / 190 |           134 / 279 |
| hold-song/menu            | main          |           – |           – |            – |                  – |       0/12 (0.0%) |     130 / 254 |      232 / 605 |       2 / 47 |   8 / 55 |             7 / 39 |          116 / 160 |           158 / 263 |
| hold-song/menu            | main+tabs     |           – |           – |            – |                  – |        0/8 (0.0%) |       520 / ∞ |        700 / ∞ |        1 / 3 | 11 / 285 |           13 / 163 |          119 / 658 |          253 / 1168 |
| hold-song/menu            | main+home     |           – |           – |            – |                  – |       0/12 (0.0%) |     144 / 232 |      356 / 535 |        1 / 6 |  16 / 40 |            12 / 35 |           89 / 117 |           139 / 237 |
| hold-song/menu            | main+viewport |           – |           – |            – |                  – |       0/12 (0.0%) |     200 / 672 |     696 / 1200 |        1 / 4 |  14 / 77 |            12 / 54 |          135 / 224 |           161 / 270 |
| hold-song/menu            | main+menus    |           – |           – |            – |                  – |       0/12 (0.0%) |       231 / ∞ |        174 / ∞ |        1 / 7 |  15 / 35 |             9 / 40 |           81 / 209 |            92 / 208 |
| now-playing-skipped/close | 1.70.0-ti     |      15 / ∞ |     820 / ∞ |            – |                  – |                 – |             – |              – |        3 / ∞ |   12 / ∞ |             16 / ∞ |             45 / ∞ |             125 / ∞ |
| now-playing-skipped/close | main          |     15 / 36 |  867 / 1407 |            – |                  – |       0/12 (0.0%) |             – |              – |       3 / 27 |   1 / 51 |            10 / 54 |            44 / 92 |           120 / 251 |
| now-playing-skipped/close | main+tabs     |   108 / 179 |    3716 / ∞ |            – |                  – |        0/8 (0.0%) |             – |              – |        3 / ∞ |    7 / ∞ |             43 / ∞ |             96 / ∞ |             612 / ∞ |
| now-playing-skipped/close | main+home     |     18 / 34 |  889 / 1102 |            – |                  – |       0/12 (0.0%) |             – |              – |       6 / 27 |   0 / 38 |            23 / 34 |            46 / 79 |           115 / 239 |
| now-playing-skipped/close | main+viewport |     19 / 52 |  920 / 1317 |            – |                  – |       0/12 (0.0%) |             – |              – |       5 / 64 |   1 / 11 |            12 / 59 |            53 / 79 |           127 / 176 |
| now-playing-skipped/close | main+menus    |     13 / 17 |   849 / 957 |            – |                  – |       0/12 (0.0%) |             – |              – |        3 / 5 |   1 / 14 |            11 / 37 |            46 / 71 |            95 / 151 |
| now-playing-skipped/open  | 1.70.0-ti     |      47 / ∞ |       ∞ / ∞ |            – |                  – |                 – |             – |              – |        6 / ∞ |    2 / ∞ |             23 / ∞ |             50 / ∞ |             129 / ∞ |
| now-playing-skipped/open  | main          |    20 / 177 |       ∞ / ∞ |            – |                  – |       0/12 (0.0%) |             – |              – |       5 / 28 |  16 / 43 |            14 / 79 |            51 / 87 |           143 / 177 |
| now-playing-skipped/open  | main+tabs     |    61 / 522 |      70 / ∞ |            – |                  – |        0/8 (0.0%) |             – |              – |     11 / 157 |   1 / 52 |           90 / 290 |           92 / 328 |          427 / 1000 |
| now-playing-skipped/open  | main+home     |     25 / 67 |       ∞ / ∞ |            – |                  – |       0/12 (0.0%) |             – |              – |       2 / 21 |  19 / 57 |            16 / 47 |            44 / 66 |           128 / 202 |
| now-playing-skipped/open  | main+viewport |     18 / 47 |       ∞ / ∞ |            – |                  – |       0/12 (0.0%) |             – |              – |       6 / 22 |  18 / 73 |            21 / 65 |            48 / 94 |           136 / 225 |
| now-playing-skipped/open  | main+menus    |     18 / 35 |       ∞ / ∞ |            – |                  – |       0/12 (0.0%) |             – |              – |       7 / 37 |  16 / 50 |             9 / 51 |           56 / 102 |           116 / 141 |
| now-playing/close         | 1.70.0-ti     |     14 / 43 |  863 / 1756 |            – |                  – |                 – |             – |              – |       4 / 15 |  15 / 44 |            29 / 77 |           47 / 130 |           109 / 681 |
| now-playing/close         | main          |     15 / 75 |  982 / 1730 |            – |                  – |       0/12 (0.0%) |             – |              – |       2 / 29 |   1 / 15 |            12 / 63 |           54 / 136 |           104 / 234 |
| now-playing/close         | main+tabs     |    26 / 131 | 1111 / 1719 |            – |                  – |       0/11 (0.0%) |             – |              – |       5 / 43 |   2 / 60 |            50 / 93 |           99 / 190 |           150 / 584 |
| now-playing/close         | main+home     |     18 / 27 |  712 / 1247 |            – |                  – |        0/8 (0.0%) |             – |              – |       7 / 60 |   3 / 13 |             8 / 40 |            29 / 70 |            44 / 353 |
| now-playing/close         | main+viewport |     16 / 43 |  905 / 1444 |            – |                  – |       0/12 (0.0%) |             – |              – |        2 / 7 |    0 / 9 |           12 / 108 |           65 / 127 |           114 / 187 |
| now-playing/close         | main+menus    |     16 / 38 |   935 / 994 |            – |                  – |       0/12 (0.0%) |             – |              – |        2 / 4 |   0 / 23 |            17 / 47 |            50 / 81 |           104 / 187 |
| now-playing/open          | 1.70.0-ti     |    23 / 269 |       ∞ / ∞ |            – |                  – |                 – |             – |              – |       6 / 60 |    0 / 6 |            12 / 77 |           42 / 181 |           139 / 593 |
| now-playing/open          | main          |     19 / 43 |       ∞ / ∞ |            – |                  – |       0/12 (0.0%) |             – |              – |       4 / 34 |  13 / 88 |             7 / 43 |            51 / 90 |           104 / 138 |
| now-playing/open          | main+tabs     |    39 / 210 |       ∞ / ∞ |            – |                  – |       0/11 (0.0%) |             – |              – |       6 / 32 |  18 / 91 |           79 / 113 |           92 / 155 |           176 / 241 |
| now-playing/open          | main+home     |     18 / 78 |       ∞ / ∞ |            – |                  – |        0/8 (0.0%) |             – |              – |       6 / 48 |  13 / 95 |           20 / 124 |           31 / 173 |            76 / 233 |
| now-playing/open          | main+viewport |     22 / 82 |       ∞ / ∞ |            – |                  – |       0/12 (0.0%) |             – |              – |       6 / 30 |  13 / 25 |            28 / 63 |           51 / 107 |           116 / 164 |
| now-playing/open          | main+menus    |     19 / 86 |       ∞ / ∞ |            – |                  – |       0/12 (0.0%) |             – |              – |       7 / 13 |  13 / 41 |            15 / 89 |            50 / 78 |           119 / 234 |
| push-library/pop          | 1.70.0-ti     |     11 / 20 |    52 / 106 |            – |                  – |                 – |             – |              – |        1 / 4 |   4 / 10 |             3 / 29 |           58 / 106 |           143 / 201 |
| push-library/pop          | main          |     12 / 31 |    68 / 443 |            – |                  – |       0/12 (0.0%) |             – |              – |        1 / 4 |   6 / 68 |             4 / 50 |            57 / 93 |           125 / 219 |
| push-library/pop          | main+tabs     |    24 / 242 |    95 / 728 |            – |                  – |        0/8 (0.0%) |             – |              – |       5 / 37 | 35 / 141 |           80 / 327 |           93 / 205 |          161 / 1072 |
| push-library/pop          | main+home     |     22 / 68 |    78 / 248 |            – |                  – |       0/12 (0.0%) |             – |              – |       1 / 13 |  11 / 35 |            11 / 34 |            48 / 82 |           147 / 178 |
| push-library/pop          | main+viewport |     18 / 31 |    48 / 109 |            – |                  – |       0/12 (0.0%) |             – |              – |        1 / 5 |   8 / 54 |             6 / 42 |           48 / 121 |           118 / 264 |
| push-library/pop          | main+menus    |     15 / 22 |     78 / 87 |            – |                  – |       0/12 (0.0%) |             – |              – |        1 / 3 |  10 / 50 |             7 / 27 |            40 / 93 |           125 / 220 |
| push-library/push         | 1.70.0-ti     |     24 / 45 |   267 / 565 |            – |                  – |                 – |             – |              – |        2 / 6 |  32 / 99 |             9 / 60 |           69 / 140 |           148 / 229 |
| push-library/push         | main          |    17 / 119 |   322 / 609 |            – |                  – |       0/12 (0.0%) |             – |              – |       1 / 21 |  23 / 83 |           33 / 107 |            55 / 95 |           136 / 411 |
| push-library/push         | main+tabs     |    22 / 279 |  311 / 1230 |            – |                  – |        0/8 (0.0%) |             – |              – |        1 / 5 | 98 / 525 |           41 / 425 |          104 / 278 |           174 / 441 |
| push-library/push         | main+home     |     20 / 56 |   374 / 588 |            – |                  – |       0/12 (0.0%) |             – |              – |       2 / 37 |  33 / 66 |            17 / 53 |           62 / 219 |           142 / 187 |
| push-library/push         | main+viewport |     28 / 93 |   314 / 529 |            – |                  – |       0/12 (0.0%) |             – |              – |       2 / 30 |  22 / 55 |            15 / 47 |           52 / 103 |           147 / 274 |
| push-library/push         | main+menus    |     20 / 30 |   432 / 599 |            – |                  – |       0/12 (0.0%) |             – |              – |       5 / 28 |  27 / 57 |            19 / 46 |            50 / 73 |           149 / 229 |
| queue/close               | 1.70.0-ti     |     15 / 21 |           – |            – |                  – |                 – |             – |              – |        1 / 4 |    0 / 0 |             7 / 32 |            48 / 98 |           114 / 151 |
| queue/close               | main          |     16 / 24 |           – |            – |                  – |                 – |             – |              – |        1 / 3 |    0 / 3 |             5 / 32 |            32 / 41 |           125 / 147 |
| queue/close               | main+tabs     |   107 / 192 |           – |            – |                  – |                 – |             – |              – |        1 / 3 |    0 / 2 |           26 / 140 |           43 / 118 |           249 / 465 |
| queue/close               | main+home     |     21 / 23 |           – |            – |                  – |                 – |             – |              – |       1 / 68 |    0 / 2 |            18 / 30 |            36 / 56 |           133 / 175 |
| queue/close               | main+viewport |     16 / 29 |           – |            – |                  – |                 – |             – |              – |       2 / 35 |    0 / 1 |            14 / 54 |           53 / 119 |           127 / 210 |
| queue/close               | main+menus    |     13 / 23 |           – |            – |                  – |                 – |             – |              – |       1 / 14 |    0 / 1 |             7 / 41 |            39 / 63 |           129 / 154 |
| queue/open                | 1.70.0-ti     |     11 / 24 |    66 / 149 |            – |                  – |                 – |             – |              – |        1 / 9 |   7 / 14 |            11 / 49 |            43 / 66 |           122 / 154 |
| queue/open                | main          |    79 / 227 |      5 / 52 |            – |                  – |       0/12 (0.0%) |             – |              – |       1 / 43 |  15 / 80 |             5 / 26 |            37 / 60 |           135 / 166 |
| queue/open                | main+tabs     |   245 / 410 |     119 / ∞ |            – |                  – |        0/8 (0.0%) |             – |              – |       2 / 88 | 10 / 126 |           22 / 120 |           88 / 327 |           445 / 728 |
| queue/open                | main+home     |    90 / 207 |    17 / 311 |            – |                  – |       0/12 (0.0%) |             – |              – |       4 / 30 |  11 / 20 |            10 / 43 |            42 / 98 |           118 / 144 |
| queue/open                | main+viewport |    62 / 268 |    57 / 535 |            – |                  – |       0/12 (0.0%) |             – |              – |       3 / 13 |   7 / 46 |             6 / 63 |           53 / 107 |           135 / 179 |
| queue/open                | main+menus    |   123 / 226 |    10 / 189 |            – |                  – |       0/12 (0.0%) |             – |              – |       2 / 17 |   9 / 72 |            10 / 45 |            41 / 76 |           135 / 163 |
| scroll-songs/fling-down   | 1.70.0-ti     |     13 / 23 |           – |            – |                  – |                 – |             – |              – |       3 / 29 |   4 / 74 |            10 / 46 |            49 / 90 |            80 / 120 |
| scroll-songs/fling-down   | main          |      19 / ∞ |           – |            – |                  – |                 – |             – |              – |        2 / ∞ |   17 / ∞ |             14 / ∞ |             48 / ∞ |              68 / ∞ |
| scroll-songs/fling-down   | main+tabs     |    20 / 461 |           – |            – |                  – |                 – |             – |              – |       1 / 88 | 10 / 306 |            31 / 76 |          111 / 437 |           147 / 777 |
| scroll-songs/fling-down   | main+home     |     13 / 24 |           – |            – |                  – |                 – |             – |              – |       5 / 31 |   8 / 39 |             8 / 54 |           52 / 171 |            89 / 144 |
| scroll-songs/fling-down   | main+viewport |     18 / 28 |           – |            – |                  – |                 – |             – |              – |      1 / 101 |   4 / 49 |             7 / 52 |           66 / 121 |           127 / 202 |
| scroll-songs/fling-down   | main+menus    |     19 / 30 |           – |            – |                  – |                 – |             – |              – |       2 / 45 |  26 / 84 |            20 / 30 |            54 / 84 | 106 / 1297034255489 |
| scroll-songs/fling-up     | 1.70.0-ti     |     10 / 32 |           – |            – |                  – |                 – |             – |              – |        0 / 8 |   3 / 52 |             9 / 37 |           79 / 125 |           104 / 162 |
| scroll-songs/fling-up     | main          |      19 / ∞ |           – |            – |                  – |                 – |             – |              – |       10 / ∞ |   53 / ∞ |             62 / ∞ |             66 / ∞ |             164 / ∞ |
| scroll-songs/fling-up     | main+tabs     |   21 / 4185 |           – |            – |                  – |                 – |             – |              – |       2 / 37 | 34 / 489 |            7 / 150 |           84 / 535 |           145 / 867 |
| scroll-songs/fling-up     | main+home     |     19 / 35 |           – |            – |                  – |                 – |             – |              – |       6 / 50 |   3 / 42 |             9 / 56 |            52 / 91 |            85 / 132 |
| scroll-songs/fling-up     | main+viewport |     14 / 20 |           – |            – |                  – |                 – |             – |              – |        1 / 8 |   5 / 63 |             9 / 52 |           47 / 156 |            86 / 202 |
| scroll-songs/fling-up     | main+menus    |     14 / 69 |           – |            – |                  – |                 – |             – |              – |       2 / 57 | 50 / 192 |           49 / 139 |           70 / 281 |           117 / 228 |
| search-typing/type        | 1.70.0-ti     |           – |           – |            – |                  – |                 – |             – |              – |       3 / 22 | 14 / 108 |             4 / 70 |           12 / 217 |            36 / 367 |
| search-typing/type        | main          |           – |           – |            – |                  – |                 – |             – |              – |        5 / ∞ |   18 / ∞ |             71 / ∞ |             84 / ∞ |             176 / ∞ |
| search-typing/type        | main+tabs     |           – |    1933 / ∞ |            – |                  – |                 – |             – |              – |      5 / 162 | 49 / 874 |          103 / 207 |          178 / 429 |          345 / 1016 |
| search-typing/type        | main+home     |           – |       ∞ / ∞ |            – |                  – |                 – |             – |              – |       5 / 13 |  12 / 43 |             4 / 25 |           76 / 156 |           184 / 273 |
| search-typing/type        | main+viewport |           – |       ∞ / ∞ |            – |                  – |                 – |             – |              – |       5 / 14 | 15 / 142 |             7 / 76 |           74 / 239 |           211 / 312 |
| search-typing/type        | main+menus    |           – |    1622 / ∞ |            – |                  – |                 – |             – |              – |       4 / 55 | 12 / 139 |            16 / 76 |           89 / 142 |           181 / 329 |
| startup/cold              | 1.70.0-ti     |           – |           – |            – |                  – |                 – |             – |              – |     15 / 129 |  45 / 91 |           43 / 350 |        1313 / 3148 |           207 / 313 |
| startup/cold              | main          |           – |           – |            – |                  – |                 – |             – |              – |      16 / 55 | 54 / 148 | 61 / 1015295380117 |  1638 / 1125917087 |    213 / 5629585435 |
| startup/cold              | main+tabs     |           – |           – |            – |                  – |                 – |             – |              – |    128 / 279 | 53 / 115 |            13 / 99 |        1224 / 4172 |           243 / 344 |
| startup/cold              | main+home     |           – |           – |            – |                  – |                 – |             – |              – |       79 / ∞ |   25 / ∞ |            261 / ∞ |           2190 / ∞ |             230 / ∞ |
| startup/cold              | main+viewport |           – |           – |            – |                  – |                 – |             – |              – |     17 / 204 |  50 / 99 |           21 / 126 |        1618 / 4692 |            92 / 225 |
| startup/cold              | main+menus    |           – |           – |            – |                  – |                 – |             – |              – |     59 / 256 |  36 / 60 |  159 / 72057286999 |   1849 / 846825817 |      156 / 25934268 |
| tab-first/first           | 1.70.0-ti     |     19 / 42 |    68 / 127 |            – |                  – |                 – |             – |              – |       1 / 23 |   1 / 17 |             9 / 14 |           64 / 118 |           131 / 189 |
| tab-first/first           | main          |     21 / 40 |    79 / 396 |            – |                  – |       0/18 (0.0%) |             – |              – |        1 / 6 |  10 / 88 |            10 / 46 |           67 / 121 |           118 / 217 |
| tab-first/first           | main+tabs     |    66 / 468 |   324 / 769 |            – |                  – |       0/18 (0.0%) |             – |              – |        1 / 7 |   7 / 73 |           18 / 112 |           86 / 218 |           152 / 324 |
| tab-first/first           | main+home     |      47 / ∞ |     361 / ∞ |            – |                  – |       0/18 (0.0%) |             – |              – |        8 / ∞ |   20 / ∞ |             28 / ∞ |            113 / ∞ |             151 / ∞ |
| tab-first/first           | main+viewport |     21 / 55 |    96 / 289 |            – |                  – |       0/18 (0.0%) |             – |              – |        1 / 4 |   3 / 19 |             6 / 21 |           84 / 177 |           101 / 212 |
| tab-first/first           | main+menus    |     16 / 31 |    82 / 107 |            – |                  – |       0/18 (0.0%) |             – |              – |        1 / 5 |   6 / 14 |             5 / 18 |           67 / 105 |           115 / 163 |
| tab-switch/tab            | 1.70.0-ti     |     14 / 24 |      89 / ∞ |            – |                  – |                 – |             – |              – |       1 / 24 |   7 / 47 |             8 / 50 |            48 / 79 |            98 / 168 |
| tab-switch/tab            | main          |     12 / 19 |     103 / ∞ |            – |                  – |       0/30 (0.0%) |             – |              – |        1 / 2 |   9 / 49 |             8 / 72 |            50 / 92 |           103 / 145 |
| tab-switch/tab            | main+tabs     |     25 / 94 |     269 / ∞ |            – |                  – |       0/30 (0.0%) |             – |              – |       1 / 14 | 30 / 211 |            23 / 88 |           73 / 151 |           105 / 174 |
| tab-switch/tab            | main+home     |     17 / 38 |     130 / ∞ |            – |                  – |       0/30 (0.0%) |             – |              – |       1 / 16 |  16 / 84 |            13 / 43 |            45 / 70 |           108 / 148 |
| tab-switch/tab            | main+viewport |     16 / 35 |      92 / ∞ |            – |                  – |       0/30 (0.0%) |             – |              – |        1 / 6 |   2 / 45 |             5 / 36 |           41 / 105 |            94 / 211 |
| tab-switch/tab            | main+menus    |     14 / 21 |     108 / ∞ |            – |                  – |       0/30 (0.0%) |             – |              – |        1 / 6 |  15 / 34 |            11 / 44 |            42 / 64 |            80 / 158 |

Scans (the app log's "Scan done" lines):

| Fixture, condition | Scan                      | Arm           |   n | Files read (max) | p50 s |  Range s | p90 s | Round p50s s   | Saves p50 s |
| ------------------ | ------------------------- | ------------- | --: | ---------------: | ----: | -------: | ----: | -------------- | ----------: |
| reference, quiet   | incremental, nothing read | 1.70.0-ti     |  31 |                0 |   4.9 | 2.6–49.2 |   8.9 | 4.6, 4.3, 6.8  |         0.0 |
| reference, quiet   | incremental, nothing read | main          |  34 |                0 |   3.5 | 2.6–65.1 |   9.4 | 3.2, 3.3, 6.2  |         0.0 |
| reference, quiet   | incremental, nothing read | main+tabs     |  12 |                0 |   6.8 |  3.3–8.8 |   8.3 | 4.0, 7.0       |         0.0 |
| reference, quiet   | incremental, nothing read | main+home     |  30 |                0 |   4.7 | 2.7–11.1 |  10.0 | 5.5, 4.7, 3.8  |         0.0 |
| reference, quiet   | incremental, nothing read | main+viewport |  32 |                0 |   3.8 | 2.7–27.3 |  16.0 | 3.9, 2.9, 11.8 |         0.0 |
| reference, quiet   | incremental, nothing read | main+menus    |  33 |                0 |   4.3 | 2.7–10.0 |   8.2 | 3.5, 5.0, 3.0  |         0.0 |

#### 10,000 songs, quiet

| Action                  | Arm      | Source      |   n | Coverage |  p50 |    Range |  p90 |  p99 | Round p50s       | Missed deadlines | JS blocks > 50 ms | Peak PSS | p90 ≤ 2 frames | p99 ≤ 50 ms | < 1% missed |
| ----------------------- | -------- | ----------- | --: | -------: | ---: | -------: | ---: | ---: | ---------------- | ---------------: | ----------------: | -------: | -------------- | ----------- | ----------- |
| hold-library-row/menu   | main     | menu        |  12 |     100% |  528 | 132–1100 |  765 | 1100 | 389, 579, 448    |    100.0% of 158 |   197 (≤ 1600 ms) |   447 MB | FAIL           | FAIL        | FAIL        |
| hold-library-row/menu   | main+all | menu        |  12 |     100% |  469 | 234–1100 | 1000 | 1100 | 705, 469, 330    |    100.0% of 147 |   184 (≤ 1700 ms) |   404 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu          | main     | menu        |  12 |     100% |  556 |  292–820 |  760 |  820 | 455, 420, 672    |    100.0% of 155 |   161 (≤ 1800 ms) |   445 MB | FAIL           | FAIL        | FAIL        |
| hold-song/menu          | main+all | none        |  12 |       0% |    – |        – |    – |    – | –                |      98.8% of 81 |   127 (≤ 1500 ms) |   413 MB | –              | –           | FAIL        |
| push-tracklist/pop      | main     | response    |  12 |     100% |  104 |   61–136 |  127 |  136 | 81, 114, 101     |     99.4% of 171 |   222 (≤ 1400 ms) |   491 MB | FAIL           | FAIL        | FAIL        |
| push-tracklist/pop      | main+all | response    |  12 |     100% |   97 |   64–153 |  148 |  153 | 97, 113, 80      |     98.8% of 161 |   239 (≤ 1400 ms) |   463 MB | FAIL           | FAIL        | FAIL        |
| push-tracklist/push     | main     | none        |  12 |       0% |    – |        – |    – |    – | –                |    100.0% of 197 |   222 (≤ 1400 ms) |   491 MB | –              | –           | FAIL        |
| push-tracklist/push     | main+all | none        |  12 |       0% |    – |        – |    – |    – | –                |    100.0% of 178 |   239 (≤ 1400 ms) |   463 MB | –              | –           | FAIL        |
| scroll-songs/fling-down | main     | none        |  12 |       0% |    – |        – |    – |    – | –                |    100.0% of 191 |   199 (≤ 1000 ms) |   453 MB | –              | –           | FAIL        |
| scroll-songs/fling-down | main+all | none        |  12 |       0% |    – |        – |    – |    – | –                |     99.2% of 239 |   213 (≤ 1700 ms) |   471 MB | –              | –           | FAIL        |
| scroll-songs/fling-up   | main     | none        |  12 |       0% |    – |        – |    – |    – | –                |     99.6% of 232 |   199 (≤ 1000 ms) |   453 MB | –              | –           | FAIL        |
| scroll-songs/fling-up   | main+all | none        |  12 |       0% |    – |        – |    – |    – | –                |    100.0% of 237 |   213 (≤ 1700 ms) |   471 MB | –              | –           | FAIL        |
| search-typing/type      | main     | response    |  12 |     100% | 1175 | 814–1629 | 1520 | 1629 | 1155, 1175, 1349 |     99.5% of 215 |   291 (≤ 1800 ms) |   418 MB | FAIL           | FAIL        | FAIL        |
| search-typing/type      | main+all | response    |  12 |      92% | 1146 |    890–∞ | 1759 |    ∞ | 1140, 1123, 1146 |    100.0% of 206 |   251 (≤ 1500 ms) |   407 MB | FAIL           | FAIL        | FAIL        |
| startup/cold            | main     | homeContent |   9 |      78% | 5169 |   2361–∞ |    ∞ |    ∞ | 5169, 2816, ∞    |     100.0% of 48 |   111 (≤ 1600 ms) |   308 MB | FAIL           | FAIL        | FAIL        |
| startup/cold            | main+all | homeContent |   9 |      89% | 4644 |   2954–∞ |    ∞ |    ∞ | 3401, 4644, 5011 |     100.0% of 57 |   120 (≤ 2100 ms) |   311 MB | FAIL           | FAIL        | FAIL        |

Where the time went (p50 / p90 ms; frame parts: each attempt's slowest frame):

| Action                  | Arm      | Input delay |  Processing | Presentation | Verified presented | Verified coverage | Menu JS frame | Menu on screen | UI traversal |   UI draw | RenderThread sync | RenderThread issue |       GPU |
| ----------------------- | -------- | ----------: | ----------: | -----------: | -----------------: | ----------------: | ------------: | -------------: | -----------: | --------: | ----------------: | -----------------: | --------: |
| hold-library-row/menu   | main     |           – |           – |            – |                  – |       0/12 (0.0%) |     424 / 534 |      528 / 765 |        1 / 7 |   9 / 113 |           14 / 45 |          127 / 193 | 167 / 353 |
| hold-library-row/menu   | main+all |           – |           – |            – |                  – |       0/12 (0.0%) |     398 / 693 |     469 / 1000 |       2 / 31 |    7 / 49 |           36 / 69 |          159 / 226 | 161 / 221 |
| hold-song/menu          | main     |           – |           – |            – |                  – |       0/12 (0.0%) |     248 / 389 |      556 / 760 |        1 / 5 |   11 / 47 |           20 / 57 |          139 / 245 | 194 / 285 |
| hold-song/menu          | main+all |           – |           – |            – |                  – |       0/12 (0.0%) |             – |              – |       2 / 13 |     5 / 9 |           13 / 42 |           64 / 294 |  89 / 115 |
| push-tracklist/pop      | main     |     19 / 40 |    75 / 106 |            – |                  – |       0/12 (0.0%) |             – |              – |        0 / 1 |    9 / 42 |            6 / 30 |           55 / 145 | 164 / 185 |
| push-tracklist/pop      | main+all |     19 / 37 |    79 / 102 |            – |                  – |       0/12 (0.0%) |             – |              – |       1 / 13 |   23 / 71 |           10 / 49 |           64 / 104 | 172 / 201 |
| push-tracklist/push     | main     |     22 / 81 |           – |            – |                  – |                 – |             – |              – |        1 / 5 |  89 / 153 |          40 / 145 |           84 / 163 | 174 / 201 |
| push-tracklist/push     | main+all |     20 / 53 |           – |            – |                  – |                 – |             – |              – |        1 / 1 | 122 / 190 |           53 / 76 |            72 / 92 | 171 / 216 |
| scroll-songs/fling-down | main     |     17 / 35 |           – |            – |                  – |                 – |             – |              – |        0 / 7 |     2 / 9 |            7 / 33 |           71 / 120 | 124 / 157 |
| scroll-songs/fling-down | main+all |     12 / 28 |           – |            – |                  – |                 – |             – |              – |        1 / 1 |   43 / 77 |          34 / 110 |           95 / 147 | 109 / 194 |
| scroll-songs/fling-up   | main     |     14 / 22 |           – |            – |                  – |                 – |             – |              – |        1 / 1 |    7 / 66 |           22 / 49 |           80 / 120 | 124 / 180 |
| scroll-songs/fling-up   | main+all |     13 / 24 |           – |            – |                  – |                 – |             – |              – |       1 / 10 |   38 / 65 |           31 / 87 |           78 / 101 | 110 / 154 |
| search-typing/type      | main     |           – | 1175 / 1520 |            – |                  – |                 – |             – |              – |       3 / 28 |    1 / 63 |            7 / 38 |          108 / 159 | 208 / 318 |
| search-typing/type      | main+all |           – | 1146 / 1759 |            – |                  – |                 – |             – |              – |       5 / 75 |   18 / 67 |          54 / 102 |          132 / 195 | 162 / 273 |
| startup/cold            | main     |           – |           – |            – |                  – |                 – |             – |              – |     57 / 165 |  74 / 232 |          83 / 290 |        2386 / 3881 | 231 / 293 |
| startup/cold            | main+all |           – |           – |            – |                  – |                 – |             – |              – |     68 / 295 |   32 / 81 |         111 / 405 |        1976 / 3111 | 219 / 308 |

Scans (the app log's "Scan done" lines):

| Fixture, condition | Scan                      | Arm      |   n | Files read (max) | p50 s |  Range s | p90 s | Round p50s s | Saves p50 s |
| ------------------ | ------------------------- | -------- | --: | ---------------: | ----: | -------: | ----: | ------------ | ----------: |
| 10k, quiet         | incremental, nothing read | main     |   4 |                0 |   8.6 | 4.3–19.9 |  19.9 | 4.3, 8.6     |         0.0 |
| 10k, quiet         | incremental, nothing read | main+all |   6 |                0 |   6.8 | 5.7–16.6 |  16.6 | 6.8, 7.3     |         0.0 |

## What the baseline taught

The first attempt at round three on 1.70.0-ti ran during high host activity. Android recorded
an input dispatch ANR at 18:31:43 UTC on 15 December during the Home card hold. The launcher
replaced Wave and the runner skipped the remaining holds despite returning exit code zero.
The playlist hold then failed to find the Playlists tab. The harness archived this attempt
under `discarded/reference-quiet/1.70.0-ti-r3-attempt1` and restarted the entire arm.
Count this as a failed session even if its replacement succeeds. It cannot establish whether
the integration build has the same problem.

The reference data includes missing presentations and restarts. A successful process exit alone
does not establish that Android presented the requested screen. Preserve failed attempts in the
denominator and check the presented content against the trace before interpreting a gain.
The switches here compare variants built from 5df930132. They cannot isolate subsequent changes
to Library, Related, Search or release-date reads.

The three paired rounds show run-to-run spread wider than most gaps between arms. A
follow-up that claims a gain needs its own paired rounds against this control, and the gain must
fall outside the control's round range. Two native paths log no mark the harness reads: the
native Playlists viewport's menu (`main+viewport`, Playlists hold) and the native menu sheet on
the Songs list (`main+all`, song hold). The tracklist push has no response mark on either
build. Until #2254 traces or marks them, those actions can't be kept or reverted on latency.

## KEEP or REVERT

Compare each isolated change with its control on the same fixture and workload for at least three
paired rounds. Use each control's minimum and maximum round medians as the observed baseline
range. Report the paired differences and the pooled nearest-rank tails alongside that range.
Revert a change whose gain stays inside run-to-run variation or that regresses memory, scan speed
or smoothness. A missing comparison remains pending and blocks promotion.

## Field

Pending per-device ti logs.
