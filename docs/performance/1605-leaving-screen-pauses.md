# #1605 The screen being left stops rendering at the tap

Ticket #1605, part of spec #1599 (survey proposal 6). Branch `feat/1605-leaving-screen-pauses`,
based on `feat/1599-navigation-from-lift` at `7b317db50`.

**These are emulator results, not phone results.** The Xiaomi criterion ("(tabs)" no longer in a
push's "renders over 30 ms" when nothing on the target changed) is unverified: no phone was
measured.

## What changed

- Core's `createLeavingScreen` (`packages/core/src/leavingScreen.ts`) holds the rule. A tab
  switch, push, pop, artist link, album link or Go to Artist names the screen in front (the
  focused route's key) as leaving when its timing step begins. Now Playing, the queue, Related,
  a choice card and a long-press menu open over the screen, so they don't. The step's settle,
  cancel or dismissal lets the screen go one microtask later, so a tap that supersedes the step
  from the same screen hands over with no catch-up render in between. A step that never ends
  lets go after 2 s (`LEAVING_SCREEN_MAX_MS`).
- The app (`apps/mobile/src/lib/leavingScreen.ts`) feeds it from `onTimingTransition` and reads
  the front route from expo-router's `navigationRef.getCurrentRoute()`. `useScreenSight` adds
  `notLeaving(leavingScreen, routeKey)` (`lib/sight.ts`) to the conditions a screen needs to be
  in sight. So every sighted store, shared Library query, `useDrawnScreenSight` and
  `everyWhileInSight` of the screen being left holds its updates from the tap. The screen
  renders nothing a play, a star or a scan changed inside the commit that shows the next screen.
- Only the leaf screen pauses. Components of a layout (the tabs layout, the mini player) carry
  their parent route's key and keep following. Overlays above the navigator have no route and
  never pause.
- Results don't change. A left screen is blurred by the time its step settles, so it stays out of
  sight as before. A navigation called off lets it catch up once with the latest values.

## Tests

- `packages/core/src/leavingScreen.test.ts`: which steps pause, the end and its microtask
  handover, the 2 s cap, a stale step's end or timer, no screen in front.
- `apps/mobile/src/lib/sight.test.ts`: a store followed by the screen being left renders nothing
  until the push ends, while the pushed screen mounts and follows it. A navigation called off
  lets the screen catch up once. A component with no route is never left.

## How it was measured

**Not measured: the criterion against 0.93.0 is unverified.** Two weak-emulator sessions ran on
port 5702 inside a weak slot. Neither gave a before/after comparison, so no step can be called
faster or slower than 0.93.0 from them. After the owner moved emulator measurement to each
family (2026-11-30), no third session was run. The family session of
`feat/1599-navigation-from-lift` measures this change.

- **Builds:** JS repacked onto the kept x86_64 base (`~/.wave/repack-js.sh`), with
  `EXPO_PUBLIC_WAVE_PERF=1`.
  - **0.93.0:** #1574's perf bundle of `v0.93.0` (`C:/w/1574-out/v0930/apk/wave.apk`).
  - **Before:** the integration branch at `7b317db50`.
  - **After:** this change at `afb4c77a7`, the same base. It doesn't include #1593.
- **Steps:** `push-settings` and `push-library`, 6 iterations each, with `--playing`, after a
  `seed.ts` Library.
- **Session 1 (03:25–04:30):** the host sat at 90% CPU. Every build's pushes took 1.7–2 s at the
  median, against about 450 ms in #1608's session, so the guest was far off the calibrated
  profile.
  - After: both scenarios were skipped at their first step. Android's "System UI isn't
    responding" dialog covered the mini player. The log has no JS error.
  - Before: `push-settings` ran 6 steps (runner response 1714 / 3104 ms, first frame
    1824 / 2919 ms, median / p90). `push-library` was skipped: Wave relaunched to a blank screen.
  - 0.93.0: `push-settings` response 1945 / 3664 ms, first frame 1362 / 6916 ms. `push-library`
    push response 1734 / 2706 ms, first frame 344 / 1083 ms; its pop response 733 / 3839 ms,
    first frame 1153 / 2336 ms.
- **Session 2 (08:53–10:00):** the before build's runs were skipped, each try and its retry: the
  mini player or Back never showed up. Then the after and 0.93.0 installs failed.
- **What the before build's log does show:** every push from Home to Settings (7 in session 1,
  1 in session 2) names `(tabs)` among its renders over 30 ms, at 97 ms to 1.6 s, starting near
  the dispatch and before Settings itself. For example: `(tabs) 1.6 s at +530 ms,
settings/index 397 ms at +1.8 s`. That is the render this change keeps out of a push while a
  song plays. Whether it leaves the line after the change is unmeasured.

Raw results on the PC, not in the repo: `C:/w/1577-1605-out/runs/{before,after,v0930,before2}/`.

### Library › Albums and back, slower than 0.93.0 in #1608

#1608 found the Library › Albums push's first frame (93 / 153 ms against 72 / 100) and the pop's
first frame and response (360 against 233; 232 against 173) still slower than 0.93.0. These
sessions couldn't measure them. The route files (`app/(tabs)/albums`, `app/(tabs)/library.tsx`)
are unchanged since `v0.93.0-ti`. What differs on that path is in `apps/mobile/src/library` and
`apps/mobile/src/chrome` (36 files, about 2,260 lines added). Without a measurement this ticket
didn't pick one to revert. This change pauses Library's sighted stores during the push and the
pop, which can only take renders out of those commits. The family session should bisect those two
folders between `v0.93.0-ti` and the branch on `push-library`, as #1574 did for the tabs.

## What the family session should look at

- **The ticket's own signal:** in each `Slow push to … from /` line, the `(tabs)` entry under
  `renders over 30 ms`. On the build before this change, every push from Home to Settings carried
  it: `(tabs)` at 97 ms to 1.6 s, starting with the dispatch (for example
  `(tabs) 1.6 s at +530 ms, settings/index 397 ms at +1.8 s`). After it, `(tabs)` should be gone
  or small while a song plays, and Settings' own render should start sooner.
  `grep -E "Slow push" wave.log | grep -oE "\(tabs\) [0-9.]+ m?s"` lists them.
- **Steps:** `perf.ts run --scenario push-settings` and `--scenario push-library` with
  `--playing`, so the mini player and Home's playing marks change during the runs. #1608 found
  Library › Albums (push) and Albums › Library (pop) still slower than 0.93.0. Read their first
  frame and response next to 0.93.0's.
- **Ready scripts:** `C:/w/1577-1605-out/session2.sh` (boot, install, seed with two launches,
  then `measure.sh` per build, shutdown). `measure.sh` retries a scenario once when the runner
  skips it. Run it inside `bash ~/.wave/weak-slot-fifo.sh <port> …`, and change the port
  (5702) in `install.sh`, `seed.sh`, `measure.sh` and `session2.sh`.
