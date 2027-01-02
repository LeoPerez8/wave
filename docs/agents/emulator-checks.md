# Checking tickets on the Redmi and the PC's emulator

## Which device

Check a finished screen or feature on the Redmi, from the `ti` release that carries it. An idle
emulator took almost 20% of the PC's CPU and 1.4 GB for hours (30 December), so boot one only for
what the Redmi can't do:

- a check before the merge: PR runs build no APK, and a local build's debug key can't replace the
  Redmi's Wave without an uninstall, which deletes its data;
- a check that needs the seeded Library, clears Wave's data or replaces the queue;
- a timing A/B, the weak-phone profile or the emulator check;
- debugging by trial and error.

The Redmi is shared with other projects, and only its keeper touches it. Queue the check with
`devq` (`devq help request` has the format): `"device": "redmi"`, `"emulation": false`, the
release's `wave-<version>-ti.apk` as `--file`, and steps that keep Wave's data and settings.
Then `devq wait <id>`. Label the result as a Redmi result, with the Wave version. If the Redmi
can't be reached, leave the request queued and tell the owner; an emulator replaces it only with
their permission.

Label every emulator result as one, naming the AVD and the build's commit. A criterion that names
the owner's S24+ or a car still needs that hardware, so its numbers stay unverified.

The weak reference phone, the Xiaomi 25118PC98G, is reached over wireless ADB and measured
read-only: `docs/agents/weak-phone.md`.

## Build and install

Install this worktree's phone dependencies with `scripts/install-for.sh mobile`.

CI's APKs ship only `arm64-v8a` and crash in `MainApplication.onCreate` on the x86_64 AVDs. Build
your checkout instead, in the background, since a build takes 8 to 20 minutes:

```sh
scripts/emulator-apk.sh <adb-serial>
```

The package is `dev.leoperez.wave`. Only one Gradle build at a time: this machine stalls under
several, and a parallel `testDebugUnitTest` once hung for 50 minutes.

On Windows, a build under a worktree's usual path fails on path length (`ninja: error: mkdir`,
`Filename longer than 260 characters`), even with long paths enabled, since the SDK's ninja
doesn't take them. What built 0.98.1 on 28 November: a worktree at a short path (`C:/w/<t>`),
installed with `npm_config_node_linker=hoisted`, a junction from
`apps/mobile/node_modules/@expo-google-fonts` to the root's, and the app module's CMake staging
directory moved out (`docs/performance/1559-weak-emulator-profile.md` › Calibration). Remove the
worktree after.

### A JS-only repack needs a base of the same native version

