# #1607: the bar's tabs and the fixed destinations are built before their first tap

Spec #1599, proposals 8 and 11. Branch `feat/1607-prebuilt-destinations` on
`feat/1599-navigation-from-lift`. JS only: a repack onto the #1600 native base is enough.

**Not measured yet.** By the owner's rule of 2026-11-30 this ticket has no emulator session of its
own; the navigation family's session against 0.93.0 and `main` measures it. Everything below
says what that session should look at. No number here is a result.

## What changed

- Core's `nextPrebuild` (`packages/core/src/prebuiltDestinations.ts`) says what to build next:
  1. The bar's tabs not built yet, Search first (as #1438 did), then the others in the bar's order,
     while Home plus the built tabs stay under `retain`.
  2. Then the fixed destinations of the screen in front, most used first: Settings from Home;
     Appearance, then Playback, from Settings. At most `PREBUILT_LIMITS.pushes` (2) pushed screens
     stay built. Past that, the oldest one the screen in front doesn't reach is dropped
     (`REMOVE_ROUTES` on the root stack). A screen open in the stack is never dropped.
  3. DJ is left out: its screen reads the Library's snapshot and asks for similar songs as it
     mounts. That is the open's own work, not render, and it would run at every start. Discover
     is a redirect and draws nothing.
- `chrome/prebuilder.ts` runs the rule. The first step (Search) runs in its startup slot
  (`afterFirstSettled("prebuiltDestinations")`, where `searchScreen` was, before the scan). Each
  later step waits for `homeWork.quietTurn` (#1593: on a weak phone, 1.5 s after the last touch
  and 7.5 s after Home first settled), then a free turn. Every build is in a transition: a tab
  through `warmTabScreen`, a push through `router.prefetch` (a PRELOAD). A new screen in front asks
  again, so a push to Settings lets its pages build and the way back lets Settings build again.
- A push to a preloaded route of the same name adopts it (expo-router 58's StackRouter), so the
  first tap on Settings is a dispatch plus an attach.
- With #1603: its keeper drops only the hrefs it prefetched, so it leaves these preloads alone. A
  push to a fixed destination isn't built while a rest's build hasn't reported its route
  (`restPrefetchReporting`), because `routePreloaded` names no href.
- Per-show reads still run on show: Settings' account reads are in `useFocusEffect`, and a
  preloaded screen isn't focused (guard in `perf/startupGuards.test.ts`).

## What the family session should look at

Build: repack onto `C:\w\1577-1601-out\full.apk` (has `awaitTimingUiFrame`), as in
`notes/1601-ui-switch.md`, with `EXPO_PUBLIC_WAVE_PERF=1`. Inject the weak verdict
(`wave.phoneEffects.verdict` in ExpoSQLiteStorage, `notes/1593-home-work-quiet.md`), or the quiet
gate stays open and everything builds back to back.

1. **Settings' first push.** Cold start, wait about 20 s past Home's first content (7.5 s start
   delay, then three quiet turns for the tabs, then Settings), then tap Settings once:
   `perf.ts run --scenario push-settings --launch-settle 25000` (then `push-appearance` from
   Settings, which this branch builds once Settings shows). Look at `Slow push to /settings` (response, first
   frame, settled, renders over 30 ms). Before: 146–265 ms of `SettingsScreen` render at the tap.
   Expected: no `SettingsScreen` render in the tap's window.
2. **First visits to tabs.** Cold start, wait the same, then `--scenario tab-first --launch-settle 25000` (or tap
   Library, then Playlists, each once). Look at `Slow tab to /library` and `/playlists`, and the
   perf mark `tab.commit … warm` (built ahead) against `first`.
3. **Startup cost.** `startup.started prebuiltDestinations` and the log's long JS blocks in the
   first 30 s: each build should be its own block, after a quiet turn, never inside a run of taps
   1.2 s apart.
4. **Memory, before and after.** `perf.ts`'s memory rows (`scripts/perf/memory.ts`), or
   `adb shell dumpsys meminfo dev.leoperez.wave` (TOTAL PSS), 30 s
   after a cold start on Home, on `main` and on this branch, three runs each. Then open Settings
   and go back, and read it again: the cap holds the pushed screens built at two, so it shouldn't
   grow past the first reading by more than one screen's worth.
5. **Settings' accounts line.** Sign in on Accounts, go back: the Settings row's line must show
   the account (the read runs on focus).

Compare with 0.93.0 on the same steps. Any step slower than 0.93.0 blocks the family's landing.

## Toggle

None yet: the family session compares the branch with `main`. If a side-by-side within one build
is wanted, `PREBUILT_LIMITS.pushes = 0` keeps the tabs and builds no push.
