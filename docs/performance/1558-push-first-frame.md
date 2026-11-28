# #1558 A pushed screen draws its first frame within budget on the weak phone

Ticket #1558, part of spec #1549. Branch `feat/1558-push-first-frame`, based on
`feat/1549-weak-phone` (0.98.1-ti). #1537 (`1537-pushed-screens-first-frame.md`) and #1531
(`1531-name-every-js-block.md`) are the prior art.

**No Xiaomi or S24+ number is in this doc.** The Xiaomi wasn't connected for this run, so #1550's
traces don't exist yet. The choices below come from the code and the spec's log numbers.

## The phone's numbers before (owner's log, Xiaomi 25118PC98G, 0.98.1-ti)

From the spec (#1549): a push answered in 546 ms and drew its first frame in 608 ms (medians; most
of the log's pushes were first visits after a launch). Settings, Appearance and Version History
answered in 400–850 ms, and Settings logged 250 ms of `rendering untimed components`.

## What rendered untimed

`rendering untimed components` is a block in which React committed while no `useRenderCost` span
touched it (Core's `createJsBlockLog`). A pushed screen's own render is timed, under its route's
name by the stack's `screenLayout` (`RenderCost`), and Settings' also under `SettingsScreen`. The
commits after it were not:

- **The staged frames.** Settings' rows (`settings/index.tsx`) and every Settings page's sections
  (`SettingsPageScreen`, used by Appearance and Version History) mount across frames through
  `StagedSections` (#1355). Each frame after the first renders only `StagedSections` and the
  sections it adds, from its own state (`useStagedCount`), so neither the screen's span nor
  `RenderCost` covered it. On Appearance that is where its sections past the first screen (Glass's
  sample card, Motion, Touch) render.
- **Settings' account reads.** Each time Settings shows, it asks the YT Music, Wave and Spotify
  modules for their sessions (`useAccountsSummary`). The three answers arrive one by one during
  the push's slide, each a new object, so each rendered Settings again even when the line was the
  same. Those renders were timed (`SettingsScreen`), but they were work in the push.

## What changed

- **`StagedSections` names its renders** (required `name`): `SettingsRows`, `SettingsSections`,
  `HomeSections`, `StatsSections`, `CoverRow`, `DjCells`. Each staged frame's render is a
  `useRenderCost` span, so its block reads `by rendering SettingsSections` and not
  `rendering untimed components`. A section timed inside it (Home's `HomeSection(<id>)`) still
  names the block when it held at least half of it (`renderWithin`'s innermost rule).
- **Settings' account line is the only state** (`settings/accountsSummary.ts`): an answer that
  leaves the line as it was renders nothing. Usually all three do, so a push to Settings renders
  Settings once instead of up to four times.
- **Settings no longer reads Version History's kept list.** Its pull control
  (`UpdateCheckRefreshControl`) needed only whether a read is under way, but `useVersionHistory`
  built the store on first use, which read the phone's kept history synchronously
  (`Storage.getItemSync`) and parsed the channel's whole history inside the first push to Settings
  after a launch. The store now has a `status` of its own (`useVersionHistoryStatus`) that never
  reads the kept list. Only the Version History page reads it, as before.
- `docs/spec.md` (Logging, the JS block line) says a staged frame names its render.

The screens draw and behave as before once settled: the same sections, rows and lines, in the same
frames. Only what is named and how often Settings renders changed.

## Tests

- `components/StagedSections.test.ts`: every frame that mounts more sections, staged and top-down,
  reports a render span under the page's name.
- `settings/accountsSummary.test.ts`: the three reads answering one by one with unchanged sessions
  render nothing after the first line, and a listener's session that changes the line renders once.
- `updates/versionHistoryStore.test.ts`: the status is read and followed without reading the kept
  list, and follows a load to `loading` and `loaded`.

All three fail on the base branch's code and pass here.

## Emulator results: not run

No emulator number is in this doc. The perf build (`EXPO_PUBLIC_WAVE_PERF=1`, x86_64) of this
branch failed on the PC (Windows), 28 November: first `build.ninja still dirty after 100 tries` with
the SDK's ninja, then, with `cmake.dir` pointing at CMake 3.22.1 (ninja 1.12.1), Skia's CMake
configure (`CXX1429`, the C++ compiler "broken") under this worktree's long path. A short-path
worktree builds (#1483's notes), but it needs its own install and build, longer than the shared
Gradle lock could be held. The emulator would also not have answered the Xiaomi criteria: #1531's
emulator run logged three `rendering untimed components` blocks in 190, and #1537's pushes drew
in 100–190 ms there against 400–850 ms on the Xiaomi.

## Criteria

| Criterion                                                                                                               | State                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A push to Settings and to Appearance logs no `rendering untimed components` block                                       | Done in code and tests; **unverified on the Xiaomi** (its next exported log on the `ti` release says it). A component inside these pages that renders from its own state (none found on the push's path) would still be untimed. |
| Xiaomi median first frame of a push to Settings, Appearance, an album, an artist, a playlist drops against 0.98.1's log | **Unverified**: no Xiaomi connected, and #1550's traces don't exist. The album, artist and playlist pages are unchanged by this ticket.                                                                                          |
| The screens look and behave as before once settled                                                                      | Tests above (same sections, rows and lines); **unverified on a device**: no emulator or phone run.                                                                                                                               |
