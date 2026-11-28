# #1559 An emulator that stands in for the weak phone

Ticket #1559, part of spec #1549. Branch `feat/1559-weak-emulator-profile`, based on
`feat/1549-weak-phone` at `e0a590ed3` (Release Wave 0.98.1-ti).

The first run (seed, runner, profile) measured nothing: the PC's emulator was held by another
session the whole time. **The calibration follow-up of 28 November** (branch
`feat/1559-calibrate-profile`) measured the profile on 0.98.1 and the Xiaomi beside it. Each number
below says which device it came from: the spec's log numbers are the owners' exported logs, the
runner numbers are `perf.ts run` on the Xiaomi and on the emulator that evening, and the WaveTiming
numbers are the emulator's own `wave.log`. No S24+ number was measured.

## What changed

- **Seed** (`packages/client/src/db/referenceSeed.ts`, `scripts/perf/seed.ts`). It already had
  the reference phone's followed artists (5), history (12,000 plays over a year, a fifth of them
  streamed), playlists (60, 26,700 entries, the biggest 3,800) and known videos (20,500). It now
  adds what #1528's emulator runs lacked:
  - **Releases for the followed artists.** Each has 3 releases in the follow-release cache,
    checked at the seed's time: its first Library album and two singles matched on YT Music, all
    released inside the follow's window. Home's "New from artists you follow" row shows offline,
    and each return to Home runs `read release listening`. That read loads all 900 artists and
    filters them in JavaScript, the same work the Xiaomi does. A Follows check isn't due for
    12 hours, so nothing goes to Deezer. `--releases <n>` sets the count.
  - **A song that keeps playing.** The saved queue is the first 20 songs, paused at 0:00, so Wave
    opens with its mini player. Those 20 files hold every frame of silent 32 kbps audio (about
    1 MB for 4 minutes), so they play through. The other 2,980 stay about 1 KB. `--queue <n>`
    sets the count.
- **Runner** (`scripts/perf/runner.ts`, `perf.ts`). `run --playing` and `emulator-check --playing`
  open Now Playing, tap Play and close the sheet before each scenario's steps. Scenarios that
  play on their own (the soaks) and those that launch in their steps are left alone.
  `runner.playing` records it in the results, and `compare` warns when two runs differ
  ("Music playing: yes, then no.").
- **Weak profile** (`scripts/perf/weakEmulator.ts`). This boots a read-only AVD instance on its
  own port, with audio, `-cores 2`, 4 GB, `-gpu swiftshader_indirect`, and the emulator process
  pinned to 2 host CPUs (one per physical core, core 0 left free). It prints the label for
  results. See `docs/agents/emulator-checks.md` › The weak-phone profile.
- Tests: `referenceSeed.test.ts` (releases cached, Home's follow cards, a release the Library
  owns, the saved queue), `seedFiles.test.ts` (an audible file holds every frame),
  `runner.test.ts` (`--playing` plays and records it; without it the player stays paused),
  `results.test.ts` (the comparability warning), `weakEmulator.test.ts` (arguments, affinity
  mask, options).
- **Calibration follow-up.** `WEAK_PROFILE` keeps its values, now measured (below). `--host-cpus`
  under 2 is refused, since on 1 the emulator's System UI stopped responding
  (`weakEmulator.test.ts`).

## Numbers

From the owners' logs (spec #1549), for reference:

| Step (median)                            | Xiaomi, before #1528 (log) | Xiaomi, 0.98.1-ti (log) | S24+, 0.98.0-ti (log) |
| ---------------------------------------- | -------------------------- | ----------------------- | --------------------- |
| Tab switch: response / first frame       | 187 / 251 ms               | 251 / 300 ms            | 109 / 125 ms          |
| Push: response / first frame             | 314 / 367 ms               | 546 / 608 ms            | 170 / 183 ms          |
| Longest UI gap, return to Home           | 150–180 ms                 | 416–516 ms              | 81 ms (max 138)       |
| Longest UI gap, switch to Library        | –                          | 117–132 ms              | –                     |
| `read release listening` per Home return | –                          | 160–180 ms, 1 row       | –                     |

