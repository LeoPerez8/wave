# #1557 A weak phone keeps its hidden tabs the way it measures fastest

Ticket #1557, part of spec #1549. Branch `feat/1557-weak-hidden-tabs`, based on
`feat/1549-weak-phone` at `952d197a0` (with #1550 to #1556, #1558 and #1559).

Each number below says where it comes from: **Xiaomi** (the weak reference phone, Xiaomi
25118PC98G, Android 15, "Phone effects: simple", Wave 0.98.1-ti, its owner's Library), or
**emulator**. Nothing here comes from the S24+, which wasn't connected.

## Result

The choice now follows the measured phone-effects verdict (#1357), the one the session started
from, and never the owner's Full glass (#1538):

| Measured verdict           | Hidden tabs                                    | Since |
| -------------------------- | ---------------------------------------------- | ----- |
| Full (strong), or none yet | `detach,display-none,thaw,retain=5`, as before | #1535 |
| Simple (judged weak)       | `detach,display-none,freeze,retain=5`          | #1557 |

A weak phone whose owner turned Full glass on (the Xiaomi, per #1560's session) still freezes its
hidden tabs: Full glass brings back the glass and the tab slide (#1551), not the cost of an
unfrozen Home's return. A weak phone's re-check session, which draws the full effects to measure
them again, also keeps `freeze` until the new verdict, from the next start. A phone not measured
yet keeps `thaw`, the full effects' default, as it draws them.

The app log writes the choice once at start, under `WaveTabs`, next to the `Phone effects:` line:

```
Hidden tabs: detach,display-none,freeze,retain=5 (the default for the measured verdict: simple)
```

Before a verdict it ends `(the full effects' default: no verdict measured yet)`. A bundle built
with `EXPO_PUBLIC_WAVE_TABS` still wins over either default, and its line says so (`this
bundle's EXPO_PUBLIC_WAVE_TABS over the default for the measured verdict: simple`).

## Why `freeze`: the evidence

#1535's comparison couldn't be played on the Xiaomi:

- **The installed release can't switch.** `EXPO_PUBLIC_WAVE_TABS` is inlined into the bundle at
  build time. 0.98.1-ti has no setting, debug flag or link that changes how hidden tabs are kept,
  and a different build can't be installed on the Xiaomi (it would need an uninstall, which deletes
  its user's data). So the phone runs only `detach,display-none,thaw`.
- **Touches were refused again.** On 28 November at 18:15 the runner's first tap failed with
  `INJECT_EVENTS` (`perf.ts run --read-only --scenario tab-switch`), so MIUI's USB debugging
  (Security settings) was off again. No tab-switch run with touches was possible, and Wave's
  logcat held no `Tab to …` lines to read instead.

What there is, all Xiaomi:

| Choice                                      | Longest UI gap on a return to Home                            | Tab switch: response / first frame | Source                                    |
| ------------------------------------------- | ------------------------------------------------------------- | ---------------------------------- | ----------------------------------------- |
| `detach,display-none,freeze` (before #1535) | 150 to 180 ms                                                 | 187 / 251 ms                       | the owner's exported logs, 26 to 28 Nov   |
| `detach,display-none,thaw` (0.98.1-ti)      | 416 to 516 ms; one frame of 477 to 656 ms (median 528) traced | 251 / 300 ms                       | the owner's log; #1550's 9 traced returns |
| `keep-layout`, `keep-layout,thaw`, `attach` | not measured                                                  | not measured                       | no build on the phone carries them        |

Memory, Xiaomi, 0.98.1-ti (`thaw`), 28 Nov 18:16, Wave in front on Home after its user's own use:
1,139 MB PSS (559 MB of it swapped), native heap 220 MB, 14,170 views. #1550 read 1.1 GB and
13,401 views. No frozen build's PSS on the Xiaomi exists to set beside it. A frozen tab keeps the
same views and tree as a thawed one (react-freeze suspends rendering, it unmounts nothing), so
`freeze` isn't expected to cost memory, and #1535's emulator runs found the same (PSS 434 to
644 MB frozen against 427 to 459 MB thawed, within the emulator's run-to-run swing).

The old and new rows aren't the same build: between them came #1534 (no navigator renders in
the tabs), #1536 (the slide after the first frame) and the rest of #1528. Those changes cut work
on the switch, so they don't explain a gap that grew from 150–180 to 416–516 ms. Library's switch
didn't move (117–132 ms in both logs), which fits a cost that grows with the tab's tree.

What #1550's traces say the gap is, on `thaw` (Xiaomi): Home's `Screen` re-attached to the window
in `UPDATE_PROPS` (190 to 265 ms) and then all of Home redrawn (`Record View#draw` 245 to 341 ms,
343 `ReactTextView.onDraw`), both in the one frame that shows Home. Layout is 0 to 4 ms. Against
the other choices:

- **`keep-layout` and `keep-layout,thaw`** keep the tab detached, so both the attach and the
  redraw stay (a view taken out of the window loses its display list). They only skip layout,
  which the trace puts at 0 to 4 ms. Nothing in the trace says they would help.
- **`attach`** leaves the hidden tab in the window but `display: none`. On Android this build of
  React Native keeps a `display: none` subtree mounted (`useTraitHiddenOnAndroid` is off), so its
  views are laid out at zero size and get their layout back, and are redrawn, on every show. On
  the emulator it was the only choice that laid the tab out on every switch (54 of 54) and that
  rendered Home in the background most (78 `by rendering index` blocks), and its response and
  `tab.commit` were the latest (#1535).
- **`freeze`** is the only choice with a Xiaomi number better than `thaw`'s, by about 250 ms of
  UI thread on each return to Home. Why it is cheaper there isn't established: react-freeze
  reveals the tab in the same commit that sends `activityState` 2, so the attach and the redraw
  still come in one commit. No trace of a frozen build on the Xiaomi exists to show where the
  difference goes, and the two logs differ by more than this choice (above). The emulator's 38 ms
  first-frame cost of unfreezing (#1535) is the price, and on the Xiaomi it is far smaller than
  what the logs say it saves.

So the weak phone's default is `detach,display-none,freeze`. A strong phone keeps `thaw`: #1535
measured it faster on the emulator, and the owner's S24+ log on 0.98.0-ti shows returns to Home
at 81 ms (max 138) with it. Nothing from the S24+ says otherwise.

## Emulator

**No emulator number.** The perf build of `4cc9ec6f1` (x86_64, `EXPO_PUBLIC_WAVE_PERF=1`) failed
on the PC on 28 November, from a short-path worktree (`C:/w/1557`, its own `pnpm install`,
JDK 17.0.20.1), after 4 min 44 s. It hit Windows' path limits as #1556 and #1558 did, this time
in pnpm's own folder names: `ninja: error: mkdir(CMakeFiles/expo-updates.dir/C_/w/1557/node_modules/.pnpm/expo-updates@58.0.20_expo@5_…)`,
and `react-native-screens`' `build.ninja` "still dirty after 100 tries". A short checkout path
isn't enough. A build needs Windows long paths enabled for ninja, or a shorter pnpm virtual store
(`virtual-store-dir`), or a Linux or macOS machine. The worktree was removed afterwards.

The weak-phone emulator profile (#1559) isn't calibrated either, so its runs wouldn't have picked
the weak phone's choice. They would have checked that `freeze` costs no more than #1535 measured.

## Nested routes, scroll positions and a re-tap

Under the weak phone's choice (desktop tests, `chrome/tabRenders.test.ts`, with a stand-in for
react-native-screens' freeze):

- a switch between kept tabs renders neither the tab left nor the tab shown;
- a hidden tab is frozen and the shown one isn't (and under the full effects none is);
- a tab comes back on its pushed screen (two screens deep), rendering nothing for the switch;
- a tab whose params changed while hidden renders nothing while hidden and once as it shows;
- a re-tap's pop renders that tab once, back at its root.

Scroll positions aren't React state: a frozen tab keeps its native views and their scroll offsets
as a thawed one does, and before #1535 every phone ran frozen tabs (#1358). Not checked on a
device for this ticket.

## What changed

- Core (`packages/core/src/tabScreens.ts`): `defaultTabScreens(effects)`, and
  `parseTabScreens(value, effects)` starts from it. `tabScreensEffects(verdict)` gives the
  measured verdict's effects (`full` before one). `tabScreensLine` is the startup line.
- App (`apps/mobile/src/chrome/tabScreens.tsx`): `TAB_SCREENS` comes from
  `tabScreensEffects(measuredVerdict())`, the verdict the session started from
  (`glass/phoneEffects.ts`), not `phoneEffects()`, which counts the owner's Full glass. `renderTabScreens(kept, screens)` takes the choice, `TAB_SCREENS` by default.
  `logTabScreens` writes the startup line, called from the root layout after the phone effects
  start.
- Guards: `perf/memoryGuards.test.ts` keeps the strong phone's `thaw`, the weak phone's `freeze`
  (still detached, `display-none`, pausing, stacks frozen), `TAB_SCREENS` following
  `measuredVerdict()` and not `phoneEffects()`, the tab slide still on `usePhoneEffects()`, and
  the startup line's call. Core's `tabScreens.test.ts` checks a weak verdict with Full glass on
  still freezes.
- `docs/spec.md` › Performance rules, 2.

## What the next logs should show

- **Xiaomi, on the `ti` release that carries this:** `Hidden tabs: detach,display-none,freeze,retain=5
(the default for the measured verdict: simple)` after `Phone effects: simple (…)` or
  `Phone effects: full (turned on by the owner)`, and the longest UI gap on a
  return to Home back near 150 to 180 ms (or lower, with #1556's lighter Home), against 0.98.1's
  416 to 516 ms. The switch's first frame may rise by a few tens of ms (the emulator's 38 ms).
- **S24+:** `Hidden tabs: detach,display-none,thaw,retain=5 (the default for the measured verdict: full)`, and its
  numbers as on 0.98.0-ti.
