# #1618 Home's first frame at a cold start

Ticket #1618, part of spec #1577. Branch `feat/1618-cold-start-first-frame`, based on the
integration branch `feat/1577-cheaper-computations` at `55c284ed8` (#1592 merged). Every number
below is an **emulator result**: `wave-marquee`, weak profile (#1559), my own instance
`emulator-5618` inside `weak-slot-fifo.sh`, seeded with `scripts/perf/seed.ts` (3,000 songs),
offline, a weak "simple" verdict injected, the seed restored before each cold start. The Xiaomi
wasn't measured.

## What "first frame" measures at a cold start

The `Slow screen /: first frame …` line doesn't count from process start. At a cold start no step
is open, so `FollowCurrentRoute`'s layout effect (`timingRouteCommitted`, `library/routes.ts`)
opens one at Home's route commit, and its first frame is the next `requestAnimationFrame`. So the
number is **the time from Home's first commit to the next frame**: the rest of that commit's layout
effects, its passive effects, the sync re-renders they start, and the UI thread mounting the
committed views before Android draws a frame. It's the same definition in 0.93.0 (the code is
unchanged but for #1569's native stamp, which a cold start doesn't use). Work before Home's first
mount (process start, bundle load, providers) isn't in it, so #1592's reading ("the time is spent
before the first mount") doesn't hold: that time is in the "to the route commit" column below.

## Where the time goes, 0.93.0 against the branch

Measured with a trace pasted into each release bundle (`C:/w/1577-1618-out/trace.js`, by
`inject.sh`): no rebuild, so the same instrument runs on 0.93.0, 0.97.1, 0.98.0, 0.99.0 (#1574's
repacks) and the branch. It times React scheduler tasks, React's commits and post-commit (passive
effects done), each hook effect by component (React's `commitHookEffectListMount` rewritten to
time each `create()`), timers, frame callbacks, module factories, and the process start from
`/proc/<pid>/stat`. `analyze.mjs` finds the frame callback `FollowCurrentRoute` asked for and
splits the window; `effects.mjs` sums the effects in it per component.

Session 1 (30 November 10:39–11:21, quiet host), traced builds, medians:

| Cold start (traced)                    | 0.93.0 | 0.97.1 | 0.98.0 | 0.99.0 | Branch (`8c952c542`) |
| -------------------------------------- | -----: | -----: | -----: | -----: | -------------------: |
| Runs                                   |      3 |      2 |      2 |      3 |                    4 |
| Process start to bundle start          |  2.8 s |  3.7 s |  2.5 s |  2.6 s |                2.1 s |
| Bundle start to Home's route commit    |  3.9 s |  4.0 s |  2.1 s |  2.9 s |                2.8 s |
| Home's first frame (commit to frame)   | 699 ms | 309 ms | 344 ms | 157 ms |               365 ms |
| Process start to Home's first frame    |  7.4 s |  8.1 s |  5.0 s |  6.2 s |                5.3 s |
| Module loading inside the frame window | 320 ms |  43 ms | 136 ms |  23 ms |                37 ms |

From process start the branch draws Home about 2 s sooner than 0.93.0. Inside the window the trace
sees passive effects and a few sync re-renders, then a gap with no JS it can see: the frame waits
for the UI thread to mount Home's first commit (the log's "main thread busy … in
`SurfaceMountingManager`" lines fall there). That gap is most of the window and swings from about
100 ms to 800 ms between cold starts of one build, so three runs don't rank builds.

Session 2 (11:45–12:27, loaded host: process start to bundle start took 5 s), with effect timing:

| Cold start                                  | 0.93.0 | 0.99.0 | Branch (`55c284ed8`) |
| ------------------------------------------- | -----: | -----: | -------------------: |
| Home's first frame, plain build (4 runs)    | 771 ms |      – |               752 ms |
| Home's content, plain build                 |  4.3 s |      – |                5.7 s |
| Traced: commit to passive effects done      | 231 ms | 279 ms |               404 ms |
| Traced: hook effects in the window          | 197 ms | 198 ms |               386 ms |
| Traced: DjCard's effect in the window, mean |  86 ms | 104 ms |               191 ms |

The effect that grew is **Discover's DJ card's**. `DjCard` sits on Home but read the
recommendation snapshot the way DJ and other screens off Home do (`recommendationSnapshot.library`,
which is `homeWork.wanted(…)`). `wanted` opens Home's gate, so as the card mounted, every Home job
parked at the gate resumed inside that passive effect, before the first frame, and also before
Home's first content, which the gate exists to protect (#1487). The card hasn't changed since 0.93.0;
what grew is the work waiting at the gate (Home's kept mix inputs, #1553, and the mix pool index,
#1586). Other effects in the window (the root layout's, `UpdatePill`, a frozen tab's `Animated`)
vary from run to run and are no larger than 0.93.0's.

## What changed

`DjCard` reads `homeRecommendationSnapshot.library`, Home's own part, which takes Home's turns like
Home's mixes (`discoverMixes.ts` already uses it). The card mounts without opening the gate. Its faces
come when Home's snapshot read finishes, the same read Home's mixes wait for, so no extra read
runs. `DjCard.test.ts` renders the card with the snapshot stubbed and checks which part it runs.
No decision logic moved, so Core is untouched. Results are equal: the same snapshot part, read
once.

## Before and after

Session 3 (12:31–13:10, loaded host), plain builds interleaved in the same order every round
(0.93.0, before, after), 4 rounds; "before" is `55c284ed8`, "after" is this ticket's first commit
`f03279fe8` on it:

| Cold start (median of 4)               | 0.93.0 | Before | After |
| -------------------------------------- | -----: | -----: | ----: |
| Home's first frame                     | 884 ms | 607 ms | 1.1 s |
| Home's content                         |  6.1 s |  4.8 s | 4.3 s |
| Traced: commit to passive effects done |      – | 232 ms |  2 ms |

The traced runs show the passive effects gone from the window, but the plain "after" runs drew
their first frame later than "before" in every round. "After" always ran right after "before",
so session 4 rotates the order.

Session 4 (13:10–13:38, quiet host), plain builds, the order rotated every round, 6 rounds:

| Cold start (median of 6) | 0.93.0 | Before |  After |
| ------------------------ | -----: | -----: | -----: |
| Home's first frame       | 256 ms | 360 ms | 275 ms |
| Home's content           |  2.3 s |  2.5 s |  2.7 s |

Per run, first frame: 0.93.0 356, 267, 121, 326, 244, 230; before 356, 321, 384, 364, 393, 151;
after 265, 306, 335, 218, 284, 131. Content: before 1.0–2.9 s, after 1.1–3.9 s. With the order
rotated, after is about 85 ms sooner than before and 19 ms behind 0.93.0's median, inside the
run-to-run spread. Content is 0.2 s later by median, also inside its spread (five of six "after"
runs fall within before's range). The family session should check content again: the card's faces
now wait for Home's gate, but Home's content doesn't wait for the card, so content has no reason
to move.

Pooled over sessions 2 and 3 (8 cold starts each, plain builds), before this ticket: Home's first
frame 849 ms on 0.93.0 and 643 ms on the branch; content 5.0 s and 5.3 s.

## For the family measurement

- Read the first `Slow screen /: first frame …, content …` line after a cold start. It is the
  commit-to-frame window, not process start; run at least 6 cold starts per build and rotate the
  order (one build always following another moved the medians by hundreds of ms here).
- Process start to Home's frame: `am start -W`'s TotalTime is the activity's first draw, not Home's
  (and it sometimes times out); use the trace build's `proc->frame` (`/proc/<pid>/stat`'s start).
- Scripts in `C:/w/1577-1618-out/`: `inject.sh <bundle> <out>` (trace a release bundle, no Metro),
  `session.sh` / `session-rot.sh` (boot, seed with up to 3 tries, rounds, shutdown, inside
  `weak-slot-fifo.sh 5618`), `measure.sh`, `analyze.mjs <runs>` (window split),
  `effects.mjs <runs>` (effects per component in the window).
- On the Xiaomi: unverified.
