# #1555 Release builds time each long-press menu

Ticket #1555, part of spec #1549. Branch `feat/1555-long-press-timing`, based on
`feat/1549-weak-phone`.

The Xiaomi's user says a long-press menu takes too long to appear. Before this ticket only an
opt-in trace (`EXPO_PUBLIC_WAVE_LONG_PRESS_TRACE`, tag `WaveLongPress`) timed it, so the owner's
exported logs couldn't say whether the wait is the hold delay (Settings › Appearance › Touch,
500 ms by default) or the app. This ticket adds no speed-up: it makes the next exported log
answer that question.

## What every build now logs

Each long press that opens a menu is a WaveTiming step (`longPressMenu`), like a tab or a push,
and writes one line once the menu's entrance has finished:

```
Long-press menu on /library/songs: delay 500 ms, then first frame 64 ms after it (budget 100 ms); meanwhile: none; longest JS block 0 ms; UI frames missed 0 (longest gap 16 ms)
Slow long-press menu on Now Playing: delay 500 ms, then first frame 412 ms after it (budget 100 ms); meanwhile: Home mix inputs; longest JS block 180 ms; UI frames missed 9 (longest gap 120 ms)
```

(Examples from the tests, not measurements.)

- **on …**: the route the menu opened on, or `Now Playing` over the player.
- **delay**: the hold delay the press waited for, the user's setting (or the caller's own
  `delayLongPress`).
- **first frame … after it**: from the finger down plus the delay to the frame after the menu's
  card is laid out where it settles (its entrance starts in that frame). It holds the JS lateness
  of the long-press timer, the anchor measurement, the menu's handler and the card's render. Over
  100 ms the line starts with `Slow`.
- **meanwhile / longest JS block**: the background work registered for timing, and the longest
  JS block whose span touched the step, from the finger down to the entrance's end. The line
  waits `TAP_BLOCKS_WAIT_MS` (500 ms) after the step settles for late-reported blocks, like a
  slow tap's line (#1446).
- **UI frames missed**: the UI-thread frames late by more than 1.5 intervals from the delay
  elapsing to the end of the menu's entrance (the native frame counter's motion mark, #1536).
  `UI frames not measured` when the native side didn't answer before the line was written.

The step counts from the touch's native timestamp, the clock `performance.now()` shares on
Android (`timingTouch`'s note). The speed summary counts it as `long-press menu after its delay`,
its first frame also counted from the delay.

A long press that opens no menu (a tab's, Hold to skip), one whose menu an async read discards,
one the finger calls off (a scroll takes the touch, the touch is cancelled, the row unmounts), and
one whose menu doesn't show within 3 s log nothing and don't count in the summary.

## Where it hooks in

- `packages/core/src/timing.ts`: `longPressMenuLine`, the `longPressMenu` kind and its 100 ms
  budget.
- `apps/mobile/src/lib/timingSession.ts`: `beginLongPressMenu`, the menu's first frame counted
  after the delay, its waiting line, `uiFrames`.
- `apps/mobile/src/lib/timing.ts`: `beginLongPressTiming`, `cancelLongPressTiming`,
  `timingMenuShown`, `timingMenuEntered`; the frame collector's menu frames go to its line.
- `apps/mobile/src/motion/Press.tsx`: begins the step when the long press's handler is admitted,
  drops it where the menu is dropped.
- `apps/mobile/src/overlay/OverlayHost.tsx` and `useEnterAndLeave.ts`: the card's first frame and
  the end of its entrance.

Every long-press menu on a song row, a tile and Now Playing opens through `Press` and
`openOverlay`, so the same path times all three.

## Numbers

| Where             | Result                                                                                                                                                                                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests (Node) | `timing.test.ts` and `timingSession.test.ts` cover the line, the step's start at the finger, its end at the entrance, a dismissed or called-off press logging nothing, and the line written on leaving.                                                                                              |
| Emulator          | Unverified: not run. `scripts/emulator-apk.sh` on the PC (28 Nov, `wave-marquee` read-only on `emulator-5560`) failed in the native build: the NDK 27.1 clang was reported broken configuring Skia, and CMake re-ran in a loop for react-native-screens and expo-updates. No APK, so no device line. |
| Xiaomi 25118PC98G | Unverified: no phone connected. The next exported log from it gives the delay and the time after it.                                                                                                                                                                                                 |
| Galaxy S24+       | Unverified: no phone connected.                                                                                                                                                                                                                                                                      |

## Criteria

- [ ] Opening a long-press menu on a song row, a tile and Now Playing logs one
      line with the delay, the time from the delay to the menu's first frame, and the blocks
      meanwhile. Covered by the session's tests; unverified on a device: the emulator build failed (above) and no phone was connected.
- [x] A long press that opens no menu, or is called off, logs nothing (session test; on a device
      through the same `dismiss` path).
- [x] Log text follows the untranslated-text check rules: the line is built in Core's
      `timing.ts`, a log builder the check skips; the untranslated-text tests pass.
- [x] A test covers the step's start and end (`timingSession.test.ts`).
