# #1609 The screen under a push stays in the window, and a re-tap pops in the tap

This is ticket #1609, part of spec #1599 (survey proposals 10 and 14). Branch
`feat/1609-under-screen-kept` is based on `feat/1599-navigation-from-lift` at `7b317db50`.

**These are emulator results, not phone results.** The Xiaomi criterion is unverified ("Pop to /"
first frame under 80 ms from the lift; re-taps in the log). No phone was measured.

## What changed

- **A pnpm patch to react-native-screens 4.28.0** (`patches/react-native-screens.patch`, listed
  under `patchedDependencies` in `pnpm-workspace.yaml`). It adds an Int prop, `keptBelowTop`, to
  `Screen`, with a default of 0, which is upstream behaviour.
  - Today a push removes the covered screen's fragment. Now, when no more than `keptBelowTop`
    screens are above it, `ScreenStack.onUpdate` keeps that screen added. It plays the exit tween
    the transaction would have played, then makes the screen `INVISIBLE`.
  - A pop makes it `VISIBLE` and plays the enter tween. Its views never leave the window, so they
    keep their display lists.
  - The tweens run through the fragment's animation listener, with a flag (`isKeptHidden`) that
    turns them into disappear events. JS therefore still gets `transitionStart` and
    `transitionEnd` (#1600's settle) in the same order.
  - A kept screen that falls deeper than its `keptBelowTop`, or is popped past, leaves the window
    in a transaction of its own, with no tween, since it is invisible already.
  - Translucent tops (`visibleBottom`) keep upstream behaviour.
- **Core's `keptUnderPush`** (in `TabScreens`) says how many screens stay kept. It is 1 on every
  phone, so only the screen a pop shows is kept. The bundle token `under=<n>` in
  `EXPO_PUBLIC_WAVE_TABS` changes it, and `under=0` turns the patch off without a native rebuild.
  Every stack's screen options pass the value through `unstable_nativeProps`
  (`useStackScreenOptions`). `perf/memoryGuards.test.ts` holds it at 1.
- **A re-tap of the tab on screen.**
  - If the tab's stack has a pushed screen (Core's `retapOf`), `useTabSwitches.tap` starts a
    `pop` timing to the tab's path and stamps the dispatch.
  - It then dispatches `POP_TO_TOP` at the tab's stack (by its key) in the tap. Before, the tap
    emitted `tabPress`, and React Navigation popped a `requestAnimationFrame` later, untimed.
  - With nothing pushed, the trigger's own press runs as before: the tab's list scrolls back to
    the top.

## How it was measured

- **Emulator:** `wave-marquee`, weak profile (2 cores, GPU swiftshader_indirect, 4096 MB),
  Android 15, port 5718. The whole session ran in one weak slot (slot 1, mask 0x14):
  `C:\w\1577-1609-out\session.sh`, which calls `install.sh`, `seed.sh` and `measure.sh` in the
  same folder.
  - One System UI ANR dialog covered Wave during the after build's push-settings. That run
    measured nothing.
  - The host was heavily loaded: three weak emulators were up, and every heavy slot was in use.
- **Builds:** one full x86_64 release build of this branch at `4b938a2ac`, with the patch. Both
  bundles below were repacked onto it, so after and before have the same native code.
  - **After:** this branch's JS (`keptBelowTop` 1).
  - **Before:** the same JS with `EXPO_PUBLIC_WAVE_TABS=under=0`. The patch then does nothing, so
    a push and a pop behave as on the integration branch before this change. Only the re-tap
    change remains, and no step below re-taps.
  - **0.93.0:** #1574's perf APK (`C:\w\1574-out\v0930\apk\wave.apk`). Its log predates #1600, so
    its first frame is JS's frame, counted from the touch. `input tap` holds for 0 ms, so that is
    the same zero.
