# Fast-profile A/B and crash checks: main vs the #2245 integration (#2254)

Emulator results. The fast profile is the ruler, per the owner's decision: frame work per
interaction as a % change, with spread and significance (`perf.ts ab`, #2258). Earlier
weak-profile numbers (`2246-native-switch-baseline.md`) are diagnostics only. Field logs after the
`ti` release are the final word.

## A/B on `07f4f5ba5`, 17 December 2026

A is `main` `c53cf0140`, B the integration `07f4f5ba5` (arms in the table under "Earlier arms
and device"). Fast profile, `emulator-5562` alone, the reference fixture restored from
`wave-ref-pristine.tar` before each group, 6 ABBA rounds, `--launch-settle 15000`. Hidden tabs:
A logs `detach,display-none,thaw,retain=5` (no phone-effects verdict measured into this data
yet), B `attach,keep-layout,ui-switch,retain=5`. The host was quiet for every counted round.
Three earlier starts were thrown away and kept under `C:/w/apk-2254/ab/` with an `-aborted`
suffix: a probe MP3 set off a rescan, games used the host's CPU, and a game used its GPU
(`hostLoad.ts` doesn't see GPU use). A fourth start was lost to an emulator restart.

Cells are median (middle half, n); a call needs p < 0.05, at least 1 ms and at least 5%.
Work is CPU time in ms from the tap to the end of the step's window.

| Interaction                | Metric                    |        A: main | B: integration |        Change |           p | Call     |
| -------------------------- | ------------------------- | -------------: | -------------: | ------------: | ----------: | -------- |
| push-playlist push         | Tap to first frame (ms)   |           48.8 |  87.9 (84–103) |          +80% |           0 | B slower |
| push-playlist push         | UI thread frame work      |           27.2 |           59.8 |         +120% |           0 | B slower |
| push-playlist push         | RenderThread frame work   |          257.3 |          589.4 |         +129% |           0 | B slower |
| push-playlist pop          | Tap to first frame (ms)   |           42.9 |           42.6 |         −0.7% |        0.79 | no diff. |
| push-playlist pop          | UI / RenderThread work    |     10.1 / 147 |     29 / 451.2 | +187% / +207% |           0 | B slower |
| scroll-playlist fling-up   | UI thread frame work      |          142.5 |           75.6 |          −47% |           0 | B faster |
| scroll-playlist fling-up   | RenderThread frame work   |         1421.5 |         1318.4 |         −7.3% |        0.12 | no diff. |
| scroll-playlist fling-up   | Process CPU               |          965.9 |          399.5 |          −59% |           0 | B faster |
| scroll-playlist fling-down | UI thread frame work      |          146.6 |           67.8 |          −54% |           0 | B faster |
| scroll-playlist fling-down | RenderThread frame work   |         1663.9 |         1346.8 |          −19% |           0 | B faster |
| hold-home-card menu        | Tap to first frame (ms)   |           82.4 |           67.9 |          −18% |        0.18 | no diff. |
| hold-home-card menu        | JS thread CPU             |              0 |           60.6 |      +60.6 ms |       0.005 | B slower |
| scroll-home fling-up       | UI / RenderThread work    | 116.1 / 1811.1 | 110.8 / 1770.5 | −4.6% / −2.2% | 0.86 / 0.98 | no diff. |
| scroll-home fling-up       | Process CPU               |         1117.9 |          999.6 |          −11% |       0.049 | B faster |
| scroll-home fling-down     | UI / RenderThread work    | 118.4 / 1800.1 | 114.4 / 1890.9 |   −3.4% / +5% | 0.38 / 0.63 | no diff. |
| hold-library-row menu      | Tap to first content (ms) |           74.4 |           68.2 |         −8.3% |        0.14 | no diff. |
| hold-library-row menu      | UI / RenderThread work    |   73.4 / 152.8 |   45.9 / 105.5 |   −37% / −31% | 0.26 / 0.19 | no diff. |
| tab-switch (n 119 / 120)   | Tap to first frame (ms)   |           63.4 |  80.9 (70–111) |          +28% |           0 | B slower |
| tab-switch                 | UI thread frame work      |             50 |           63.1 |          +26% |           0 | B slower |
| tab-switch                 | JS thread CPU             |           46.2 |          116.6 |         +152% |           0 | B slower |
| tab-switch                 | RenderThread CPU          |          405.2 |          251.1 |          −38% |           0 | B faster |
| tab-switch                 | Late frames               |             11 |              8 |          −27% |       0.017 | B faster |
| rapid-tabs burst           | UI thread frame work      |          153.3 |            242 |          +58% |       0.014 | B slower |
| rapid-tabs burst           | JS thread CPU             |          405.5 |         1059.6 |         +161% |       0.001 | B slower |
| rapid-tabs burst           | Process CPU               |         1733.1 |         2976.8 |          +72% |           0 | B slower |
| rapid-tabs burst           | Longest frame's work      |          119.1 |           72.4 |          −39% |       0.001 | B faster |
| rapid-tabs burst           | Late frames               |             22 |           32.5 |          +48% |       0.008 | B slower |

By tab-switch target (medians, A / B): returning to Home takes 128.1 / 96.1 ms to the first frame
but settles at 449.8 / 1,059.7 ms, with 64.6 / 423.2 ms of UI frame work and 91.1 / 756.2 ms of JS.
Library (79.7 / 103.5 ms) and Playlists (82.8 / 127.8 ms) reach their first frame later on B.

Not measured or not usable:

- **tab-first:** 1 valid step in A, 0 in B. After every cold launch both arms stay busy past the
  30 s idle wait (165–232 ms CPU/s, almost all JS: the release date lookup, Home mix inputs and
  the DJ opening, per `backgroundWork`). Needs a longer idle wait after a cold launch, or a
  fixture with its release dates already looked up.
- **hold-playlist and hold-song:** the runner's Back teardown doesn't work on B (below), so B's
  steps don't measure an opened menu. hold-playlist reads "B slower" (JS 298 → 1,640 ms, never
  idle afterwards) because later holds land on the menu that stayed open (by hand, such a touch
  hit Shuffle and queued the playlist); hold-song
  reads "B faster, −99%" because B's holds mostly drew no menu. hold-home-card and
  hold-library-row used the same teardown, so treat their "no difference" with care.
- hold-song first ran with no song (12 runs skipped: nothing passed `--song`).
  `scripts/perf/fixture.json` now names it, and it was rerun on its own.

### B's native menus, checked by hand

Evidence is in `C:/w/apk-2254/ab/menu-check-r10/`: numbered screenshots plus Wave's log lines in
the r10 report.

- **Back doesn't close the native playlist menu.** It moves the screen under the veil
  (Playlists → Home) and the menu stays. The next touch at the Archive row's height lands on
  the menu's Shuffle and queues all 3,858 songs (`playlist.command`, `queue.synced replace
3858`). On A, Back closes the JS sheet and Playlists stays.
- **Back on the native song menu also pops Songs**, so one press goes back two steps.
- **The first hold on a newly opened Songs screen draws no menu** (no `menu.open`, 3 times out of
  3). The second hold opens it, 25 ms from input to draw.
- B's Playlists tab draws no row artwork. Its "60 PLAYLISTS" header is clipped at the left edge
  and "New Playlist" is cut off on the right. Its menus are a plain list, without A's header,
  action buttons and row highlight.
- Emulator stalls: `system_server` watchdog entries at 07:56Z (during an install between rounds)
  and 11:14Z (tabs-first-rapid A round 6). A system ANR dialog appeared once during the manual
  check. Wave did not crash.

### Switch recommendations

All of B's switches change together, so a switch is credited only where its surface is the only
native one in play.

| Switch                            | Default     | Measured reason                                                                                                                                                                                                              |
| --------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_WAVE_TABS=ui-switch` | off         | Tab switch +28% to the first frame and Home's settle 0.45 → 1.06 s. rapid-tabs process CPU +72%. Its gains, RenderThread CPU −38% and a shorter longest frame, don't offset that. The tab check passes.                      |
| `NATIVE_HOME=1`                   | off         | scroll-home and hold-home-card show no difference in frame work or first frame, and hold-home-card has +61 ms of JS. Nothing measured pays for it.                                                                           |
| `NATIVE_PLAYLIST_VIEWPORT=1`      | off for now | Scrolling is B's clear win: UI frame work −47% / −54%, process CPU −59% / −60%. Opening a playlist from the tab goes to 87.9 ms (+80%, past the 50 ms target), and the tab's layout regresses. Fix both, then measure again. |
| `NATIVE_MENUS=1`                  | off         | The Back key bugs and the missed first hold above. Where the menu did open there is no measured gain (hold-library-row and hold-home-card: no difference).                                                                   |
| `NATIVE_PLAYLIST=0`               | leave as is | Same in both arms, so no data.                                                                                                                                                                                               |

## Tab check on `07f4f5ba5`, 17 December 2026: pass

B is `07f4f5ba5c143e874312bac4916ed1aad5b4d37f`, the second stuck-tab fix: the worklets get
`tabSelection` explicitly. Its perf APK has SHA-256 prefix `38acb5492fe77727` and its kept APK
`4ce73efc2f435e2e`, both built by `build-r9.sh`. Wave logged
`attach,keep-layout,ui-switch,retain=5`. Only `emulator-5562` (fast profile) was connected.

**Home appeared in 20 of 20 valid Library → Home pairs.** r8's script and method were used
unchanged apart from paths, at 40–250 ms with the library change before attempt 11.

- Raw, 19 of 20 passed.
- Attempt 14 (180 ms) showed Library selected and on screen. Page and selection agreed, so this
  is a lost tap, not the stuck tab.
  - The tap came during the incremental scan for the added MP3
    (`3003 found, 1 read, 1 saved, 68.7 s`).
  - Wave logged `Tab to /library missed 3 frames (longest gap 2.4 s; JS)` and `2.5 s; UI`,
    with no `Tab to /` after it.
  - A repeat at 180 ms passed. That follows r8's rule for attempts disturbed by the scan.
- **Finding:** during an incremental scan, a tab switch on B can stall JS and UI for about
  2.5 s, enough to drop a tap that follows it.

Functional checks on the same install, all passed:

- **Own page.** Each tab's accessibility tree held only its own content, for Home, Library,
  Playlists and Search.
- **Touches.** Each tab's own touches worked:
  - Home: Pick artists opens DJ.
  - Library: Songs pushes.
  - Playlists: Archive opens under the tab bar.
  - Search: typing lists results.
- **Scroll.** Library and Home kept their scroll across a tab round trip and a push and Back.
- **Back.**
  - Back on Home root left Playlists' pushed Archive in place, and showed the exit toast.
  - Back in Playlists popped only Archive.
  - Back on Search's root went to Home.
- **TalkBack.** With TalkBack bound, the tree it receives on Home had no Library node, and the
  tree on Library had no Home node. Spoken output was not recorded.
- **Player.** Now Playing opens from the mini player. Back closes it, and so does its close
  button.
- **Crashes.** Wave kept one pid throughout. The crash buffer only held `uiautomator dump`
  colliding with agent-device's UiAutomation session.

Evidence is in `C:/w/apk-2254/ab/fix-07f4f5ba5-r10/`: `results.txt`, numbered PNG, tree and
tap files, `wave.log`, and `func/` for the functional steps. The functional steps use
`func/lib.ps1`.

## Release gate on 16 December 2026 (`02a93a12a`, superseded)

The fast emulator ran the perf APK for B `02a93a12a10aca98102f16e3f890ed58b6db1155` over
its matching kept APK (SHA-256 prefixes `c8443b15064d6dc2` and `c25451ed27f1d3ac` respectively).
Both APKs define `TabSurface.setVisibility` and `showAsPresented` in `classes.dex`, the methods
added in `53cb90ce1`. The older `af9386709` APKs lack both. Wave logged
`attach,keep-layout,ui-switch,retain=5`. Only `emulator-5562` was connected.

**Failed. Home appeared in 0 of 20 valid Library → Home pairs.** In all 20 screenshots,
Home was selected but Library remained on screen two seconds later. Both sets of controls
were in the accessibility snapshot, including Magic Queue and Followed artists. A slow
switch also failed. Wave logged a return to `/`. The Android crash buffer was empty.

- On `wave-marquee` (fast profile, host GPU, 4 cores on 4 host CPUs, 6144 MB, no audio),
  launch on Home and press Library (446, 2232) then Home (191, 2232) in a single
  agent-device sequence. The configured waits were 40, 80, 120, 180 and 250 ms, four
  valid pairs each. These are dispatch settings. The physical intervals were not measured.
- The 3,000-song seed shared Music with two files already on the AVD. After attempt 10,
  background Wave, add one MP3 and return. The incremental scan logged 3,003 songs and
  one save, up from 3,002. The failure occurred on both sides of the change.
- Count attempts 1–8 and 12–23. Repeat 9–10 because a release-date prompt appeared and
  could consume a tap. Repeat 11 because the scan was still updating the screen and the
  subsequent tree differed. The replacements used the same delays.
- Evidence in `C:/w/apk-2254/ab/fix-02a93a12a-r8/` includes `before.png`, numbered PNGs,
  tap JSON and accessibility snapshots, `results.txt`, `wave.log` and the two check scripts.
  The selected tab and the presence of a Home node alone would have given a false pass.

Keep `ui-switch` off. The wrong page blocks release. The remaining touch, scroll, Back,
TalkBack speech and player checks stopped at this failure. No paired timings for this B
exist for playlists, Home, menus or tabs. There is no performance recommendation for
the other switches. Field verification remains pending until per-device `ti` logs arrive.

## Interrupted playlist comparison

The previous run used A `56de18062` and B `af9386709`, as recorded in the JSONL headers.
It saved five A arms, four B arms and the header of B round 5. At 21:43:00 and 21:43:40 UTC
on 16 December, the host's `adb.log` recorded socket flush timeouts. ADB restarted (PID 26684
to 3432 at 21:44:23 UTC) and reported `emulator-5562: already offline` at 21:44:34. The
runner exited 1 reading thread CPU counters. No matching Windows crash, resource exhaustion
event, QEMU dump or emulator crash report was found. The transport failure is confirmed.
What stopped the daemon or ultimately ended the emulator is unknown.

The partial run stays in `C:/w/apk-2254/ab/fast-ref-playlists/`. The runner has no round
resume option. Use a new output directory and rerun both arms after the gate passes. Mixing
these samples with a new B would break the alternating comparison.

## Earlier arms and device

| Arm                       | Commit      | Kept APK (sha256)                                 | Perf APK (sha256)                                 |
| ------------------------- | ----------- | ------------------------------------------------- | ------------------------------------------------- |
| A, `main`                 | `56de18062` | `kept-main-56de18062.apk` (`49fb2e20bd07`)        | `perf-main-56de18062.apk` (`691ba67ef55d`)        |
| B, `integration`          | `af9386709` | `kept-integration-af9386709.apk` (`4eed7b3f70ce`) | `perf-integration-af9386709.apk` (`0a4a0c49cb76`) |
| A, `main` (17 Dec)        | `c53cf0140` | `kept-main-c53cf0140.apk` (`1ea565136faf`)        | `perf-main-c53cf0140.apk` (`221c939e543b`)        |
| B, `integration` (17 Dec) | `07f4f5ba5` | `kept-integration-07f4f5ba5.apk` (`4ce73efc2f43`) | `perf-integration-07f4f5ba5.apk` (`38acb5492fe7`) |

- All are full Gradle builds (`build-ab-af9386709.sh`, and `build-r9.sh` for the 17 December
  pair; x86_64 release), then `perf-apk.sh`.
- B's bundle sets `EXPO_PUBLIC_WAVE_TABS=ui-switch`, `NATIVE_HOME=1`,
  `NATIVE_PLAYLIST_VIEWPORT=1`, `NATIVE_PLAYLIST=0` and `NATIVE_MENUS=1`.
- Device line: `wave-marquee, fast profile: 4 cores on 4 host CPUs, GPU host, 6144 MB`
  (`emulator-5562`, `--no-audio`).

## Crash checks on B (`af9386709`): no crash

The checks recorded no timings, ran with the 3000-song seed, and used the same pid throughout.
"Wave in front" means Wave was still the front app after every step.

| Case                                                   | Runs | Result |
| ------------------------------------------------------ | ---- | ------ |
| Home card push, Back at 40–250 ms                      | 20   | 20 ok  |
| Library → Home tab leave, 40–250 ms                    | 20   | 20 ok  |
| Hold a native Home shelf tile (Magic Queue grid), Back | 20   | 20 ok  |
| Playlist detail "Archive" push, Back at 40–250 ms      | 20   | 20 ok  |
| Playlist detail open, Back after 1.5 s                 | 20   | 20 ok  |
| Playlist detail open, fling, then Back                 | 20   | 20 ok  |

Across all 120 runs:

- 0 crash lines in `wave.log`.
- The logcat crash buffer was empty after the playlist cases.
- The `Scrapped or attached views may not be recycled` crash that #2252 fixed did not come back.

The first `leave-check.mjs` pass found no horizontal RecyclerView shelf, because Upcoming Shows
is empty offline. The script now falls back to a long-clickable Magic Queue tile in
`HomeShelf`'s grid.

Evidence, under `C:/w/apk-2254/ab/crash-af9386709/`:

- `leave/`: push and tab cases.
- `leave-hold2/`: the hold case.
- `playlist/`: the playlist cases, with `wave.log` and `logcat-crash.txt`.

Scripts: `C:/w/apk-2254/ab/leave-check.mjs` and `playlist-check.mjs`.

From B's log, diagnostic only: opening "Archive" blocks JS for about 1.5 s while it renders
`PlaylistItems`. `NATIVE_PLAYLIST=0` keeps the detail list in React.

## Functional regression on B: Home selected, Library's screen stays

Steps, using `tab-repro.sh` on a fresh launch:

1. Tap Library.
2. Wait 40–250 ms.
3. Tap Home.
4. Take a screenshot 2 s later.
5. Repeat 20 times.

| Arm                             | Home correct |
| ------------------------------- | ------------ |
| B, `af9386709` (ui-switch tabs) | 0 of 20      |
| A, `main` `56de18062`           | 20 of 20     |

On B, from the second switch (80 ms) on, the Home tab is selected but Library's page stays on
screen. Library also keeps receiving touches: a swipe scrolls Library. Tapping Library and then
Home again doesn't bring Home back. Meanwhile the JS logs `Tab to /` and route `/`.

The first switch shows Library selected and on screen, so the Home tap was missed. That is the
same failure caught at its first step.

The coordinator handed the fix to `opus-fix-2346-stuck-tab`.

Evidence:

- B: `C:/w/apk-2254/ab/crash-af9386709/tab-repro/` (`shots.txt`, `1.png`–`20.png`) and
  `crash-af9386709/wrong-screen/` (screenshots and `wave.log`).
- A: `C:/w/apk-2254/ab/crash-main-56de18062/tab-repro/`.

## Earlier A/B setup (fast profile)

- Fixture: reference library, `seed.ts --database C:/w/apk-2246/ref/wave.db --songs 3000`.
  Seeded on A, opened once on A, once on B, then again on A. Normalize Volume is off
  (`settings.normalizeVolume=off`) and playback is stopped.
- Before each group, `ab-group.sh` force-stops Wave and restores the same root snapshot of
  `/data/data/dev.leoperez.wave` (`/data/local/tmp/wave-ref-pristine.tar`), so every group starts
  from the same data.
- `perf.ts ab` from the integration (`#2265`'s tool, on main as `914fef4ee`) runs ABBA rounds
  with `--launch-settle 15000`. At the default 6000 ms, A's first perf flush missed the window on
  this data, so `ab` reported "no perf build".
- Primary metric: frame work, UI plus RenderThread, per interaction. The report gives the
  median over the middle half, % change B vs A, Mann-Whitney p, and a call. A call needs
  p < 0.05, at least 1 ms and at least 5%.
- Hidden tabs differ by arm:
  - A, as `main` ships it, logged `detach,display-none,freeze,retain=5`. That is the default
    for the `simple` phone-effects verdict that A measured into this data (39 of 40 slow).
    On `c53cf0140` (17 December) A logs `detach,display-none,thaw,retain=5`.
  - B logs `attach,keep-layout,ui-switch,retain=5`, from its bundle.
  - Owner glass is pinned Full in both arms.

### Scope for this release

The coordinator split the plan:

| Group            | Scenarios                                                                          | Status                                       |
| ---------------- | ---------------------------------------------------------------------------------- | -------------------------------------------- |
| playlists        | `push-playlist`, `scroll-playlist`, `hold-playlist`                                | run on `07f4f5ba5`; hold-playlist not usable |
| home-menus       | `hold-home-card`, `scroll-home`, `hold-library-row`, `hold-song`                   | run on `07f4f5ba5`; hold-song not usable     |
| tabs-switch      | `tab-switch`                                                                       | run on `07f4f5ba5`                           |
| tabs-first-rapid | `tab-first`, `rapid-tabs`                                                          | run on `07f4f5ba5`; tab-first not measured   |
| player           | `now-playing`, `now-playing-skipped`, `queue`, `related-drag`                      | follow-up, after this release                |
| lists            | `push-library`, `scroll-songs`, `search-typing`                                    | follow-up, after this release                |
| stress (10k)     | `push-tracklist`, `scroll-songs`, `search-typing`, `hold-song`, `hold-library-row` | follow-up, after this release                |

The first tabs-switch attempt is left out. In round 1, a second emulator on the host made arm A
BUSY (2.22 cores of other work), and the run was stopped. Its partial data is kept as
`fast-ref-tabs-switch.busy-aborted/`.

### Follow-up commands

The first four groups ran on `07f4f5ba5` (top of this page). Before rerunning hold-playlist or
hold-song on a build with `NATIVE_MENUS=1`, fix its Back so one press closes the menu and nothing
else; tab-first needs a longer idle wait than the runner gives it. hold-song now takes its song
from `fixture.json` (`Breathing Again`); pass `--song` for another fixture.

After a corrected B passes the functional check, use the fast profile with only one
emulator and one run at a time. From the lane root in Git Bash, set `A` and `B` to the
absolute paths of the main and corrected integration perf APKs and `OUT` to a fresh
directory. Install and seed A, open A, B and A on the same fixture, answer the first-run
prompts, disable Normalize Volume and pause playback. Confirm the exact song count before
timing. With a prebuilt database, push its matching `Wave Seed` directory to Music first.
Save and restore the same pristine app data before each group.

```sh
run_group() {
  node scripts/perf/perf.ts ab --serial emulator-5562 --a "${A:?}" --b "${B:?}" \
    --a-label main --b-label integration --scenario "$2" --rounds 6 \
    --iterations "${3:-3}" --launch-settle 15000 --out "${OUT:?}/$1"
}
# Reference fixture
run_group playlists push-playlist,scroll-playlist,hold-playlist
run_group home-menus hold-home-card,scroll-home,hold-library-row,hold-song
run_group tabs-switch tab-switch 2
run_group tabs-first-rapid tab-first,rapid-tabs
# Deferred
run_group player now-playing,now-playing-skipped,queue,related-drag
run_group lists push-library,scroll-songs,search-typing
# After replacing the reference fixture with the matching 10,000 files and database,
# repeat the A/B/A setup above and capture a new pristine snapshot before this run.
run_group stress push-tracklist,scroll-songs,search-typing,hold-song,hold-library-row
```

For stress use `node scripts/perf/seed.ts --serial emulator-5562 --database C:/w/apk-2246/big/wave.db --songs 10000`
after pushing the matching music. Do not restore the reference snapshot onto that fixture.
