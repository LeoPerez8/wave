# First usable frame (#2210)

The frozen control is 81f87e636 (1.69.1-ti). Apply the same measurement changes to the control and candidate. Compare an uninstrumented control with the instrumented control first. Keep #2182's earlier baseline separate.

## Replay

Use release-like builds and the weak emulator after merge. Keep the refresh rate, Full glass, account state and fixture fixed within a pair. Use the reference seed and a separate seed with `--songs 10000` on the emulator only. Record the actual track count. Separate quiet, playback with scan, playback with downloads and deliberate contention. On phones follow the read-only procedure. Never seed a phone.

Randomize arm order per round. Use at least three paired rounds with at least 100 eligible attempts per action per condition across rounds, 1,000 for warm p99 on the emulator. Use fresh output names because the runner appends. Use the existing startup, tab-first, tab-switch, rapid-tabs, reference-taps, hold-playlist, hold-song, search-typing, now-playing-first, queue-first and scrolling scenarios. Run separate variants for first visits and warm returns. A dry run exercises the harness only.

```sh
pnpm perf run --scenario hold-playlist --playlist Archive --iterations 10 --perfetto --out round1.jsonl
pnpm perf interaction-window round1.jsonl 1 hold-playlist idle menu longPressMenu
pnpm perf interactions scripts/perf/interaction-plan.json baseline.json candidate.json
```

For the Playlists control set `EXPO_PUBLIC_WAVE_PERF=1`. The candidate adds `EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST=1`. Use separate build identifiers including the variant. The candidate binds the visible row to an Android view. Its hold opens the Activity's one native menu host (`NativeMenus`, #2251) with Core's whole item plan for the row, published ahead of input. Actions that ask first or need further input hand off to the existing React flows. This is an internal experiment and does not replace release menus.

Repeat with `EXPO_PUBLIC_WAVE_PERF_STALL_MS=250` on both arms and a 110 ms hold delay on the emulator. The root's test stall begins on touch down. Verify the overlap in the trace. Use `select-playlist` for the separate command test. Its `selectionLatencyMs` measures native activation through the selection commit. Verify the displayed check independently. Confirm that the focus announcement matches the visible playlist and that Back clears the selection.

Use short traced batches to keep the trace buffer from wrapping. Match paired captures with and without tracing separately. Set the perf build's touch stall to 250 ms only for the fault-injection pair. Check that the stall actually spans the input or hold expiry. Do not count injected blocks as ordinary stalls.

## Integration inventory

The normal build removes the preload wait on route pushes, drops speculative playlist preloads, and drives the player and Queue surfaces from UI-thread state. Android handles Back for the exposed player while overlays and selection retain priority. Local Search reuses prepared sources, slices matching and keeps the displayed result frame during refinements. Release-date updates skip identical answers. Measure complete scan and artwork workloads separately.

Use `EXPO_PUBLIC_WAVE_PERF=1` with individual switches set to `1` for paired builds. Enable one change at a time before testing combinations.

| Switch                                      | Candidate                                                                                              | Remaining comparison                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST`          | Native hold and the whole Core action plan in the native menu host                                     | Confirmations and further input use the existing React flows    |
| `EXPO_PUBLIC_WAVE_NATIVE_PLAYLIST_VIEWPORT` | Paged playlist list, grid and detail                                                                   | Check Find, rapid flings, selection, reordering and restoration |
| `EXPO_PUBLIC_WAVE_NATIVE_MENUS`             | Activity-window native menu host (#2251) on Home tiles, paged song rows, playlists and Library entries | Check menu coverage, swipe conflicts and accessibility          |
| `EXPO_PUBLIC_WAVE_NATIVE_TABS`              | Android visibility for attached tabs under `EXPO_PUBLIC_WAVE_TABS=ui-switch`                           | Check memory pressure, focus and evictions                      |
| `EXPO_PUBLIC_WAVE_NATIVE_HOME`              | Upcoming Shows and Magic Queue in the existing vertical scroll, holds in the native menu host (#2253)  | Check visible work, artwork, selection and scaled text          |

Only mount the selected variant. Retire each old path after parity and device evidence. No comparison switch or passing unit test establishes the speed ratio.

## Evidence

The runner keeps redacted interaction marks and display timestamps per step. The marks contain gesture kind and sequence, clock origin, dispatch, response, commit, JS frame, draw, content and end in monotonic milliseconds. Library read counters are cumulative since process start. Difference consecutive samples within one process to include short reads. Never subtract across launches.

The window command extracts a single-gesture scenario. A step without a unique matching mark stays missing. An exact frame completion match is a candidate for correlation. Check it against the same surface and frame in the synchronized trace. Reject a match that shows a veil, stale content, disabled target or an unrelated draw. Keep a later actionable frame only with its own trace evidence. Do not infer presentation from draw completion. For bursts, cold launch and input to local results, use the synchronized trace ledger directly. Reconcile the final intent and count every failed open.

Each arm is a JSON object with build, device, hz, fixture, load and windows. Use a distinct build per arm. Each window in the array covers one action in one round. Use matching round IDs and intended counts across arms. Each event needs an ID, inputMs and either a readyMs with the verified frame token or an outcome. Keep missing attempts with the ID and input only. Each frame needs a unique token within the window, presentedMs and deadlineMs. Supply completedMs when the deadline applies to rendering. Keep every frame in the measured interval, including late frames. A missing display clock stays unverified. The command reports per-round counts and pooled nearest ranks for each action, never an average of percentiles.

The comparison covers only the plan supplied. Passing it does not establish trace attribution, audio continuity, actual content, memory, CPU, battery or parity. Record these separately. Keep the existing noisy smoke check separate.

## Status

No emulator or phone results yet. The frozen control, native correlation, instrumentation overhead and all performance targets still require paired measurements.
