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

## #2251 and #2253: review batch A1 (native menu host, Home native view)

Baseline: `feat/2245-native-perf` at `42198e751`. No emulator session ran (the lab is taken by a
weak-emulator benchmark), so Lab and Field are **Pending** for every entry. Counts come from the
JVM and Node tests named in each entry.

### 1. A slow sheet is never dismissed: kept

**Gap:** with `onTiming` set, the host armed a 1 s timer at `show` that dismissed a sheet not yet
laid out. On a weak phone a cold first hold could miss it and the menu vanished. Without
`onTiming` (Library) nothing ended a sheet that never laid out: its veil swallowed touches until
Back.

**Change:** the timer is gone; presentation no longer depends on telemetry. The host now closes a
menu when its origin leaves the window, when its own veil leaves the window, and when a finished
layout pass gave the sheet no height. A slow layout keeps the menu and arms it once laid out.
`NativeMenuHostTest`: `aSlowFirstLayoutNeverDismissesTheMenuWithOrWithoutTiming`,
`aSheetLaidOutWithNoRoomClosesInsteadOfLeavingAVeil`, `aMenuWhoseOriginLeavesTheWindowCloses`.
A presentation with no verified frame is reported at close (`drawMs` absent, marked failed).

**Lesson:** a safety net keyed to telemetry, or to time, punishes the slowest phones most. Key
cleanup to the events that end a menu's reason to exist.

### 2. One host API for following a row's plan: kept

`NativeMenuHost.follow(origin, plan)` replaces four copies (Home shelf, Playlists viewport,
Library, Playlists reference row). `NativeMenuTiming.event` builds the bridge event every target
sent by hand, and `NativeMenus.hostOf(view, fallback)` the Activity fallback React views need.
Callers' own detach dismissals went with the host's origin watch.

### 3. `NativeGestures.next()`: renamed

The sequence numbers taps, swipes and moves as well as holds, so it left `NativeMenus`.
`NativeMenus.nextGesture()` stays as a deprecated alias for `PlaylistViewportHost`, which another
review batch is editing; it moves there when that batch lands.

### 4. Home telemetry only in perf builds: kept

Home sent an `onTiming` bridge event for every applied snapshot in every build, and every hold
registered a `FrameMetrics` listener. JS now passes `timing={PERF_ENABLED}`; without it the shelf
sends no publish or menu marks and opens menus without `onTiming`, so the host watches no frames
(`HomeShelfTest.aHoldReportsMenuTimingOnlyWhenTheShelfIsTimed`, `homeViewportRender.test.ts`).
The decode-and-apply pipeline moved to `HomeSnapshots`: a snapshot decoded while the view is
detached waits and is applied on attach (`HomeSnapshotsTest`).

Bridge events per applied snapshot in a production build: 1 → 0 (tests). Lab: Pending. Field:
Pending.

### 5. Background priority for Home's decoder: kept

Home's decoder ran at default priority, the Playlists worker at background. Both now come from
`ThreadPriority.worker(name)` (`BackgroundThreads`, daemon, `THREAD_PRIORITY_BACKGROUND`;
`HomeSnapshotsTest.theSharedWorkerRunsAtBackgroundPriority`). Lab: Pending.

## #2251, #2252: native Playlists review batch A2

