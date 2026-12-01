# #1604 Now Playing opens, closes and settles from the UI thread

**Emulator results** (weak profile, #1559), 30 November 2026. On the weak emulator this branch
opens Now Playing by tap and by swipe, and Back closes it, like the integration branch without
it. The numbers below are single runs to show the change works on a device, not a measurement:
the family session measures #1599's branch against 0.93.0 and `main`. The Xiaomi criterion and
"the sheet moves within two frames of the lift" are **unverified**.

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
- The press under the tap still fires; `pressFollowsUiTap(surface, lift)` makes it do nothing when
  the UI thread took that touch's tap. Each surface (mini player, close handle) keeps its own count
  of UI taps and the latest one's time; Core's `pressAfterUiTap` answers one tap per press, and
  drops a tap taken before the press's lift (its press never came). A screen reader's activation
  has no touch and goes on as before.
- JS still has the last word on a long-press menu's claim: a swipe up whose drag or release JS
  follows after a menu took the touch falls back (Core's `refused` step), and JS leaves the UI
  thread's phase alone while a spring the UI started is still unfollowed.
- The open's first frame counts from the UI thread's start (`timingUiStarted`, #1600). The close
  handle's close does the same.
- `scripts/perf/metrics.ts`: the `nowPlaying.motion` phase now counts from when the UI thread moved
  the sheet (the mark's time minus its detail), not from when JS heard of the move.

## The device check

Each build was installed on the same seed, the runner's `now-playing` scenario ran once (its setup
loads a song, then one open and one close by tap), then `check.sh` tapped the mini player twice
(Back after each) and swiped it up once, checking for `Close Now Playing` on screen.

| Build                                                             | Tap opens | Back closes | Swipe opens | Runner open: response / first frame (ms, n = 1) |
| ----------------------------------------------------------------- | --------- | ----------- | ----------- | ----------------------------------------------- |
| Integration tip `4372f54ac`, without this change (control)        | 2 of 2    | 2 of 2      | yes         | 183 / 224                                       |
| This branch `fc447c4a7` (merged with that tip)                    | 2 of 2    | 2 of 2      | yes         | 50 / 707                                        |
| This branch with diagnostic logging (same code, logged per stage) | 2 of 2    | 2 of 2      | yes         | 57 / 8                                          |
| `05ef1a7f0`, the APK that failed earlier the same day             | 2 of 2    | 2 of 2      | yes         | 103 / 518                                       |

The runner's first frame is the first `gfxinfo` frame after the touch and swings by hundreds of ms
between single runs on this profile; don't read a speed from this table. On the diagnostic build
the log shows the whole path in order: the touch's lift on the UI thread, `sheetTap` true, the
spring started (`rise`, then `closed` for the chevron), JS following with `running`, and the
press under the tap seeing the UI tap and doing nothing. Nothing threw.

## Why it failed earlier the same day

The first session reported that this branch's build never opened the sheet. The cause was the
emulator, not the code: the same APK, byte for byte (`after66/wave.apk`, md5 `bde640f1…`), opened
it by tap and by swipe in a clean session later that day.

That first session was broken in three ways:

- A second copy of it, left in the heavy queue by a stopped tool call, took another weak slot at
  08:40 and drove the same emulator for 20 minutes (installs, a reseed, runner taps). The
  failing run started 6 minutes after it was killed.
- Its JS thread was frozen for seconds at a time ("not responded for 3.4 s"), and Android showed
  "Process system isn't responding" during the earlier runs.
- Its first APKs had the 0.85.2 base (`~/.wave/repack-js.sh`), which crashes on today's bundle.

A later run's System UI ANR dialog also covered Wave and blocked the runner and the taps; that run
was repeated. When a check on this profile fails, look at the screenshot for a system dialog first.

## How it was checked

- APKs: JS repacks onto the b66 x86_64 release (`e983af1b2`, native code of 0.99.0),
  `EXPO_PUBLIC_WAVE_PERF=1`, with `repack66.sh` (a copy of `/c/w/1577-1600-out/repack.sh`). Don't
  use `~/.wave/repack-js.sh` for these builds.
- Sessions through `~/.wave/weak-slot-fifo.sh 5694 timeout 3600 …`: boot, install, seed
  (`seed.sh`), then per build `measure-1.sh <name> <apk>` (restores the saved seed, sets the
  simple-effects verdict, runs the runner once) and `check.sh <name>`. Scripts in
  `C:\w\1577-1604-out\` (`diag-session.sh`, `final2-session.sh`).
- The 174 ms UI gap during the open (survey proposal 5) wasn't traced.

## For the family session

- Steps: `perf.ts run --scenario now-playing` (open and close by tap) and a swipe like `check.sh`.
  The log lines are `Slow Now Playing open to Now Playing …` and
  `Slow Now Playing close to Now Playing closed …`. On this branch the open is started on the UI
  thread, so the line's `JS waited`/`dispatch` say when JS heard of it, after the sheet already
  moved; the open's `first frame` counts from the UI thread's start (native frame counter needed:
  a b66 repack reports JS's frame instead). The runner's `nowPlaying.motion` phase is the sheet's
  first move after the touch.
- Wait for Home (`content-desc="Settings"`) before the runner on a first launch after a seed, and
  longer for 0.93.0, which stayed on its splash for over six minutes in one run.
