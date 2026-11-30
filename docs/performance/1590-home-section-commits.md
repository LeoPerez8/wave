# #1590 A return to Home commits only the sections that changed

Ticket #1590, part of spec #1577 (navigation family, integration branch
`feat/1599-navigation-from-lift`). Branch `feat/1590-home-section-commits`.

**All numbers below are emulator results** (the weak-phone emulator profile). No Xiaomi or
S24+ run was made: **the Xiaomi criterion is unverified.**

## What changed

- Each part of Home that draws tiles reports them to Home's selection with **one** layout effect
  (`useHomeTiles`), run again only when the part draws other tiles or Home is shown again. Before,
  each part had two: one without a dependency list that computed a key for every item on every
  commit, and one that kept the part's tiles.
- Reporting computes no key. Core's `shownTiles` (`packages/core/src/shownTiles.ts`) keeps each
  part's last-drawn items and computes keys only when a selection reads them (Select All, the
  actions, a lookup). A checked tile that leaves Home stays checked as last seen, as before.
- Each section already takes only its own slice of Home's content: `HomeSection`'s memo compares
  the values that section reads (`sameHomeSection`), so a play renders only the sections it
  changed. This ticket didn't need to change that.

## How it was measured

- **Emulator.** AVD `wave-marquee`, weak profile: 2 cores, `swiftshader_indirect`, 4096 MB,
  read-only boot, `emulator-5590`. Each session (boot, seed, rounds, shutdown) ran inside
  `~/.wave/weak-slot.sh`, so the instance had two host CPUs of its own (slot 2, CPUs 6 and 8).
  The host was short of memory (other sessions' emulators), so in the guest, error and ANR dialogs
  were hidden and Messages, Gmail, Play Store, YouTube, Photos, Maps, Chrome, the Google app and
  Digital Wellbeing were turned off.
- **Data.** `scripts/perf/seed.ts`: 3000 songs, 60 playlists (26,700 entries), 12,000 plays. Wave
  was started twice after seeding before the database and key-value store were saved. Each round
  restored both, set the effects verdict to `simple`, then waited 60 s after launch.
- **Scenario.** `scripts/perf/perf.ts run --scenario tab-switch --iterations 2 --launch-settle 15000`
  (Home, Library, Playlists in turn). The numbers pool two rounds per build, interleaved
  (before, after, 0.93.0, 0.93.0, after, before), so drift on the host falls on every build.
- **Builds.** Both are perf builds with React's profiler (`EXPO_PUBLIC_WAVE_PERF=1`,
  `EXPO_PUBLIC_WAVE_PERF_PROFILER=1`), with their JS repacked onto the kept x86_64 release APK (built by #1423).
  - **before:** `0453fa693`, the counter and span marks alone, on `e412fc437`. That is `main` at
    1.0.0-ti, and it carries no #1580 or #1582.
  - **after:** `2ce4497f6`, this change, on the same base. The branch was later rebased onto
    `140fefc89` as `e896766b1` and `d1c8b8a33`, with the same JS change.
  - **0.93.0:** the release APK #1574 used.
- **Counters.** `homeTiles.layoutEffect` counts `useHomeTiles` effect runs. A `RenderCost` span
  marked `shown again` times a commit that only re-ran layout effects under a frozen subtree shown
  again, with no render.

## Render versus commit on a return to Home

The spans on a return to Home in the after build, as medians:

- (tabs) 563 ms, tab:index 559, HomeScreen 557, HomeContent 556, HomeSections 555.

That is one commit seen five times. Home's sections don't render on a return: each reports only a
`shown again` span. So the time goes to the commit, and within it to the layout effects React
re-runs in every section's subtree.

| Section's "shown again" (median ms) |     before |     after |
| ----------------------------------- | ---------: | --------: |
| Favorites                           |         42 |        63 |
| Most played                         |         28 |        54 |
| Recently added                      |         26 |        39 |
| In your orbit                       |         21 |        27 |
| Discover                            |         39 |         5 |
| New releases                        |         14 |        16 |
| Sum over sections (median / p90)    | 363 / 1098 | 393 / 961 |

| Per return to Home                        |  before |   after |
| ----------------------------------------- | ------: | ------: |
| `useHomeTiles` effect runs (median / max) | 36 / 90 | 17 / 44 |

The change halves the tile effects a return runs again, and none of them computes a key now. The
commit didn't get measurably shorter. The tile effects weren't what makes it long: the largest
reveals are the song-row lists (Most played, Favorites), whose rows each carry a swipe gesture and
an animated style.

### Experiment: Home's rows without recycling (not kept)

Home's cover rows became recycled Legend Lists in #1556, after 0.93.0, and that was never
measured. To check whether they are what keeps the commit above 0.93.0's, the branch head was
built twice on the navigation base: as is (after-nav), and with `CoverRow recycled` drawn as the
staged `ScrollView` it replaced (exp-staged). The two were measured in one session, interleaved.

| Build      | To  |   n | First frame |     Commit |     Layout | Longest task |
| ---------- | --- | --: | ----------: | ---------: | ---------: | -----------: |
| after-nav  | /   |   5 |   164 / 385 |  578 / 846 |  657 / 897 |    615 / 920 |
| exp-staged | /   |   7 |  233 / 1243 | 713 / 2246 | 798 / 2354 |   589 / 1769 |

Without recycling it isn't faster, so #1556 stays as it is.

## Before, after and 0.93.0

Each cell is median / p90 in ms. Commit and layout are the `tab.commit` and `tab.layout` phases,
timed from the touch.

| Build  | To         |   n | First frame |      Settle |     Commit |     Layout | Longest task | Frames missed |
| ------ | ---------- | --: | ----------: | ----------: | ---------: | ---------: | -----------: | ------------: |
| before | /          |  11 |  169 / 1912 |   (invalid) | 674 / 1923 | 735 / 1990 |   693 / 1416 |            14 |
| after  | /          |  12 |   243 / 802 |  811 / 2462 | 851 / 1982 | 912 / 2234 |   767 / 1444 |             7 |
| 0.93.0 | /          |  12 |  932 / 2074 | 1218 / 2727 | 336 / 2374 | 513 / 2586 |   486 / 1017 |             6 |
| before | /library   |  11 |  288 / 1531 |  821 / 2882 |  334 / 702 | 641 / 1181 |    526 / 967 |             7 |
| after  | /library   |  11 |   224 / 737 |  552 / 1407 |  383 / 811 | 476 / 1493 |    405 / 722 |            12 |
| 0.93.0 | /library   |  12 |  464 / 1713 | 1184 / 2681 |  384 / 916 |  447 / 968 |   233 / 1077 |             6 |
| before | /playlists |  12 |  393 / 1662 |  635 / 2142 | 419 / 1600 | 430 / 1950 |   378 / 1077 |             4 |
| after  | /playlists |  11 |  534 / 1587 |  973 / 2052 | 425 / 1210 | 552 / 1376 |   319 / 1068 |             8 |
| 0.93.0 | /playlists |  10 |  613 / 1096 |   (invalid) |  322 / 638 | 360 / 1107 |    218 / 315 |             6 |

"(invalid)": the runner gave a negative settle median for that build and step.

The app log's lines for the same returns to Home (median / p90, or max):

| Build  | "Tab to / missed … (JS)" longest gap | "Slow tab to /" longest JS block |
| ------ | -----------------------------------: | -------------------------------: |
| before |                           693 / 6400 |                    578 (max 693) |
| after  |                           707 / 2200 |                    594 (max 873) |
| 0.93.0 |                           512 / 2500 |                    234 (max 956) |

## Steps slower than 0.93.0

**Some steps are slower than 0.93.0 on the weak emulator, before this change and after it:**

- **Return to Home.** The commit (851 vs 336 ms median), layout (912 vs 513), longest task (767 vs 486) and the log's longest JS block (594 vs 234).
- **To Library.** The longest task (405 vs 233).
- **To Playlists.** The commit (425 vs 322), layout (552 vs 360) and longest task (319 vs 218).

The first frame on screen is sooner than 0.93.0 on every step, and settle is sooner where it was
measured.

This change didn't cause these gaps: "before" shows them too. It doesn't close them either. The
noise is large (p90 often three times the median), and before against after is within it on every
step. By the repo's rule, a change that touches how Home renders merges only when no step is slower
than 0.93.0. That is the owner's call.

The next step is a Hermes CPU profile of one return to Home. It would show which effects make up
the ~550 ms commit, most likely the song rows' gestures and animated styles re-attaching on reveal.
That would go to a follow-up of #1574, not this ticket.

## Criteria

| Criterion                                                                       | State                                                                                                                                    |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Render vs commit and effects re-run per return, in this note before the changes | Done, above. The "before" build is the counters alone.                                                                                   |
| Selection (Select All, actions) works across Home as before                     | Tests: `apps/mobile/src/selection/useHomeSelection.test.ts` (10 pass) and Core's `shownTiles` (6 pass). Not checked by hand on a device. |
| Xiaomi: the "Slow tab to /" JS span falls toward 110–180 ms                     | **Unverified**: no Xiaomi run. On the emulator the longest JS block didn't move (578 → 594 ms median).                                   |
| Weak emulator against 0.93.0 and the base, no step slower than 0.93.0           | Measured. **Not met**: see "Steps slower than 0.93.0". The gaps predate this change.                                                     |
| Decision logic in `packages/core`, tested through its public API                | Done: `shownTiles`, `node:test`.                                                                                                         |