Baseline: `feat/2245-native-perf` at `42198e751`. No emulator session ran before merge (the lab
is taken by #2254's benchmark), so every lab and field column below is **Pending**. What each
change does is proven by Robolectric and `node:test` tests named in each entry.

### 1. Revision-checked deltas: kept

A delta is diffed from the state the worker applied it to. The host now dispatches it only on
that exact base. On an older base it takes the newer state whole; a delta no newer than what the
list shows is dropped. A source attaching a host hands over its state through `show`, which
takes it whatever the host showed before. Before, attaching went through `apply`, and a host
that had shown another source at a higher revision dropped the new source's state, so the list
stayed on the old rows. Tests: `PlaylistViewportSourceTest` (a delta in flight across an attach,
a host switching sources, rebase and drop).

### 2. Sources go with their React context: kept

Sources were kept in a process-wide map until JS released them, so a JS reload left every open
list's dataset in memory. They are now kept per React context (`PlaylistViewportSources.of(appContext, key)`):
the module's `OnDestroy` closes its context's sources, a closed source reaches no list, and a
context collected without closing takes them with it (weak keys).

### 3. Every row's whole menu ahead of the hold: kept, lab Pending

Before, a playlist's song rows had a native plan only within 60 rows of where the list rested or
was touched; a hold elsewhere went to JS for the React menu. Now every row is planned when the
list is published. Core keys a one-song plan by what it turns on (`songMenuKey`,
`ytSongMenuKey`): an album or artists count only as whether Go to leads anywhere. Each key is
planned once (`itemActions`, `ytSongMenu`), and rows sharing it share one menu in the update.
Each row's dated Release Date label travels in its own column (`releaseLabels`), and the host
puts it into the plan. A 10,000-song test playlist publishes 2 menus. Core tests check that
equal keys always plan the same actions over every combination of facts tried. Only rows with
no native menu (unavailable entries) still open the React menu.

**Cost to watch:** the menu memo walks every row when stars, dislikes, downloads or the route
change, building each row's facts and key, without planning a menu. Lab cost on the weak profile
with a 10,000-song playlist: **Pending**. Field: **Pending**.

### 4. Parity with the React menus: kept

- A streamed entry's native menu is `openYtSongActions`' plan (Core's `ytSongMenu`, from
  `ytSongMenuInputsNow`), and a chosen row runs through `ytSongMenuChoices`.
- Release Date says the song's date, as the React menu does.
- Find's `minHeight` reaches the native list as a filler cell under the last row, so the field
  can scroll away over a short result.
- The Favorites Library entry's native menu has its download entries (Download Favorites, or
  Cancel and Pause/Resume while on their way). They are planned from the store's
  `favoritesMenuFacts`, read once per favorites or songs change, never per hold.

### 5. Measured publish cost and an explicit cover key: kept, numbers Pending

`playlists.publish` (JS: rows sent, rows shown, bytes, time to build the delta) and
`playlists.apply` (native: decode, background diff and UI-thread apply, in ms) are marked as
Home's `home.publish` and `home.apply` are. Bytes are counted only in perf builds. The cover's
binding is kept by `PlaylistCoverKey`: URI, decode size, and the artwork revision (the cached
file's content hash). A Fix Song or tag edit writes a new hash path and rebinds the cover; a
rename, star, tick or menu change keeps it. Lab publish and apply costs: **Pending**. Field:
**Pending**.

## #2248: review batch C

**Write tax, measured** (`packages/core/bench/searchWriteTax.ts`, against the catalogue before
#2248 vendored in `bench/before2248/`; 10,000 songs, 7 runs, median, desktop). Lab: Pending (weak
emulator, #2254). Field: Pending.

- Tried: measuring before judging. The lookup doubled the full build (36 → 71 ms) and made a
  200-song scan batch 4× dearer (7.6 → 31.8 ms on a quieter run): any patch of more than one row
  fell back to preparing the whole source, filing all 10,000 entries in a new lookup.
- Kept: scan batches of up to 256 rows go in place like a single edit and file only their rows
  (4.0 ms, under the old 7.5 ms). Downloads were already in place (4.2 → 0.1 ms). The catalogue
  counts entries filed; `searchWriteTax.test.ts` bounds every incremental change by it and by time
  against the build.
- Verdict: kept, no revert. The extra build cost is once per full read, in idle slices; the read
  win is on every keystroke.
- Lesson: count the work an incremental path does (entries filed), not only its time. The time
  looked fine for single edits and hid that batches took the full path.

**Render budget** 16 → 4 ms (`useLocalResults.ts`). Kept: with the lookup a cold keystroke is p50
0.0 ms, p90 2.9 ms on desktop, so a full frame in the render only ever served broad first letters,
which now finish in free turns, complete. Lab: Pending.

## #2250: review batch C

- Bug: `TabScroll` captured an offset only on hide, detach or dispose; the saved-state provider
  returned the stored offsets as they were. If Android killed the backgrounded app while a tab
  showed, that tab came back at its offset from before its last hide.
- Kept: each Activity's scope holds its attached tabs weakly, and the provider reads the shown
  ones' offsets when it saves. Still no scroll listener and no window-wide observer; a hidden tab
  keeps what its hide captured (`TabScrollTest.savingStateCapturesTheShownTabWithoutAHide`).
- Lesson: when a write moves from every event to a boundary, process death is a boundary too.

## #2247: review batch C

- **Related's contents** now mount with the panel while warm (`nowPlayingRelatedMount`'s
  `contents`): the header and the loading look are laid out before the drag. The YouTube Music
  reads still start with the drag (`reads`), so a warm sheet reads nothing it doesn't show.
  JS commits between the drag's first frame and contents that follow it: 2 → 0 (the mount, then
  the layout measure that sized the skeleton rows; `nowPlayingScreens.test.ts`). Frames until the
  contents follow: Pending (weak-emulator drag-up trace). Memory: one header and a page of
  skeleton rows while warm, released with the panel (memory warning, YouTube Music off, 4 s after
  a close); PSS Pending.
