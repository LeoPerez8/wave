# #1617 What a return to Home re-runs, and the theme colours it stops re-subscribing

Ticket #1617, part of spec #1599 (navigation family, integration branch
`feat/1599-navigation-from-lift`). Branch `feat/1617-home-row-effects`.

**Every number below is an emulator result**: one session on the weak-phone emulator profile, with
an instrumented build. The Xiaomi wasn't measured, so **the Xiaomi criterion is unverified**. This
ticket's change wasn't measured on the emulator either: the before/after comparison against 0.93.0
and `main` is left to the family session (see "For the family measurement").

## The profile (before the change)

### Why it isn't a Hermes sampling profile

A release build can't start Hermes's sampling profiler. The APK has the Java class
`com.facebook.hermes.instrumentation.HermesSamplingProfiler`, but not its JNI library
(`jsijniprofiler`): `libreactnative.so` registers no `dumpSampledTraceToFile`. Reaching the
profiler that `libhermesvm.so` carries would take a C++ hook and a full native build. A debug
build runs a different bundle and isn't representative.

So the profile is an instrumented one, and it answers the ticket's questions directly. A patch,
applied to the bundle of the profile build only, times each fiber's own work in React's Fabric
renderer:

- the hook layout effects;
- class `componentDidMount` / `componentWillUnmount`;
- ref attach / detach.

It times them in every commit that shows a frozen tree again (React's
`recursivelyTraverseReappearLayoutEffects`) or hides one (`…DisappearLayoutEffects`), keyed by
component and by the nearest `RenderCost` (a Home section). It also times each commit's mutation
and layout phases and `completeRoot`, and writes `[wavefx]` lines to `wave.log` through
`console.warn`. The script is `C:\w\1577-1617-out\fxpatch.py`; `fxsum.py` and `fxagg.py` read the
lines.

**What the instrument costs.** It adds two clock reads per fiber and a section lookup. That roughly
doubles a reveal on this profile: its median was 791 ms instrumented, against about 550 ms for the
whole commit in #1590's uninstrumented runs. A trivial call (an empty effect list) reads 12–15 µs
here, so treat per-call times as relative, not absolute.

### The session

- **Emulator.** AVD `wave-marquee`, weak profile, `emulator-5684`, inside
  `~/.wave/weak-slot-fifo.sh` (slot 1, two host CPUs of its own). 30 November 2026, 10:11 to
  10:39 local time.
- **Seed.** `scripts/perf/seed.ts`, started twice (150 s, then 90 s), the database and the
  key-value store saved and restored before each build, with the weak verdict (`simple`) set. The
  seed has no cover art, so every cover draws `Artwork`'s placeholder icon.
