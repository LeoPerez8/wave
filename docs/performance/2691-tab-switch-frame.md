# The new tab's first frame (#2691)

Emulator results, `wave-marquee`, fast profile. No new device run was made for this note: it scores
runs already recorded for `2691-speed-report.md` and `2254-fast-ab.md` again. The PC's GPU draws the
emulator's frames, so none of this says what a phone's GPU pays for glass.

## The earlier "first frame" was not the new tab

The runner's `firstFrameMs` is the first frame of any kind to finish after the lift
(`scripts/perf/metrics.ts:56`). On a tab switch that is usually the press feedback. With the press
animation off, it equals the tab's own frame. The app's interaction mark has the tab's own frame
(`drawMs`), and `perf.ts ab` now reports it as "Tap to the new screen drawn".

2.23.2-ti, from the lift, medians in ms with the middle half in brackets:

| Variant                   | Runs | Switches | First frame of any kind | New tab drawn | p, tab drawn against shipped |
| ------------------------- | ---- | -------- | ----------------------- | ------------- | ---------------------------- |
| As shipped                | 2    | 18       | 124 (102-171)           | 175 (140-210) |                              |
| No glass                  | 2    | 18       | 70 (50-93)              | 137 (116-190) | 0.175                        |
| No slide, no glass        | 3    | 27       | 64 (49-86)              | 134 (115-165) | 0.037                        |
| Those and no press motion | 2    | 18       | 118 (99-147)            | 120 (99-149)  | 0.007                        |

- **Switching off glass, slide and press motion together leaves 120 ms, 31% less.** Halving 175 ms
  needs about 88, so these three costs cannot give it, even with the looks given up.
- Glass does delay the first response to the tap (124 to 70 ms, p < 0.001). Why is not known: these
  runs kept no per-frame times. Its effect on the tab's own frame is not established.
- From React's commit to the tab's frame, glass changes nothing: 77 ms with it, 80 without (p 0.907).
- The press motion lengthens that part from 48 to 73 ms (p 0.005, slide and glass off). The likely
  reason is that a press frame is already being drawn when the commit arrives. The whole time from
  the lift did not change measurably (134 against 120 ms, p 0.259).
- As shipped, the medians are 39 ms from the lift to JavaScript's handler, 79 ms to the commit and
  175 ms to the tab's frame.

These runs were not all alternated, and taps from one run are not independent, so real p values are
higher.

## Two older verdicts on the new number

| Comparison                                        | A, ms         | B, ms         | p    | Switches A / B |
| ------------------------------------------------- | ------------- | ------------- | ---- | -------------- |
| 2.17.2-ti against 2.23.2-ti, 3 arms a side        | 166 (124-229) | 173 (122-280) | 0.97 | 27 / 27        |
| `main` against #2254's integration, 6 arms a side | 109 (88-127)  | 99 (88-122)   | 0.34 | 106 / 108      |

#2254's integration has `ui-switch`, which shows a kept tab before JavaScript hears the tap, along
with native Home and other switches. Its recorded "+28% to the first frame" compared a press frame
with a tab frame. On the tab's own frame there is no difference, and Home still settles later (1,053
against 450 ms), so `ui-switch` stays off. The two rows come from different emulator sessions and
cannot be compared with each other.

## Context walks: not worth it

- `NavigationPendingContext` is read only by expo-router's `unstable_useIsNavigating`, which Wave
  never calls. `PendingIntentsContext` is read only by `RoutingQueueDrainer`.
- `TransitionProgressContext` is read only by react-native-screens' `useTransitionProgress`, which
  neither Wave nor expo-router calls.
- The routing queue's walks take 6.4 ms a switch at the median (24 switches, instrumented build),
  mostly between 30 and 160 ms after the tap. That is under 4% of the 175 ms, and too small for an A/B
  of this size to find. `TransitionProgressContext` takes about 0.9 ms.
- Both providers sit inside the libraries, so removing the walks needs a patch to each. A weak
  phone's processor would pay more than 6.4 ms, but how much is not measured.
