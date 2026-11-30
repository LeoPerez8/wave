# #1604 Now Playing opens, closes and settles from the UI thread

**Emulator results** (weak profile, #1559), one session, 30 November 2026. **The on-device check
failed:** on the weak emulator, this branch's build didn't open Now Playing, by tap or by swipe.
The cause isn't found yet (see below). Don't land this ticket until a device run opens and closes
the sheet. The Xiaomi criterion and "the sheet moves within two frames of the lift" are
**unverified**.

## What changed

- A tap on the mini player or on the sheet's chevron, and the release of a drag (up from the mini
  player, down on the sheet), start the sheet's spring in a worklet. The worklet steps Core's
  `stepNowPlayingSheet` on a UI-thread copy of the phase (`phaseOnUi`, a fixed-type
  `createSynchronizable` that JS also writes at each step). JS then takes the same step with the
  event's `running` spring, which Core turns into that spring's phase without starting anything
  (`SheetStep.running`).
- The tap is `nowPlaying/uiTap.ts` (`useUiTap`): a Manual gesture that never activates. It reads
  `onTouchesDown`/`onTouchesUp`, decides with Core's `sheetTap` (lifted before the long-press
  delay, within the drag slop), runs the worklet, then fails itself. A Tap gesture can't be used:
  its activation at the lift makes RNGH's root intercept the UP, so `Press` gets no `onPress` and
  the root never hears the lift the timing line counts from.
- The press under the tap still fires; `pressFollowsUiTap()` (a counter the worklet bumps) makes it
  do nothing when the UI thread took the tap. A screen reader's activation goes on as before.
- The open's first frame counts from the UI thread's start (`timingUiStarted`, #1600). The close
  handle's close does the same.
- `scripts/perf/metrics.ts`: the `nowPlaying.motion` phase now counts from when the UI thread moved
  the sheet (the mark's time minus its detail), not from when JS heard of the move.

## What the emulator showed

| Build                                                  | Now Playing open (runner, from the touch)                                                                       | Log line, from the lift                                                                 |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Before: `7b317db50` (integration tip), repacked on b66 | response 191 / 657, first frame 893 / 1417, sheet motion 554 / 826 (median / p90, n = 5); longest JS 198 / 1004 | JS waited 178 / 657, response 178 / 657, first frame 674 / 848 ms (median / max, n = 6) |
| This branch: `05ef1a7f0`, repacked on b66              | **not measured: the sheet never opened**                                                                        | no `Now Playing open` line                                                              |
| 0.93.0 (`/c/w/1574-out/v0930/apk`)                     | not measured: Wave was still on its splash when the runner looked                                               | –                                                                                       |

On this branch's build, the runner's setup tapped the mini player (`Now playing: …`, found on
screen) and never found `Close Now Playing`; the log has no `Now Playing open` line, so no open
step began on JS. Three swipes up from the mini player (`drag.sh`) left the sheet closed too. The
app didn't crash, and neither logcat nor the app log shows a JS or worklet error. The base build
opened and closed the sheet on every step.

What is ruled out by reading the bundle and the libraries:

- Core's `stepNowPlayingSheet` and `settleSheet` are compiled as worklets (`sheetLifecycleTs1`,
  `sheetTs1`), and `startOnUi`'s closure holds what it uses.
- The UI runtime has `performance.now()` (`WorkletRuntimeDecorator.cpp`), and the synchronizable's
  `getDirty`/`setBlocking` are installed on both runtimes.

What the next device run should look at first (the tap and the swipe both fail, so the common
part is the suspect):

1. Whether `startOnUi` runs and throws: a release build reports a worklet error nowhere we read.
   Add a `scheduleOnRN(log, …)` at its start and after each line, or run a debug build.
2. Whether JS's `phaseOnUi.setBlocking(...)` in `step` throws for a fixed-type synchronizable
   (it would stop `step` before its spring, and an open that never ends logs no line). A press
   that opened from JS would then fail the same way, which matches the tap's press fallback doing
   nothing too.
3. Whether `GestureStateManager.fail(handlerTag)` from `onTouchesUp` misbehaves, and whether the
   Manual gesture's touch callbacks reach the worklet at all.

A plain shared value in place of the synchronizables (accepting that a JS write reaches the UI
thread a little later) is the quickest variant to try if (1) or (2) is it.

## How it was measured, and what went wrong

- APKs: JS repacks onto the b66 x86_64 release (`e983af1b2`, native code of 0.99.0),
  `EXPO_PUBLIC_WAVE_PERF=1`, with `repack66.sh` (a copy of `/c/w/1577-1600-out/repack.sh`). The
  first pair was repacked with `~/.wave/repack-js.sh`, whose base is 0.85.2: that build crashed at
  start (`setDownloadWifiOnly` missing) and its runs were dropped. Use the b66 base.
- One weak-slot session on `emulator-5694`: boot, seed (`seed.sh`), then per build
  `measure-real.sh <name> <apk>` (restores the saved seed, sets the simple-effects verdict, runs
  `perf.ts run --scenario now-playing`, copies the log), `drag.sh` (swipes up and drags down three
  times, checks for `Close Now Playing`), and `trace-real.sh` (two iterations with `--perfetto`).
  Scripts in `C:\w\1577-1604-out\`; `analyze.py` and `routes.py` summarise the runner's JSONL and
  the app log.
- A second copy of the session, left in the heavy queue by a stopped tool call, took another slot
  at 08:40 and drove the same emulator for 20 minutes. Its runs, and the first session's 0.93.0
  and this branch's first b66 run, overlapped it and were dropped; the stray was killed. The
  before run above (08:38) predates it. This branch's clean re-run (09:08) is the failure above.
- The 174 ms UI gap during the open (survey proposal 5) wasn't traced: the Perfetto runs were
  planned after the measurements and the session was ended at the owner's one-session rule.

## For the family session

- Steps: `perf.ts run --scenario now-playing` (open and close by tap, 5 iterations) and a swipe
  check like `drag.sh`. The log lines are `Slow Now Playing open to Now Playing …` and
  `Slow Now Playing close to Now Playing closed …`; their `first frame` now counts from the UI
  thread's start on this branch, and the runner's `nowPlaying.motion` phase from the sheet's move.
- Wait for Home (`content-desc="Settings"`) before the runner on a first launch after a seed, and
  longer for 0.93.0, which stayed on its splash for over six minutes here.
