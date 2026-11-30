# #1611: a long-press menu prepared during the hold, its veil shown from the UI thread

Emulator results (weak profile, `wave-marquee`, #1559), 30 November 2026. Not Xiaomi results: the
Xiaomi criterion ("Slow long-press menu" at 110 ms and at 500 ms, before and after) is unverified.

## What changed

- `Press` takes `preparesMenu` (set by `SongRow`, so every song list's menu). Once the finger has
  rested 40 ms (`LONG_PRESS_PREPARE_MS`, counted from the touch's timestamp), it runs the menu's
  handler with the card kept hidden in the overlay host.
- The hidden card commits its veil and frame at once and its content in a background render
  (`useDeferredValue`). A worklet on the UI thread waits for `touchAt + delay` on the frame clock,
  fades the veil in, fades the card in once it is laid out, then calls JS. JS opens the long
  press without waiting for Pressability's timer, which started only when JS heard the touch.
- The host renders open cards and the prepared one as one keyed list. Opening moves the card
  into the open list without a remount, and its content element is memoised. Opening is one
  commit of the card around content that is already rendered.
- A move past 10 dp (Pressability's long-press slop), a scroll taking the touch, a lift before the
  delay, a new touch or an unmount drops the prepared card at once. A lift that JS hears after the
  UI thread opened the menu, but that happened before the delay, closes the menu and runs the tap
  (Core's `tap(liftAt)` answers "late").
- The long-press line gains `veil N ms after the delay`. When the UI thread showed the card, the
  line's first frame counts from that frame (`timingUiStarted`; this needs the native frame
  counter, so a repack onto `/c/w/b66` reports JS's frame).

## What the emulator showed

Session scripts: `C:\w\1577-1611-out\session.sh` (boot, install, seed, then `measure.sh` for
after/before × 110/500 ms), `measure.sh <name> <apk> <delay>` (restores the seed, sets the weak
verdict and `settings.longPressDelayMs`, runs `perf.ts run --scenario hold-song --song "Breathing
Again"`, and with `TRACE=1` flings the list), and `install.sh` and `seed.sh` (port 5726).
APKs were JS repacks onto b66: `after` = `6d7a6240d` built with `EXPO_PUBLIC_WAVE_LONG_PRESS_TRACE=1`,
`before` = `adb8abe55` (the integration branch's head when the work started).

1. First session: a "System UI isn't responding" dialog covered Wave in all four runs (before and
   after alike), so the runner never found the tab bar. `measure.sh` now taps the dialog's Wait
   button whenever `dumpsys window` lists one.
2. Second session: the after build at 110 ms ran. The three other runs found the notification
   shade pulled over Wave: my scroll check's downward fling at the end of the first run pulled
   it. `measure.sh` now flings up only and collapses the status bar before each run. No before
   numbers came out of either session.

After, 110 ms delay, 3 holds on Library › Songs (from the trace and the timing line):

| Hold | JS heard touch → prepare ran | → long press (Pressability) | Line: first frame after delay | Longest JS block |
| ---: | ---------------------------: | --------------------------: | ----------------------------: | ---------------: |
|    1 |                       275 ms |                      285 ms |                         1.8 s |           924 ms |
|    2 |                       746 ms |                      789 ms |                         2.2 s |           338 ms |
|    3 |                       112 ms |                      523 ms |                        875 ms |           430 ms |

- The prepared path works on the device: each hold logged `prepare`, `overlay-prepared`,
  `threshold`, `prepared-opened revealed=true`, and the menu opened with its handler run once.
- The guest's JS was blocked for seconds throughout ("JS thread has not responded for 3.4 s"
  during the launch). The 40 ms timer ran 112–746 ms after JS heard the touch, so the card was
  prepared at or after the delay, and no line has a `veil`. In hold 3 the card was prepared
  370 ms before Pressability's timer, yet no veil showed. The cause: the hidden card's whole
  render (in a transition) had to commit before the worklet could start. Commit `38307e7d8`
  commits the veil and frame first and defers the content. **That commit has had no emulator run.**
- The scroll check (flings over the list) logged no touch on a row, so on the device it shows
  nothing either way. "Scrolls don't prepare menus" rests on the tests (Core's `moved`, `Press`'s
  `preparedMenu.test.ts`).

## What the family session should look at

- Long-press lines: `grep -E "ong-press menu on" wave.log`. Compare `first frame N after it` per
  delay with 0.93.0 and main. After this branch, a line also says `veil N ms after the delay` when
  the UI thread showed the veil (the target is ≤ 35 ms).
- Run `hold-song` at `settings.longPressDelayMs` 110 and 500 (`measure.sh` above sets it).
  `input swipe x y x y 800` holds 800 ms; `input tap` holds ~1 ms and never reaches the 40 ms rest.
- With a `EXPO_PUBLIC_WAVE_LONG_PRESS_TRACE=1` build, `WaveLongPress` lines give each hold's order:
  `prepare` → `overlay-prepared` → (worklet) `threshold` → `prepared-opened`. If `prepare` comes
  more than 40 ms after `touch-start`, JS was busy when the finger came down.
- A row that doesn't set `preparesMenu` (album and artist tiles, queue rows) takes today's path.
  Its lines are the control.