- **Closed catch-up hold**: `closedCatchUpWaitsFor(fingerDown)` ran at `NowPlayingSheet.tsx`'s
  module scope and its release was never used. The sheet now holds it in an effect
  (`useClosedCatchUpWaitsFor`), released on unmount; a release while waiting for the lift waits
  for quiet again instead of dropping the catch-up (`closedFollow.test.ts`).
- Not changed: `warm(keys, active, _turn?)` is in `library/releaseAnswerStore.ts`, which another
  lane is rewriting; its unused parameter is left to that lane.

## #2249 review

**Tried and kept:** SQLite-backed release answers with a durable migration marker, conflict-safe legacy import, bounded batched reads, and an LRU memo capped at 2,000 keys. Cache keys are Core's `releaseAnswerKey`; answers are device-local and therefore survive account and Library changes. `put` updates one key and notifies only when the answer changes; `remove` deletes and invalidates that key. A playlist warm fills only uncached keys, and a write made while its read is in flight wins. The old key-value keys are removed only after database import and readback commit.

**Query audit:** `EXPLAIN QUERY PLAN` in `releaseDates.test.ts` asserts indexed `SEARCH` on the `release_answers` primary key. A 1,000-key read uses two statements of at most 500 bind values each. Reads use the replay connection when provided; no synchronous per-key or whole-table read remains in the answer store.

**Measurement (desktop SQL.js, 7 alternating runs):** a 1,000-answer read plus date sort took 72.2 ms median (70.5 to 106.5 ms) for 1,000 indexed per-key selects, and 9.0 ms median (6.6 to 10.4 ms) for the batched SQLite path. This is a directional database comparison, not the weak-emulator playlist-open measurement; the KV baseline and phone lab measurement remain **Pending**. No phone or emulator was used for this review batch.

**Lesson:** the batch cuts local query overhead substantially in this fixture. Keep the change pending the weak-emulator and field measurements; if the full playlist-open comparison does not beat variance, revert and log that result.

## #2252 review D: Fix Song in native playlist menus

The first shared plans omitted missing sound profiles, so a fully tagged song could lose
Fix Song. A single batched query now uses the same recording and video checks as React.
The menu planner and tap handler both take its result by song id or video id. Online
lookups off skips the query. Track changes and new sound matches invalidate the result
through the shared Library query registry, which groups background writes into bursts.
An unsearched entry never requests a profile.

The Core and client checks compare the actions and batch results for matched and missing
profiles. Until the first read finishes, only the other Fix Song criteria are available.
Weak-emulator cost and first-hold coverage remain **Pending**. Field: **Pending**.
