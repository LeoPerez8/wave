# #2245 experiment log

Every attempt under spec #2245, kept or reverted, with what it taught. Each ticket keeps its own
section. Lab numbers come from the weak emulator profile (`docs/agents/emulator-checks.md`);
field numbers stay **Pending** until phone logs from a release that carries the change arrive.

## #2247

Baseline: `feat/2245-native-perf` at `1752139fe` (#2237 and #2239 merged). No emulator session ran
before merge (the lab is taken by #2254 and the review QA sweep), so every lab and field column
below is **Pending**. The counts come from tests that model the phone's mechanism, named in each
entry.

### 1. Threshold-only native visibility surfaces: kept

**Hypothesis (ticket):** `NativeVisibilitySurface` ran an animated-props and an animated-style
worklet on every spring frame of opening/closing Now Playing and turning Player↔Queue.

**What the code actually did:** neither worklet followed the spring. Both called a nested
`visible` worklet, so their closures were `[visible, target, page, …]`. Reanimated subscribes a
mapper only to shared values found in its closure (arrays and plain objects are scanned, functions
are not). It never subscribed them to the sheet offset or the page position. They re-ran only
when a React render restarted them (each render made a new `visible`), or when `target` changed.
So presentation, touch targeting and accessibility followed the next JS render after a crossing,
not the crossing itself. It mostly worked on phones because the sheet and the pages re-render
as they start and settle.

**Change:** one `useAnimatedReaction` per surface reads the value, boundary and target from its
own closure and writes a `stands` shared value (hidden, shown, active) only when it changes. The
props and the style read `stands` alone. With the native `surfaceActive`, JS no longer sends
`importantForAccessibility`: `TabSurface.syncFocus` already owns it. Kotlin `TabSurface.present`
no longer sends its own `TYPE_WINDOW_CONTENT_CHANGED`. Android already reports the
accessibility or visibility change it makes.

**Measured (tests, same scenarios before and after):**

| Per interaction                                                                  | Before                      | After                                                     |
| -------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------- |
| Open (25 spring frames, 3 sheet re-renders): mapper restarts (UI-thread hops)    | 4                           | 0                                                         |
| Open: mapper runs                                                                | 2 (only from restarts)      | 27 (one 3-read reaction per frame + 2 at the crossing)    |
| Open/close: props + style sends                                                  | at the next React render    | 2, in the crossing frame                                  |
| Close: player `presented` after reaching the bottom, until the next React render | stays `true` (touch target) | `false` in that frame                                     |
| Player→Queue turn: Queue presented during the turn without a React render        | never                       | first frame past 0                                        |
| Window-content a11y events, opening the drawn player                             | 2                           | 1                                                         |
| Window-content a11y events, showing a tab                                        | 2                           | 1                                                         |
| Window-content a11y events, a Queue page appearing while not the target          | 3                           | 2 (Android's own visibility events, same as a plain view) |
| Repeated `present`/`activate` on a spring's other frames                         | 0                           | 0                                                         |

Sources: `apps/mobile/src/native/nativeVisibilitySurfaceThreshold.test.ts` (Babel's worklet plugin
plus a Reanimated mapper model, `mappingReanimated` in `src/perf/renderHarness.ts`; the "before"
column is the same file run against `1752139fe`'s component) and the Kotlin
`SurfaceAccessibilityTest` (Robolectric's `AccessibilityManager` records; "before" is the same
test against `1752139fe`'s `TabSurface`).

**Verdict:** kept. It fixes a correctness gap (touch-through and presentation waited on JS), so
the KEEP/REVERT timing rule doesn't decide it. The added per-frame cost is one small reaction per
surface (three reads, no allocation, nothing sent), against two object-building mappers that used
to restart on every re-render. Lab: Pending (paired weak-emulator Now Playing open/close and
Queue turn, Input / Processing / Presentation). Field: Pending.

**Lessons:**

- A worklet that calls another worklet doesn't subscribe to that worklet's shared values. Read
  shared values in the closure of the worklet Reanimated maps (`useAnimatedStyle`,
  `useAnimatedProps`, a reaction's `prepare`). The tests now build components with the real worklet
  plugin (`loadWithStubs(..., { worklets: true })`), so this shows on the desktop.
- On native, Reanimated ignores a hook's dependency array: the closure is the dependency list.
  #2239's `deps` changed nothing on a phone, since `visible` was new on each render anyway.
- `View.setImportantForAccessibility` and `setVisibility` already post a throttled window-content
  change. An explicit event on top only doubles it.

### 2. Instant Related drag readiness: kept, lab Pending

**Before:** a drag up from the player set Related's panel position on the UI thread from its
first frame. But the panel only mounted after `relatedRiseBegan` crossed to JS
(`scheduleOnRN` → `setRelatedMoving` → render → Fabric commit). Until that commit there was no
view to move, so the panel appeared mid-drag at the finger's current place.

**Change:** Core's `nowPlayingRelatedMount` keeps the panel (the sheet's ground, out of sight below
the sheet, no touches, hidden from screen readers) mounted while Now Playing's panes are warm
(`warmPanes`: from the sheet settling open until a memory warning or 4 s after a close). Its songs
and their YouTube Music reads still mount only with the drag or on Related. YouTube Music off, or
nothing playing, mounts nothing.

**Measured:** JS round trips between the drag's first frame and a panel that follows it: 1 → 0
(`nowPlayingScreens.test.ts`, `nowPlayingRelatedMount`: warm, the panel is mounted with no drag).
Frames until the panel follows the finger: Pending (weak-emulator drag-up trace).

**Verdict:** kept pending the lab run. If the paired drag-up runs show no gain beyond variance,
revert it. Its memory cost is one panel of ground views while warm, released with the Queue.

### 3. Idle pre-warm after a song change: gap filled

#2237 already did most of part 1. Closed, a song change only restarts a 400 ms wait. The
catch-up then renders the player's song, details, palette and gradient out of sight on the
drawn-hidden sheet. That render also hands the new cover's URI to the player's `expo-image`
view, which loads it while the sheet sits drawn below the screen. A newer change cancels the
wait, and opening sooner reads the store in the open's first commit. Track details and palette
stay warm through `playingTrackDetails`. The ticket's Fresco prefetch wasn't added: the player's
cover isn't a Fresco view, and the drawn catch-up already loads it.

**Gap:** the catch-up timer fired regardless of the owner's finger. It could render and draw the
whole player in the middle of a scroll, drag or hold.

**Change:** `closedCatchUpWaitsFor(fingerDown)`. With a finger down (a native scroll's takeover
counts until `takeoverMs`), the catch-up waits for the lift and then for another 400 ms of quiet,
so a fling's motion settles first. A song change during that wait still catches up once, on the
newest song (`closedFollow.test.ts`).

**Measured:** catch-up renders under a held finger: 1 → 0 (tests). Lab: Pending.

### `TabSurface.present` after the #2250 × #2237 merge: verified

`TabScrollTest.aTabSurfaceRestoresOnceAndItsNextAppearanceKeepsTheOwnersScroll` and
`hidingTheNativeSurfaceCapturesItsResolvedScrollContainer`: the hide captures while the tab still
shows, the saved offset is restored once, and the next appearance restores nothing over the
owner's scroll. `PlayerTargetTest` still keeps the drawn-hidden player `VISIBLE` while it lets taps
through.

## #2249 review

**Tried and kept:** SQLite-backed release answers with a durable migration marker, conflict-safe legacy import, bounded batched reads, and an LRU memo capped at 2,000 keys. Cache keys are Core's `releaseAnswerKey`; answers are device-local and therefore survive account and Library changes. `put` updates one key and notifies only when the answer changes; `remove` deletes and invalidates that key. A playlist warm fills only uncached keys, and a write made while its read is in flight wins. The old key-value keys are removed only after database import and readback commit.

**Query audit:** `EXPLAIN QUERY PLAN` in `releaseDates.test.ts` asserts indexed `SEARCH` on the `release_answers` primary key. A 1,000-key read uses two statements of at most 500 bind values each. Reads use the replay connection when provided; no synchronous per-key or whole-table read remains in the answer store.

**Measurement (desktop SQL.js, 7 alternating runs):** a 1,000-answer read plus date sort took 72.2 ms median (70.5�106.5 ms) for 1,000 indexed per-key selects, and 9.0 ms median (6.6�10.4 ms) for the batched SQLite path. This is a directional database comparison, not the weak-emulator playlist-open measurement; the KV baseline and phone lab measurement remain **Pending**. No phone or emulator was used for this review batch.

**Lesson:** the batch cuts local query overhead substantially in this fixture. Keep the change pending the weak-emulator and field measurements; if the full playlist-open comparison does not beat variance, revert and log that result.