- **Builds.** The integration tip `54cd06e31` with the instrument, repacked onto #1601's full
  x86_64 perf build (`C:\w\1577-1601-out\full.apk`, which has #1600's native UI-frame stamp):
  - the weak phone's default hidden tabs (`freeze`);
  - `EXPO_PUBLIC_WAVE_TABS=ui-switch` (#1601).
- **Steps.** `perf.ts run --scenario tab-switch --iterations 3`: Home, Library and Playlists in
  turn, with 12 returns to Home per build.

### A return to Home is one pass over about 8,800 fibers

Under `freeze`, each of the 12 returns to Home was one reveal. Each of the 13 times Home was left was
one hide, in the commit of the switch away.

| Per return to Home (12) or leave (13) | Reveal (return) | Hide (leave) |
| ------------------------------------- | --------------: | -----------: |
| Median / p90, ms (instrumented)       |     791 / 1,117 |  858 / 1,022 |
| Own work timed, median ms             |             301 |          263 |
| Fibers visited (timed calls), median  |           8,759 |        8,814 |

**Leaving Home costs as much as coming back.** The hide runs every layout effect's cleanup, every
`componentWillUnmount` and every ref detach in the same tree. It lands in the switch to Library or
Playlists, not in the return.

**No single effect is the cost.** The largest buckets per return, as instrumented ms (calls):

| What                                                                    | Calls |  ms |
| ----------------------------------------------------------------------- | ----: | --: |
| Layout effects of `View` wrappers (Uniwind's `View` and React Native's) | 1,600 |  74 |
| Ref attach on `RCTView` (Reanimated's and Pressable's view refs)        |   818 |  45 |
| react-native-svg: `Path`/`G`/`Svg` mount and refs, `RNSVG*` refs        | 2,800 |  89 |
| Layout effects of `Text`                                                |   449 |  25 |
| `AnimatedComponent(Pressable)` / `(View)` `componentDidMount`           |   140 |  33 |
| Legend List's `ContainersLayer2` (5 cover rows)                         |     5 |  51 |
| `useThemeColor` readers' layout effects (`useCSSVariable`, see below)   |  ~254 | ~21 |

Some things a reveal doesn't re-run at all, because they live in passive effects, which React
keeps while a Suspense-frozen tree is hidden:

- the swipe gesture's setup (Gesture Handler 3's `usePanGesture`, `NativeDetector`);
- Reanimated's `useAnimatedStyle` mapper and `useSharedValue`.

The press motion of `Press`, and `SwipeableRow`'s uncovered edges, already mount only on the first
touch (#1423).

### Per section and per song row

| Section's reveal (median) | Fibers | ms (instrumented) | Song rows |
| ------------------------- | -----: | ----------------: | --------: |
| Discover                  |  2,442 |               101 |         0 |
| Favorites                 |  1,679 |                49 |        10 |
| Most played               |  1,671 |                30 |        10 |
| New releases              |    418 |                16 |         0 |
| Recently added            |    369 |                14 |         0 |
| In your orbit             |    727 |                13 |         0 |
| Recently played           |    434 |                 9 |         0 |
| Most played albums        |    381 |                 8 |         0 |
| Most played artists       |    256 |                 7 |         0 |

**One song row is about 168 fibers.** These are counts per row in Favorites:

- **6 SVG icons**, each a tabler component over `Svg`, `G` and two or three `Path`s, with their
  native views. That is about a third of the row's fibers. The icons are:
  - the swipe backdrop's two sides (`BackdropSide`);
  - the star;
  - the cover placeholder (the seed has no covers);
  - and others.
- **About 15 `View`s**, each two components (Uniwind's wrapper and React Native's) over the native
  view.
- **3 `Text`s**.
- The `Press` and `SwipeableRow` animated views.

**The cost is the number of fibers Home keeps mounted, not work any row does again.** A return
re-runs the bookkeeping of every component under Home (an effect list walked, a ref set, a class
lifecycle called) and a hide undoes it. Halving one effect type moves little. That is why #1590's
halving of the tile effects didn't shorten the commit.

### Under `ui-switch` nothing re-runs

The `ui-switch` build wrote no `[wavefx]` line in its whole session. Home, Library and Playlists
stay attached, laid out and unfrozen (#1601), so a return neither reveals nor hides a tree. The
app log's timing line for the same builds (`routes.py`, median / p90, ms) shows the difference.
Both builds carry the instrument, but `freeze` pays for it on every reveal and hide, so this
overstates the gap:

| Build     | Step            |   n | JS waited | Response | First frame |       Settled |
| --------- | --------------- | --: | --------: | -------: | ----------: | ------------: |
| freeze    | Tab to /        |  12 |    29/149 |  140/711 | 625 / 1,500 | 1,650 / 5,000 |
| ui-switch | Tab to /        |  12 |     21/86 |   98/344 |   135 / 328 |     266 / 727 |
| freeze    | Tab to /library |  13 |    35/333 |  111/457 | 325 / 1,600 | 1,200 / 2,500 |
| ui-switch | Tab to /library |  13 |    18/177 |   75/349 |   122 / 686 |     329 / 916 |

## What changed

**`useThemeColor` follows the theme once, from the root, instead of once per component.**

- Before, each component reading a colour token called Uniwind's `useCSSVariable`. Its layout
  effect read the token's value again and subscribed to Uniwind's theme and variable listeners:
  two closures, a `Map` and two `Set` adds. A reveal re-ran that in every reader, and a hide
  unsubscribed it.
- Readers on Home: about 254 per return, mainly `Artwork` (71), `SongCover` (57), `BackdropSide`
  (40), `SongCard` (34) and `SongRow` (20). They were the costliest layout effects per call:
  140–210 µs instrumented, against about 46 µs for a plain `View` wrapper.
- Now `useThemeColorSource()`, first in the root layout, reads every token
  (`THEME_COLOUR_NAMES`) with one `useCSSVariable` call. It publishes them into Core's
  `createThemeColourBook`, and tells the readers in its commit.
- A reader follows the book with `useSyncExternalStore`. That subscription is a passive effect,
  which a reveal doesn't re-run and a hide doesn't drop.
- A theme change while Home is frozen renders the readers once Home shows again, as before.
- The colours are the same: the same tokens, the same values, and `transparent` where Uniwind has
  no string value.

Expected effect on the emulator: about 20 ms (instrumented) of a return's reveal, plus the matching
unsubscribes when Home is left. That is a small part of the ~550 ms commit. **This change alone
won't bring a return to Home's commit under 0.93.0's 336 ms.**

### What the profile says to do next (not done here)

The smallest change that shows Home's rows without re-running their effects is to **not freeze
Home**. Two ways already exist as Settings › Developer choices:

- `home-overlay` (#1572): Home alone stays attached and unfrozen while another tab shows.
- `ui-switch` (#1601): Home and the two latest tabs stay attached; the profile above shows no reveal
  or hide at all.

Both keep Home's views in the window: #1601 measured about 15 MB of PSS for `ui-switch`. Making
either the weak phone's default is #1572's and #1601's call, and needs the family measurement's
numbers on a return to Home and on the switch away from it.

Cutting fibers per row is the other lever:

- **SVG icons.** Each draws `Svg`, `G` and one class component plus one native view per `Path`. A
  row draws six of them, and two are the swipe backdrop's stand-in, which shows only during a
  swipe. A one-view icon would cut about a third of a row.
- **Wrapper components.** Uniwind and React Native each wrap every `View` and `Text` in a component
  of their own.

Neither is done here: both change how a row is drawn, and the ticket asks for the same look.

## How 0.93.0 compares

Between `v0.93.0-ti` and this branch, Home's song rows barely changed:

- `SongRow`, `useSongRows`: unchanged;
- `SwipeableRow`: the held-touch check moved into the gesture's `enabled`;
- `Press`: long-press timing (#1555).

No library version changed. So 0.93.0's rows did no cheaper work on a return, and there was no row
code to bring back. The difference in the commit (336 against about 550 ms in #1590) has to come
from what else Home mounts now, or from how its tabs are kept. Telling those apart needs this
instrument run on a 0.93.0 build in the family session.

## Tests

- Core: `packages/core/src/themeColourBook.test.ts` (7 tests):
  - the token list;
  - colours in the asked order, with transparent fallbacks;
  - the revision moving only on a change;
  - a stable answer for the same names.
- App: `apps/mobile/src/theme/useThemeColor.test.ts` (5 tests):
  - the same values and API as before;
  - a theme change reaching readers;
  - only the root following Uniwind;
  - a frozen reader shows the theme it missed when it shows again;
  - a reader shown again without a change renders nothing.
- Swipe actions, press feedback, selection and long-press menus on Home's rows: this change touches
  none of their code, only where a row's colours come from. **Not checked by hand on a device.**

## Criteria

| Criterion                                                                    | State                                                                                                |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| The profile's findings in this note before the changes                       | Done, above (instrumented, not a Hermes sampling profile: see why).                                  |
| Swipe actions, press feedback, selection and long-press menus work as before | Their code is unchanged. Not checked by hand.                                                        |
| A return to Home's commit below 0.93.0's (~336 ms) on the weak emulator      | **Not met by this change on its own** (about 20 ms of ~550). See "What the profile says to do next". |
| Measured against 0.93.0 and `main` with #1600's timing line                  | **Left to the family session.**                                                                      |
| Decision logic in `packages/core`, tested through its public API             | Done: `createThemeColourBook`, `THEME_COLOUR_NAMES`.                                                 |

## For the family measurement

- **Before/after on a return to Home.** Look at:
  - `Slow tab to / …` lines (`python -I C:\w\1577-1601-out\routes.py wave.log`), first frame and
    settled;
  - the `render.span` marks `HomeSection(…) shown again` in a perf build;
  - the switch away from Home (`Slow tab to /library`, `/playlists`), which pays the hide.
- **Where the commit goes.** Repack any build with the instrument:
  - `C:\w\1577-1617-out\repack.sh <worktree> <out> <full.apk> EXPO_PUBLIC_WAVE_PERF=1 …` applies
    `fxpatch.py` to the bundle before Hermes compiles it (`FXPATCH=0` skips it).
  - Then `python -I fxsum.py wave.log` lists each reveal and hide.
  - `python -I fxagg.py wave.log reveal` (or `hide`) aggregates the returns to Home.
  - On a 0.93.0 build, this would show what its 336 ms commit mounts that today's ~550 ms one
    doesn't.
- **Not freezing Home.** Compare `freeze`, `home-overlay` and `ui-switch` on the return to Home and
  on the switch away from it, with memory (`dumpsys meminfo`), before either becomes the weak
  default.
- **Ready scripts** in `C:\w\1577-1617-out`:
  - `run-session.sh` runs `session.sh` inside `weak-slot-fifo.sh`: boot `emulator-5684`, install,
    seed, measure each variant, shut down.
  - The steps are `repack-all.sh`, `install.sh`, `seed.sh` and `measure.sh`.
  - Point `VARIANTS` and the APK directories at the family's builds.
