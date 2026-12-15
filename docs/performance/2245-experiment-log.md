# Native performance experiment log (#2245)

One entry per attempt at the native interaction architecture (#2209, spec #2245), kept or
reverted, with what it taught. Newest last. **Lab** is the PC's weak emulator profile
(`docs/agents/emulator-checks.md`) or JVM tests; **Field** is real phones' app logs. The two are
never mixed: a Lab number says nothing about a phone until the Field column has its own.

The per-slice baselines a promotion must beat, and the KEEP or REVERT rule #2254 applies, are in
`2246-native-switch-baseline.md` › KEEP or REVERT.

| Attempt              | Slice                                                                                                                   | Outcome                   | Lab                                                                                         | Field                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| #2220 (1.71.0-ti)    | Native interactions follow-up (#2210–#2217), incl. native surfaces for the player and Queue (#2216)                     | Reverted (#2221)          | Gate passed; no speed claim                                                                 | 1.71.0-ti unusable on a phone: taps reached hidden screens                                   |
| #2224 (#2223)        | #2220 restored, with one touch eligibility for React Native and Android                                                 | Kept                      | `player-touch.ps1` failed at the first Library tap before, passed after                     | S24+ reproduced the failure on 1.71.0-ti; fix Pending                                        |
| #2229 (#2228)        | Robolectric touch-target tests over real Android views                                                                  | Kept (tests)              | 4 cases red on the old `TabSurface`, green after                                            | –                                                                                            |
| #2231 (#2230)        | `TabSurface` keeps Fabric's child bounds                                                                                | Kept                      | Robolectric reproduced the S24+'s x=52 → x=0 shift                                          | S24+ Queue misaligned before; Pending after                                                  |
| #2233 (#2232)        | Rapid tab switches commit the inactive state before freezing                                                            | Kept                      | Renderer test with the library's `DelayedFreeze`                                            | Pending                                                                                      |
| #2255, #2257 (#2237) | Closed player drawn out of sight instead of `View.INVISIBLE`; closed player catches up 400 ms after playback goes quiet | Kept                      | Screen recordings: blank ground before the player 564–1,454 ms on main, 0 ms after (5 of 5) | UI frames missed per open rose from about 1 (1.11–1.58) to 1–9 (1.69–1.72.2); after: Pending |
| #2248                | Local Search through a postings lookup in Core (JS), not FTS5                                                           | On the integration branch | Core tests and a desktop bench; weak emulator Pending (#2254)                               | Pending                                                                                      |
| #2249                | A playlist's release dates in one SQLite query                                                                          | On the integration branch | Pending (#2254)                                                                             | Pending                                                                                      |
| #2250                | Native tab host restoring scroll without window-wide listeners                                                          | On the integration branch | Pending (#2254)                                                                             | Pending                                                                                      |
| #2251                | One native menu sheet in the Activity's window for every long press                                                     | On the integration branch | Pending (#2254)                                                                             | Pending                                                                                      |
| #2252                | Native playlist scrolling with every row in place and partial updates                                                   | On the integration branch | Pending (#2254)                                                                             | Pending                                                                                      |
| #2246                | Baseline: 1.70.0-ti, `main` and each native switch alone                                                                | Measurement               | `2246-native-switch-baseline.md`                                                            | Pending                                                                                      |

## Lessons

**#2220 → #2221: a hidden native surface must refuse touches on both paths.** React Native picks
a touch's target itself (`TouchTargetHelper`), separately from Android's event dispatch, and it
doesn't ask whether an attached child is drawn. The closed player stayed attached for fast
transitions, so its children took taps meant for the tabs and 1.71.0-ti was unusable. #2224 made
`TabSurface` expose one eligibility (`ReactPointerEventsView`) to both paths; #2229 tests both
paths against each other on Robolectric. A native change can't be rolled back by the update
workflow, so the revert shipped as a new APK.

**#2230: a native container under Fabric must not lay its children out.** `TabSurface` inherited
`LinearLayout`, whose next layout pass moved Fabric's inset content to the origin and stacked
pages. Fabric owns child bounds; a container keeps them, as `WaveFadeEdgesView` already did.

**#2232: freezing and switching race.** On phones that freeze hidden tabs, a second switch could
arrive before the first visit cleared its freeze timer and trap a screen active over the next
tab. Commit the inactive state before the freeze boundary may freeze again.

**#2237: `View.INVISIBLE` drops the hardware display list.** #2216 set the closed player to
`INVISIBLE`. Android never records or draws an invisible view, so the first open after a launch,
and after every return to the app, recorded the whole player and uploaded its textures (one per
SVG icon) between the tap and the first frame. Perfetto on a cold open: draw took 666 ms, then
457 ms on the UI thread, mostly in `postAndWait` on the RenderThread (`prepareTree`,
`glGenTextures`, texture upload), and `Record View#draw` took 182 ms across 56–112
`topSvgLayout` events. A surface that must open fast stays `VISIBLE` out of sight
(`drawsHidden`) and only stops taking touches, Back and focus. The app's own first-frame mark
fired on the blank ground and hid the regression: an in-app mark is not presentation (#2240).

**#2248: keep Core's rules the only ones.** FTS5 or a native index would have duplicated Core's
normalization, accent folding, compact matching and tie-breaking in SQL or Kotlin, and parity
would need proving twice. A postings lookup in Core narrows the candidates and Core still decides
every hit.

**#2246, Lab, first two quiet rounds.** Six arms ran 13 scenarios each on 3,000 songs.
Ten runs changed to Simple effects after a slow frame verdict, two lacked fixture metadata
and one stopped during a frame dump. Retain the diagnostic record and repeat those runs.
Pin the Full glass choice in paired seeds. Check the actual effects on every launch.

**#2246, Lab, third round.** The 1.70.0-ti Home card hold ended in an Android input ANR.
The next attempt could not find Next track. The runner returned success despite a skipped
scenario. Preserve missing steps in the denominator and flag abandoned rounds separately.

**#2246, Lab, clocks.** The first two rounds yielded no verified presentation times despite
response and menu log marks. Capture the surface ID even if gfxinfo has no presentation
clock, then join it to the same Activity surface and compositor display token offline.
A missing or ambiguous match stays unverified. See `2246-native-switch-baseline.md`.
Field pending.

**#2246, Lab, host contention.** A round-one tabs boot settled at guest load 2.80.
Round-three Home reached 21.14 during a build and concurrent test jobs. Android showed
two ANR dialogs and Next track disappeared. A second Home boot settled at 1.17 but still
showed an ANR before the first tab. A production boot settled at 0.91, then showed an
ANR after the first tab. Quarantine the affected captures. Reserve build time between
arms and verify both the guest load and the absence of interruptions during measurement.

**#2246, Lab, attribution.** The Perfetto smoke trace contained 111 main-thread binder
calls from Wave to `system_server` without AIDL names. Counting them all as WindowManager
would overstate the evidence. Report named window calls separately and leave the rest
unidentified. Touch-down to the JS callback and handler to response are proxies. The
intentional hold interval does not measure thread congestion. For typed input, the first
app mark starts processing and the key event arrival time is unknown.