When only JS changed, a repack (as `scripts/ci/repack.sh` does in CI) puts a fresh bundle into a
kept x86_64 release APK in about 2 minutes. The kept APK must have the same native code as the
checkout: the same runtime version, or at least every native module and method the JS calls. For #2524 the base must expose
`WaveDownloads`, including `setDownloadWifiOnly`. On 29 November the kept base was still a 0.85.2 build (21 November), whose native module lacks
`WaveSoulseek.setDownloadWifiOnly` (0.93.0). The JS of that release repacked onto it threw
`TypeError: undefined is not a function` at startup and React Native tore the screen down: a
blank screen, about 10 s after start with the tabs frozen and about 70 s without (#1566). Before
a repack, check that the base was built from a commit with the checkout's native code, and build
a new base with `scripts/emulator-apk.sh` when it wasn't. A blank screen after a repack points to
the base first.

## Device

All lanes use one FIFO queue in the Windows user's home directory. Reserve only when ready
to test. Run the following commands in the same T3 thread (outside T3 use a unique, stable
`WAVE_SESSION` if there is no Codex thread ID). One operator per thread.

1. Run `node scripts/perf/emulatorQueue.ts take` for normal checks, or replace `take` with
   `scratch` for a disposable test. Wait for `ready`. Use `status` to see the line. A cancelled
   waiter expires in 30 seconds. Run `renew` before each new batch and at least every 10 minutes
   during long jobs. Stop on loss of ownership. An abandoned turn expires after 30 minutes.
2. Use `device_list` on host `local`. Reuse only the handed-off `wave-marquee`. If another
   session is active, wait for its owner. Never start a second instance or take over a session.
   For shared checks use `device_open` and its bound `agent-device` command. Keep login and files.
   Check the installed APK against the requested artifact by hash and only update a different
   build with `adb -s <serial> install -r <apk>`. Stop on signature or downgrade errors.
3. For scratch, start only with the persistent instance off and permission to use the runner.
   Use `node scripts/perf/emulator.ts --port 5560` (read-only, no snapshot writes). For larger
   libraries use `node scripts/perf/seed.ts --serial emulator-5560 --scale 0.1 --songs 100 --albums 20 --artists 10`
   or size the fixture to the check. Seed replaces app data, including login, in this disposable
   instance. Never use it for a test requiring the signed-in account. Never change synced data.
4. Even after failure run `node scripts/perf/emulatorQueue.ts finish` while still holding the turn.
   On `handoff`, close your T3 session with `shutdown:false` so the next shared check reuses the boot.
   On `shutdown`, close your own emulator with `shutdown:true` and verify it stopped. Never close
   another session. Then run `node scripts/perf/emulatorQueue.ts release`. If you never opened a
   device, just release. If closing fails, report the blocker and keep other agents off the device.

### Player touch regression (#2228)

The gate's `native-tests` job runs `PlayerTargetTest` on Robolectric Android 15. It asks React
Native's `TouchTargetHelper` which control gets the touch, with the real player surface above
the screen. It also dispatches Android motion events and checks that both paths agree.
To run just these tests from a prebuilt `apps/mobile/android`:

```sh
./gradlew :wave-native:testDebugUnitTest --tests expo.modules.wavenative.PlayerTargetTest
```

The gate has no running Android emulator. For the full app, open an English seeded emulator
with the default tabs, Home selected, a populated queue, and at least two local songs. Pass
the bound command from `device_open` to the PowerShell script from the repo root:

```powershell
./scripts/perf/player-touch.ps1 -AgentDevice '<path to agent-device.cmd>'
```

This uses physical taps and a 700 ms hold. It checks tabs, Settings, opening and closing
Now Playing, Queue and Related, playing a different downloaded song and pausing it, then
opening another song's menu without changing playback. It leaves the new song paused and
returns to Home. Only run it on a test library. It replaces the queue.

## Seed a reference-size Library (#1457)

Measurements need a Library the size of the reference phone's, and a cold-booted AVD has almost
none. With Wave installed (a build of your checkout, as above) and the emulator booted, run:

```sh
node scripts/perf/seed.ts --serial <adb-serial>
```

It took 75 to 112 seconds on the PC against a cold-booted read-only `wave-marquee`: about 5 s to
write the files, 25 to 50 s to push them, 35 s to build the database. It refuses anything but an
emulator, because it empties `Music` and clears Wave's data (`pm clear`). It stages the files in a
temporary folder of its own, so two sessions can seed their emulators at once. Then it:

1. writes tagged MP3s of about 1 KB each (an ID3 tag and a Xing header claiming a 2 to 6 minute
   song) under `Music/Wave Seed/<Artist>/<Album>/`, and pushes them with `adb root`;
2. builds `wave.db` through the client's migrations and store (`packages/client/src/db/referenceSeed.ts`),
   from the same tags and from each file's size and modified time as the device reports them, so
   the scan at launch finds every file unchanged;
3. pushes it to `files/SQLite/wave.db`, answers the welcome tour in Wave's key-value store
   (`firstRun.*` set to `done`), grants All files access, and launches Wave. A seeded phone opens
   with All files access, so Wave takes it for an updated one and owes it the Open song links card;
   unanswered, that card opened over Home once startup work reached What's New, and a run's first
   tap closed it instead of switching tabs (#1649). A snapshot taken before this answer still owes
   the card: set the three keys in its `ExpoSQLiteStorage` after restoring it.

Default sizes, the reference phone's:

| What                                                                  | Default                       | Option        |
| --------------------------------------------------------------------- | ----------------------------- | ------------- |
| Library songs                                                         | 3,000                         | `--songs`     |
| Artists                                                               | 900                           | `--artists`   |
| Albums                                                                | 1,500                         | `--albums`    |
| Playlists                                                             | 60, the biggest 3,800 entries | `--playlists` |
| Playlist entries, about 45% Library songs and the rest YT Music songs | 26,700                        | `--entries`   |
| Known videos (`selectKnownVideos`)                                    | 20,500                        | `--videos`    |
| Plays over the last year, a fifth of them streamed                    | 12,000                        | `--plays`     |
| Favorites                                                             | 150                           | `--favorites` |
| Followed artists                                                      | 5                             | `--follows`   |
| Releases cached for each followed artist                              | 3                             | `--releases`  |
| Songs in the saved queue, whose files play through                    | 20                            | `--queue`     |

Each followed artist (the first five artists) has three releases cached as a Follows check leaves
them, checked at the seed's time: its first Library album and two singles matched on YT Music. So
Home shows the "New from artists you follow" row offline, and each return to Home runs its
`read release listening` read, as on the reference phone. The check isn't due for 12 hours, so
it asks Deezer nothing. The saved queue is the first 20 songs. Their files hold every frame of
silent audio (about 1 MB each, the others about 1 KB), so a song can keep playing through a
run, and Wave opens on it paused, its mini player showing.

`--favorites-sort last-played-oldest` (or `last-played-newest`, `date-favorited`) saves Favorites'
sort, so `push-favorites` and `scroll-favorites` open it sorted that way; a build without that sort
opens Favorites in its default, Date favorited. The seed's favorites are the songs its listening
favours, so nearly all of them have plays (299 of `--favorites 300`). `--unplayed-favorites 60`
makes 60 of them songs no play reaches (their plays go to the most played song), for a Never
played group; unset, the seed is as before. `--duplicates 50` gives the last 50 songs a second
file of the same recording (`… copy.mp3`, same tags and length), so Library Health's Duplicates
lists 50 groups (`push-health-duplicates`, #2436); a seed without `--lyrics` puts every song in its
No Lyrics list.

`--scale 0.1` shrinks every default for a quick seed. Every name is generated, the same every run:
the first artist on Artists is `Amber Ainsley`, the first playlist on Playlists is `Archive`
(the biggest), the first song on Songs is `Breathing Again` and Home's first followed-artist card
is `Lights Silver (Single)`, which `scripts/perf/fixture.json` names for `perf.ts`. `--stale` gives the database
other modified times than the files', so the scan at launch reads all 3,000 files again. Library
holds 3,000 songs, 900 artists and 1,500 albums throughout, with no duplicates, but that scan is
slow: on `wave-marquee` it saved about 50 files a minute, so it takes about an hour. Measure
after it. Without `--stale` the scan at launch finds nothing changed and is through in seconds.
`--local <dir>` writes the files and the database to `<dir>` and touches no device.

Wave opens on Home with the "Open song links in Wave" dialog, as on any first launch; dismiss it
before measuring. Playlists' YT Music entries carry generated video ids, but Wave's Wi-Fi
pre-download still went to the network on the seeded Library, so turn the emulator's network off
when a measurement must not include it.

`perf.ts run --playing` (and `emulator-check --playing`) opens Now Playing from the mini player,
taps Play and closes the sheet before each scenario's steps, so they run with a song playing. The
soaks, which play themselves, and the scenarios that launch in their steps are left as they are.
The run's `runner.playing` records it, and `compare` warns when two runs differ in it. The
instance needs audio for that: boot it with `emulator.ts` (below), which keeps the guest's
audio and mutes the PC's side itself. Boot any other instance with `-no-window -no-audio`.

A read-only instance writes nothing back, so seed it again after each boot. The seed doesn't cover
artwork (no file has a cover). `--lyrics` gives every song a sidecar `.lrc` of synced lyrics
(48 lines, about 2 KB) that the lyrics Search index hasn't read yet, so its background fill
reads the whole Library after launch (#2417).

## Timing a change: A/B on the fast profile (#2258)

The fast profile is the ruler for whether a change made an interaction faster or slower: an A/B
of two builds on it, reported as % change with its spread and significance, measured as work,
not as dropped frames. A late frame shows only once work crosses the
16 ms budget; a steady 8 → 14 ms rise in a frame's work is already a regression and janks a
slower phone (a Galaxy A55). On the weak profile the long-press menu (#2239) measured a 1.2 s
median with 0.6–1.9 s spread and ANRs ate samples, while the phones' logs showed 43 → 98 ms:
noise there swamps the signal.

Boot the fast profile as your own instance (host GPU, 4 cores on the PC's last 4 physical cores,
6 GB, animations at scale 1, screen kept on; `--no-audio`, since `ab` plays no song):

```sh
node scripts/perf/emulator.ts --port 5562 --no-audio
```

Tap to first content needs perf builds of both sides. Make each in about 2 minutes from a
checkout of its commit, onto a kept x86_64 APK of the same native code (`scripts/emulator-apk.sh`
builds one):

```sh
scripts/perf/perf-apk.sh <kept.apk> <perf.apk>
```

Install B, seed (above), then open each build once and answer what it asks on first launch (a
dialog left open swallows the run's taps). Turn Normalize Volume off (Settings › Playback, or seed
with `--normalize-off`): it
measures the queue's songs on battery too, which on the seed's silent files kept a core busy for
over 10 minutes, and each arm's restore starts it over. `ab` saves the data as it finds it, so
both builds' answers and that switch are in it. Then:

```sh
node scripts/perf/perf.ts ab --serial emulator-5562 --a <before.apk> --b <after.apk> \
  --a-label 1.70.0 --b-label main --scenario tab-switch,hold-playlist --rounds 6
```

It saves Wave's data once (as root) and turns the network off and the charger off for the run
(the emulator always reports one, so charging-only jobs ran in every arm), then plays the
rounds: A then B in odd rounds, B then A in even ones, each arm installed (a downgrade too), its
data put back, compiled with the profile it ships, and its scenarios run. Before each tap it waits
until Wave's threads ran under 150 ms of CPU a second over 3 seconds (30 s at most, then flagged
`NOT IDLE`), so launch work stays out; a perf build idles at about 100 ms a second. A `NOT IDLE`
step is left out of the comparison, and the report counts them per arm: a Wave that never idles
(Normalize Volume left on, playback running) has nothing to compare. Per interaction (`<scenario>/<measure>`) it reports:

- **frame work**, the primary number: the UI thread's and the RenderThread's time on the frames
  that answered the tap (framestats: HandleInputStart to SyncQueued, SyncStart to
  FrameCompleted), summed over the response, and the longest frame's. These are the threads'
  time on each frame, waits for a buffer or the GPU included, so frame work runs above the CPU
  numbers. Work off those frames doesn't count, so Wave's idle timers stay out;
- **CPU**: each thread's CPU time (UI, RenderThread, JS threads, process) from just before the tap
  to the end of the step's window, less its idle rate, never under 0
  (`/proc/<pid>/task/*/schedstat`; the raw figure is kept as `threadWorkRaw`). The JS thread draws no frames, so its CPU is its only work
  number; idle bursts make it noisier than frame work;
- **tap to the new screen drawn**: the interaction mark's drawn time, the frame that first shows the
  new tab or page. The runner's `firstFrameMs` is the first frame of any kind after the lift, often
  the press feedback's, so never read it as the new screen (#2691);
- **tap to first content**: the interaction mark's content time (a long press from its hold
  delay), else the step's expected mark, else its first frame;
- **late frames**, as a secondary number.

Each as median (middle half, samples), the change as % of A's median (ms beside it), the
Mann-Whitney p and a call: `B slower` or
`B faster` when p < 0.05 and the change is at least 1 ms and 5% of A's, else `no difference`, or
`too few` under five samples a side. The table goes to `report.md` in the run's folder; put it in
the PR. Label it an emulator result, with the profile line `emulator.ts` printed. Field logs after
the `ti` release stay the final word.

To time taps while background work runs, such as a one-time re-read after an update (#2417),
pass `--during-work`: a touch then doesn't wait for an idle Wave, nothing is left out as
`NOT IDLE`, and CPU includes the background work. Save data that starts that work on B's launch
(the pre-update data), so each arm's restore starts it over.

### One measurement at a time

`perf.ts run`, `ab` and `emulator-check` queue on the PC (`scripts/perf/measureQueue.ts`), as gates
do: a second one waits its turn, and the same command again waits for the one queued or shows the
result of one finished in the last two hours (`--again` measures anew). Run them in the background
with a 2-hour limit.

A build, a gate or another emulator working beside a run moves its numbers. `ab` reads the PC's
CPU over each arm: an arm with more than 1.5 cores of other work (`--busy-cores`; a quiet PC ran
0.9) is flagged BUSY, named in the report and left out of the call (`--keep-busy` keeps it). An
idle emulator counts too, so shut yours down when done, and start an A/B when `adb devices` lists
only yours.

## The weak-phone profile (#1559): visual checks only

The weak profile is optional, for seeing whether a screen janks or blanks on a slow phone; its
timings are too noisy for an A/B (above). The AVDs' defaults draw like a strong phone. The weak
reference phone (Xiaomi 25118PC98G, Android 15, "Phone effects: simple") is slower. Boot this
profile, meant to stand in for it, as your own read-only instance beside any other session's, on
a port none of them uses (5560 below):

```sh
node scripts/perf/emulator.ts --profile weak --avd wave-marquee --port 5560
```

It boots the AVD read-only with no window but with audio, gives the guest `-cores 2`, 4 GB and
`-gpu swiftshader_indirect` (drawn on the CPU), and pins the emulator's process to 2 of the PC's
logical CPUs, one per physical core, leaving the first core free (Windows process affinity on its
`qemu-system` process). Once booted it mutes that process in the Windows volume mixer
(`scripts/perf/mute-emulators.ps1`, run hidden), so the guest plays and the PC stays quiet (the
fast profile does the same). It
tries for 2 minutes and exits 1, naming the `emu kill` to run, when the mute didn't take. `--cores`, `--host-cpus`, `--gpu` and `--memory` change one value for a
calibration. It prints the line to label results with, such as
`wave-marquee, weak profile: 2 cores on 2 host CPUs, GPU swiftshader_indirect, 4096 MB`.

`--host-cpus` takes 2 or more: on 1 the emulator's own System UI stops responding.

Then install, seed and measure on your instance (`emulator-5560` here) as above. Wave is read-only on this instance
too: a reboot of the emulator (not of the guest) brings back the AVD's own Wave, so install and
seed again after one. Its numbers beside the Xiaomi's on 0.98.1, music paused (28 November,
`docs/performance/1559-weak-emulator-profile.md`; emulator results from its `wave.log` and the
runner, Xiaomi results from its 0.98.1 log and a read-only runner pass that evening):

| Step (median)                             | Xiaomi, 0.98.1-ti | Weak profile, 0.98.1 (emulator) |
| ----------------------------------------- | ----------------- | ------------------------------- |
| Tab switch: response / first frame (log)  | 251 / 300 ms      | 61 / 132 ms (slow tabs only)    |
| Push: response / first frame (log)        | 546 / 608 ms      | 102 / 198 ms (slow pushes only) |
| Longest UI gap, return to Home (log)      | 416–516 ms        | 233 ms (150–567)                |
| Longest UI gap, switch to Library (log)   | 117–132 ms        | 142 ms (83–517)                 |
| `read release listening` on a Home return | 160–180 ms        | 677 ms (351–1,700)              |
| Tab switch burst, late frames (runner)    | 834 ms, 30%       | 834 ms, 98%                     |
| Push to Settings burst, late (runner)     | 995 ms, 49%       | 1,298 ms, 96%                   |
| Long-press menu burst, late (runner)      | 159 ms, 20%       | 1,815 ms, 100%                  |

**It's the best fit tried, not a close one.** Of 2 and 3 host CPUs with SwiftShader, 2 with the
`host` GPU, and 1, only this one was measured on every step and shows both of 0.98.1's
regressions: a return to Home's UI gap above a switch to Library's (1.6 times; the Xiaomi's is
about 3.5) and the `read release listening` block. Its JS is faster than the Xiaomi's and its
drawing much slower, so treat its first-frame numbers as a direction, not a size. 3 host CPUs
hid Home's gap. The `host` GPU kept the gap (209 against 100 ms) but Wave stopped responding
after a relaunch. The long-press rows don't compare: the runner's burst on the Xiaomi is shorter
than the menu's first pixels in #1560's traces (739 to 957 ms after the hold delay). `--playing`
on this profile is unverified: its one round found no mini player.

The profile is a stand-in. Its results are emulator results: label them as such, and keep a
criterion that names the Xiaomi unverified until the phone measures it (#1550).

## The emulator check (#1359)

Between phone runs, this catches a JS block over 50 ms or a tap kind gone past its budget. Run it
on demand, and before a `ti` release is promoted to `main`. No CI job runs it and it never blocks
a PR. Install the build to check (`scripts/emulator-apk.sh`, or `--apk`), then:

```sh
node scripts/perf/perf.ts emulator-check --serial <adb-serial> \
  --artist "Amber Ainsley" --playlist "Archive"
```

On a seeded Library those are the fixture's names, the defaults. It plays `reference-taps` (five iterations; `--iterations 2` for a quick look, which took ten
minutes on the PC). Then it sends Wave home and brings it back, since the timing session writes
its "Speed since" summary on leaving and a paused Wave runs no JS timer. Last, it reads the app log
(`files/logs/wave.log`) through the emulator's root, or `run-as` on a debug build. Only entries
from after it started count. `--album` and `--yt-artist` add those pages, as for `run`. A slow
cold start (`Status: timeout` from `am start -W`) doesn't stop it. The first run's numbers are in
`docs/performance/1359-emulator-block-check.md`.

It prints the run's results file, the AVD and the build, then:

```text
First frame by tap kind:
  tab                12 taps   p90 45 ms     budget 50 ms (+25 ms noise)    ok
  Now Playing open   6 taps    p90 1200 ms   budget 50 ms (+25 ms noise)    OVER

JS blocks over 50 ms while a screen was shown: 1
  2026-11-21T10:01:00.000Z  72 ms on /library by build Home's mixes

FAIL
  JS blocked 72 ms on /library by build Home's mixes
  Now Playing open: first-frame p90 1200 ms, past its 50 ms budget by more than 25 ms
```

It exits 1 and lists why when any JS block over 50 ms happened while a screen was shown (the
screen is the route, the work is what `lib/backgroundWork.ts` says held the thread, or "no
background work"; one under 100 ms comes from the line that counts them, as the longest of its
kind), when a tap kind's first-frame p90 passed its `TIMING_BUDGETS` budget by more
than the noise allowance, or when no summary in the log has a timed tap (one can hold only the kinds Wave counts without
timing, such as `scroll`, `song tap` or `drag`; `button` is a
tap or hold on a control with no kind of its own, `unknown` one that nothing answered: `docs/spec/app-log.md`). The allowance is
25 ms (`--noise-ms` changes it): the AVD's first frames move with the PC's load, and the phone
run stays the evidence for the 50 ms goal. A `Not measured:` line means a step's target wasn't on
screen, so the taps after it in that iteration weren't played; check the fixture names.

Use the Device queue above for the whole run, including setup and teardown. A second install
during measurement invalidates the results (#1570). A/B and seeded tests use the scratch turn.

## Orbits after a cold start (#3367)

Use a test profile with nine songs in its own Orbit and at least two other people. From a
cold start scroll vertically to Orbits. Before touching the grid, check that all nine tiles
appear and stay visible for ten seconds. Switch to Library and back and check again. Repeat
three times. A horizontal swipe can hide the fault by triggering a new layout.

With the grid in view, inspect `adb -s <serial> shell dumpsys activity top -a` on an unminified
build. Find the square `WaveLiquidView` with three direct children. Their bounds are relative
to the host. All three start at (0, 0), and the middle child fills the host. The empty
previous page can have zero height. A middle child at the right edge with zero width means
Android laid the pages out side by side, even if React reported the right grid size.

Finally swipe forward twice in quick succession. Check that the lens follows each swipe,
the third person stays selected after ten seconds and a tap plays the tile in sight.

## Limits

- `wave-run-903` needs about 7.4 GB free on `/` to create its data partition.
- The `alarm-api*` and `autosync-*` AVDs belong to other projects, so leave them alone.
- T3 starts emulators with `-no-audio`, so a real song match is unlikely. Mark that criterion
  unverified. The seed's songs are silent, so they can't be matched either.
- Local builds have updates off, so a real update check needs an arm64 device and a CI APK.