Seed size checks, from `node scripts/perf/seed.ts --local` on the PC with no device (a local
build, not a measurement of the app): 3,000 songs, 900 artists, 1,500 albums, 60 playlists with
26,700 entries, 20,500 known videos, 12,000 plays, 5 follows with 3 releases each, a queue of 20.
It wrote 62 MB of files and a 30.9 MB database in 81 s.

## Calibration, 28 November

**Build.** 0.98.1 (`e0a590ed3`) built for x86_64 as a plain release (as `scripts/emulator-apk.sh`
does, not a perf build) from a worktree at `C:/w/cal`, with JDK 17. The short worktree path alone
wasn't enough: the SDK's ninja (1.10.2, with CMake 3.22.1) can't make a directory past about 248
characters, even with Windows long paths on. What got it through:

1. `npm_config_node_linker=hoisted pnpm install`, so libraries sit at `node_modules/<name>`
   rather than `node_modules/.pnpm/<name>@<version>_<hash>/node_modules/<name>`, a path that is in
   every object path twice. Shortening the store's names (`virtual-store-dir-max-length=20`)
   wasn't enough.
2. A junction from `apps/mobile/node_modules/@expo-google-fonts` to the root's
   `node_modules/@expo-google-fonts`, since the app config names the fonts under the app's own
   `node_modules`.
3. In the prebuilt `android/app/build.gradle`:
   `android.externalNativeBuild.cmake.buildStagingDirectory = file("C:/cx/cal")`, for the app
   module's codegen (`rngesturehandler_codegen_autolinked_build/…`).

The last build took 9 minutes on top of the libraries already built.

**The Xiaomi beside it.** Under the phone lock, the same steps ran read-only on the Xiaomi's
installed 0.98.1-ti, with its owner's Library and Portuguese UI, 5 iterations, music paused (its
user had paused it, and `--playing` would tap Play, which writes a play):
`perf.ts run --read-only --locale pt-BR --scenario tab-switch,push-settings,hold-song --song "Adeus"`.
Neither build is a perf build, so the runner gives no touch latency on either. What it gives on
both is frames: the burst (from the touch to the step's last frame, median / p90), the share of
late frames and the frame p90.

**Rounds on the emulator.** `wave-marquee`, Android 15, 2 cores, 4 GB, seeded, offline, music
paused, the same three scenarios with `--song "Breathing Again 3"`. `--host-cpus` was changed on
the running instance, since the affinity is all it sets. `--gpu` needed a reboot, a reinstall and
a new seed, since the read-only instance comes back with the AVD's own Wave 0.68.

Runner, frames (Xiaomi results, then emulator results):

| Step: burst median / p90, late, frame p90 | Xiaomi 0.98.1-ti           | 2 host CPUs, SwiftShader       | 3 host CPUs, SwiftShader       | 2 host CPUs, `host` GPU   |
| ----------------------------------------- | -------------------------- | ------------------------------ | ------------------------------ | ------------------------- |
| Tab switch (50)                           | 834 / 1,205 ms, 30%, 85 ms | 834 / 1,135 ms, 98%, 350 ms    | 519 / 651 ms, 95%, 150 ms      | 476 / 702 ms, 79%, 200 ms |
| Push to Settings (5)                      | 995 / 1,142 ms, 49%, 93 ms | 1,298 / 1,454 ms, 96%, 350 ms  | 972 / 1,101 ms, 91%, 250 ms    | not measured              |
| Long-press menu (5)                       | 159 / 160 ms, 20%, 150 ms  | 1,815 / 3,073 ms, 100%, 500 ms | 1,471 / 1,567 ms, 100%, 250 ms | not measured              |

WaveTiming, from the emulator's `wave.log` (emulator results; the Xiaomi column is its 0.98.1 log
from the spec). 0.98.1 logs a tab or a push only past its budget, so the emulator's response and
first-frame medians are of the slow ones (35 to 38 of 50 tabs):