- **Data and settings:** the same `seed.ts` Library for every build (3,000 songs, 60 playlists,
  12,000 plays). The verdict was stored as `simple`, so pushes and pops play no animation (#1608),
  and the stacks under a push are frozen.
- **Steps:** the runner's `push-settings` (Home › Settings and back) and `push-library`
  (Library › Albums and back), 10 iterations each, launch settle 15 s. Builds ran in the order
  after, before, 0.93.0.
- **Numbers:** they come from the app log's #1600 lines, as median / p90 in ms.
  - "After dispatch" is first frame minus dispatch: the part of a pop that follows the
    navigation, which is what the patch can change.
  - "JS first frame" is the `(JS …)` of an on-screen line, comparable with 0.93.0.
  - The runner's own response column is empty for the before build: it didn't take it for a perf
    build.

### Pop: Albums › Library

| Build  | JS waited |  Dispatch | First frame on screen | After dispatch | JS first frame |     Settled |
| ------ | --------: | --------: | --------------------: | -------------: | -------------: | ----------: |
| 0.93.0 |         – |         – |                     – |              – |      448 / 656 |   1600 med. |
| Before | 140 / 346 | 152 / 377 |            800 / 1300 |     409 / 1151 |      548 / 825 | 1300 / 1800 |
| After  | 175 / 820 | 298 / 828 |            736 / 2000 |     454 / 1693 |     477 / 1600 | 1800 / 3100 |

UI frames: the log's `Pop to /library missed N frames (…; UI)` lines.

| Build  | Missed frames (median) | Longest UI gap, median / max |
| ------ | ---------------------: | ---------------------------: |
| 0.93.0 |                      7 |                    517 / 850 |
| Before |                      6 |                    533 / 917 |
| After  |                      5 |                   950 / 1400 |

### Pop: Settings › Home ("Pop to /")

| Build  |                                JS waited |  Dispatch | First frame on screen | After dispatch | JS first frame |
| ------ | ---------------------------------------: | --------: | --------------------: | -------------: | -------------: |
| 0.93.0 |                                        – |         – |                     – |              – |     728 / 1100 |
| Before |                                304 / 733 | 357 / 737 |            725 / 2100 |     374 / 1100 |     711 / 1300 |
| After  | not measured: an ANR dialog covered Wave |           |                       |                |                |

### Push: Library › Albums (for reference)

| Build  | First frame on screen | JS first frame |
| ------ | --------------------: | -------------: |
| 0.93.0 |                     – |      592 / 715 |
| Before |           1150 / 2500 |     736 / 1900 |
| After  |           1050 / 3100 |     988 / 2300 |

## What it shows

- **The patch builds, runs and pops correctly.** The after build went through ten pushes and
  pops of Albums with no crash. Every pop logged its line with dispatch, first frame and settle.
  The stack's transition events therefore still reach JS, and #1600's timing still settles. The
  end screenshot shows Home drawn normally after the pops.
- **No gain shows on this emulator.** The part of a Library pop after its dispatch is 454 ms after
  against 409 ms before at the median. The after build's longest UI gap is longer (950 against
  533 ms). This may be an order effect, but that is unverified: the after build ran first, right
  after the seed, while Home's background reads were still heavy ("content 12–19 s" on its first
  launches).
- The weak emulator draws on the CPU (swiftshader). It rasterises every frame in full, so keeping
  a display list saves little there. The spec says the same of #1566: only the Xiaomi can show this
  gain. The gain should be in the Xiaomi's "Pop to /" UI gap of 200–233 ms.

## Slower than 0.93.0

- **Albums › Library, first frame, before and after alike:** JS first frame 548 (before) and 477
  (after) against 448 ms on 0.93.0 at the median. After is 29 ms slower, with a far worse p90
  (1600 against 656). #1608 found the same gap on the integration branch (360 against 233). The
  patch doesn't close it on this emulator.
- **Albums › Library, longest UI gap (after):** 950 ms against 517 ms on 0.93.0.
- **Push to Albums, JS first frame (after):** 988 against 592 ms on 0.93.0. The patch doesn't
  touch a push's first frame, except that the covered screen now plays its exit tween by hand
  (20 ms with no animation).

## Not measured, for the family session

- **The re-tap pop.** Session 1's re-tap steps failed: a Windows Python got an MSYS path. They are
  fixed in `measure.sh`. The step is: Playlists tab › open a playlist › tap Playlists again. Look
  for `Slow pop to /playlists from /playlists/playlist/<id>` lines; the old path never logged one.
- **Memory with a screen pushed** (the cost of the kept display lists): `meminfo-settings.txt` and
  `meminfo-albums.txt` per build. With nothing pushed, Home read 317 MB PSS after, 347 MB before
  and 277 MB on 0.93.0 (one reading each).
- **Whether "(tabs)" stays attached and invisible under a push.** `measure.sh` saves
  `hierarchy-albums.txt` (`dumpsys activity top` with Albums pushed). Under "(tabs)"'s
  `ScreensCoordinatorLayout`, look for visibility `I` with this build and no such view with
  `under=0`.
- **A ready session:** `C:\w\1577-1609-out\session2.sh` runs before, then after, on the first
  session's seed. That order rules out the order effect above. Its APKs are
  `C:\w\1577-1609-out\{after,before}\wave.apk`, on the full build `C:\w\1577-1609-out\full\wave.apk`.
  It was dequeued unrun, by the owner's one-session rule.
- **Full effects (the slide)** and the Android back gesture: not run. Wave handles back in JS
  (`gestureEnabled: false` on Android), so Back goes through the same pop. Under the slide, the
  covered screen plays `rns_default_enter_out` by hand and is drawn under the new top, since no
  disappearing child reverses the drawing order. This needs a look on a phone with Full glass.
