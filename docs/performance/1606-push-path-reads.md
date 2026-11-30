# #1606 A push reads its route once

Ticket #1606, part of spec #1599 (survey proposal 7). Branch `feat/1606-push-dispatch-direct`,
based on `feat/1599-navigation-from-lift` at `7b317db50` (#1600's timing line included).

**No emulator or phone results here.** The weak emulator session was queued and then dropped by
the owner's decision of 30 November (emulator measurement moved from tickets to each family's
branch). The numbers below are a desktop (Node) timing. Every on-device criterion is
unverified until the family session runs.

## What changed

- A push in expo-router 58 goes `router.push` → the routing queue's state update → a render →
  the drainer's effect (`RoutingQueueDrainer`, where #1600 stamps `dispatch`) → the navigation
  reducer, which runs in the next render. In that render `getNavigateAction` reads the href's
  state from the root's whole route config (`config.linking.getStateFromPath`), and every read
  builds the route config again (`prepareConfigResources`). Only the tabs navigator's reads were
  remembered (#1486, `RememberedLinking`).
- The router keeps one linking object. `RouterConfigContext` holds it for the reducer, and
  `LinkingContext` hands the same object to the tabs. The root layout now swaps that object's
  `getStateFromPath` for Core's remembering read (`useRememberedPathReads`,
  `apps/mobile/src/chrome/pathReads.ts`) before any screen below reads a path. So a push, a deep
  link and the tabs all read through one memory. A development build fails loudly if expo-router
  stops keeping the read there.
- Core's `rememberPathStates` returns a read it already remembers unchanged, so there is one
  memory and one copy per read. `RememberedLinking` is gone.
- Results are unchanged. Each read still gets a state of its own, keyed as before by path,
  config and the segments' route groups (#1534).

## Desktop timing

`node C:/w/1577-1606-out/desk/pathReadTiming.mjs <worktree>` (on the PC, not in the repo) builds
expo-router's own route config from Wave's 93 route files (`getRoutes`,
`getReactNavigationConfig`) and times `getStateFromPath` for the reads the push scenarios make:
200 rounds after 20 warm-up rounds, on the PC's Node 24. It also checks that each remembered
state equals a fresh read.

| Push read              | Raw read (median ms) | Remembered, first read (ms) | Remembered, read again (median ms) |
| ---------------------- | -------------------: | --------------------------: | ---------------------------------: |
| `/settings`            |                1.195 |                       1.265 |                              0.002 |
| `/library/albums`      |                1.294 |                       1.366 |                              0.004 |
| `/library/album/42`    |                1.244 |                       3.266 |                              0.004 |
| `/settings/appearance` |                1.184 |                       1.471 |                              0.002 |

#1486 measured the same read at tens of milliseconds on the weak emulator. A read Wave has seen
before (Home › Settings, Library › Albums, any screen opened again) now costs nothing. A read of
a new path (an album never opened before) still costs one full read, plus the copy.

## What wasn't done, and why

- **The ready-made action (the ticket's second step)** wasn't built. The path read happens
  _after_ #1600's `dispatch` stamp, in the reducer's render, so remembering it can't move the
  dispatch offset. It shows in `response` and `first frame`. What is left before the stamp is
  the queue's own render, which only re-renders the queue's two readers (the drainer and
  `TimingDispatchProbe`). On the tab switches #1600 measured on the weak emulator, the medians of
  `dispatch` and `JS waited` were 10–17 ms apart. Skipping the queue would mean building the action
  (`resolveNavigationDestination`) from the container's navigator registry, which lives in
  `BaseNavigationContainer`'s private state and can't be reached from the app. Build it only if
  the family session shows pushes with `dispatch` minus `JS waited` well over one frame.
- **A new path's read** would get cheaper only by keeping expo-router's built route config
  between reads (`getConfigResources` builds it again on every call). That needs a patch of
  expo-router, which the repo doesn't carry. It's a candidate if new-album pushes stay slow.

## What the family session should look at

- **Steps:** `push-settings` and `push-library` (Library › Albums and back, still slower than
  0.93.0 per #1608), 10 iterations each; `push-tracklist`, `push-artist`, `push-playlist` and
  `push-appearance`, 3 each, for every route type. Then the deep links `wave://settings/appearance`,
  `wave://dj` and `wave://library`, each followed by Back.
- **Log lines:** `Slow push to /settings`, `/library/albums`, `/library/album/…`. Compare
  `response` and `first frame` before and after. `dispatch +N` should not change: the read is
  after the stamp. `dispatch` minus `JS waited` is the queue's render, which decides the second
  step. Parse with #1600's field regex, or with `routes.py` (`C:/w/1577-1600-out/routes.py`,
  copied to `C:/w/1577-1606-out/routes.py`).
- **Ready session:** `C:/w/1577-1606-out/session.sh` and `measure.sh`. These are #1608's session
  for port 5606, with the extra route types and the deep links. Run them as
  `bash ~/.wave/weak-slot-fifo.sh 5606 bash C:/w/1577-1606-out/session.sh`. They install three
  APKs over the seeded Library (`tmp/seed.db`) with a simple-effects verdict:
  - **before:** `C:/w/1577-1606-out/before/wave.apk`, from `7b317db50`.
  - **after:** `C:/w/1577-1606-out/after/wave.apk`, from `3868a89a8`. That is this change before
    Prettier, so its code is the same as the branch's.
  - **0.93.0:** `C:/w/1574-out/v0930/apk/wave.apk`.

  The before and after APKs are perf builds (`EXPO_PUBLIC_WAVE_PERF=1`), repacked onto
  `/c/w/b66`. The family session would normally build its own APKs from the family branch.

## Not verified

- #1600's dispatch offset on pushes, before and after (the ticket's first criterion).
- Deep links, Back and every route type on a device. In tests, `pathReads.test.ts` and
  `tabsLayout.test.ts` cover the reads, and the push, deep link and Back paths call the same
  `getStateFromPath` with the same arguments as before.
- No step has been compared with 0.93.0 on the weak emulator or the Xiaomi.