| Step (median)                             | Xiaomi, 0.98.1-ti log | 2 host CPUs, SwiftShader | 3 host CPUs, SwiftShader | 2 host CPUs, `host` GPU |
| ----------------------------------------- | --------------------- | ------------------------ | ------------------------ | ----------------------- |
| Tab switch: response / first frame        | 251 / 300 ms          | 61 / 132 ms              | 48 / 85 ms               | 53 / 91 ms              |
| Push: response / first frame              | 546 / 608 ms          | 102 / 198 ms             | 74 / 147 ms              | not measured            |
| Longest UI gap, return to Home            | 416–516 ms            | 233 ms (150–567)         | 100 ms (83–200)          | 209 ms (83–950)         |
| Longest UI gap, switch to Library         | 117–132 ms            | 142 ms (83–517)          | 83 ms (50–183)           | 100 ms (67–533)         |
| `read release listening` on a Home return | 160–180 ms            | 677 ms (351–1,700)       | 561 ms (334–861)         | 492 ms (367–959)        |

- **2 host CPUs, SwiftShader (the default, kept).** The only setting measured on all three steps
  that shows both regressions: a return to Home's UI gap above a switch to Library's (233 against
  142 ms, 1.6 times, where the Xiaomi's is about 3.5 times), and the `read release listening`
  block on every Home return (28 of 28, longer than the Xiaomi's). The tab burst matches the
  Xiaomi's, and the push's is 1.3 times it. But it draws much slower than the phone: nearly every
  frame is late. Its JS is faster than the Xiaomi's (tab response 61 against 251 ms).
- **The long-press rows don't compare.** The runner's menu burst on the Xiaomi (159 ms) is too
  short to be the menu's time: #1560's traces of the same holds put its first pixels 739 to
  957 ms after the hold delay (`results/1560-xiaomi-holds.txt`). Read the menu's time from a
  trace or from #1555's `Long-press menu` lines, which 0.98.1 doesn't log yet.
- **3 host CPUs** draws faster (push burst 972 against the Xiaomi's 995), but Home's gap drops to
  Library's level (100 against 83 ms): the regression no longer shows.
- **`host` GPU** takes the drawing off the CPU, and Home's gap stays about twice Library's. But
  Wave stopped responding after a scenario's relaunch (an ANR waiting on window focus), so its
  push and long press weren't measured.
- **1 host CPU** (`host` GPU): the emulator's System UI stopped responding, and the guest had to
  be restarted. `weakEmulator.ts` now refuses fewer than 2 host CPUs.

Whatever the setting, the emulator's JS thread is faster than the Xiaomi's and its drawing slower.
A ticket about first-frame drawing (#1558, #1560) should take the emulator's numbers as a
direction, not a size. The emulator's Wave ran with "Phone effects: full" (its log says "not
measured yet; measuring this session"). #1560 found the Xiaomi with Full glass on the same day, so
both drew the glass.

**`--playing` wasn't verified.** The round with `--playing` (`host` GPU, after a guest restart)
found no `Now playing:` mini player on screen and measured nothing, and the emulator had started
freezing (`freeze: The main thread has not responded`). Whether the earlier rounds' relaunches
had used up the seeded queue or the screen hadn't drawn wasn't settled. Every round above ran
with music paused.

The runner's results are in `results/1559-calibration/` (the Xiaomi's serial removed), with the
WaveTiming summary and the script that read it (`waveTiming.mjs`).

## Criteria

- [x] The seed includes followed artists, history, real-sized playlists, known videos, and a run
      can keep a song playing. Checked by tests, and on the emulator the seed's follow releases
      showed on Home offline. **Unverified:** playback during a run (`--playing` found no mini
      player).
- [x] A weak-phone emulator profile is documented in `docs/agents/emulator-checks.md` with its
      numbers beside the Xiaomi's: emulator results, 2 host CPUs, SwiftShader. It is the best of
      the settings tried, not a close fit.
- [ ] On that profile, 0.98.1 shows the Xiaomi's regressions. **Partly:** the
      `read release listening` block shows on every Home return, and Home's UI gap is above
      Library's (233 against 142 ms), but not as far above as on the Xiaomi (about 3.5 times).
- [x] Results from it stay labelled as emulator results: `weakEmulator.ts` prints the label, and
      both docs require it.

## What's left

- `--playing` on the emulator: boot, seed, and check that the mini player shows before the run.
- A profile that is both slow on the UI thread and quick to draw, which no round here was. The
  `host` GPU on 2 host CPUs came closest on the Home/Library gap, if the ANR after a relaunch can
  be avoided.
