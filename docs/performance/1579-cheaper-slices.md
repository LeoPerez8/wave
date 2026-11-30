# #1579 Background work's slices cost about what their steps cost

Ticket: #1579 (spec #1577). Branch `feat/1579-cheaper-slices`, based on
`feat/1599-navigation-from-lift` at `140fefc89`.

**Emulator results: none. The emulator criterion and the Xiaomi criterion are unverified.**

## What changed

- A gentle slice reads the clock after a run of steps instead of after each one. The run doubles
  at most each time and stays within what is left of the slice and 1 ms of steps
  (`CHECK_INTERVAL_MS`). A step longer than 1 ms still gets a clock read after it.
- In production, a slice is bounded by its time alone: `gentleSteps()` has no step cap.
  `capGentleSteps(n)` keeps the cap for tests that count steps.
- The artist graph takes one step per catalog entry, page or play, and one per artist row in
  `finish`. `sortSteps` yields every 32 merge moves, because a comparator may read and
  `magicBatchSlices` caps reads per step at 100.
- `recommendationFrameBudget` asks for the frame interval at most once a second.
- The perf meta `backgroundWork` carries `stepsPerSlice`, `msPerSlice` and `stepped`, with each
  stepped work's slices, steps and milliseconds.

The results equal today's: Core's tests and the app's tests near the change pass unchanged, apart
from the explicit step caps.

## Builds prepared

| Label         | What                                                                   | Base                                |
| ------------- | ---------------------------------------------------------------------- | ----------------------------------- |
| `1579-after`  | This branch, JS repacked onto a perf APK                               | `11a023e7c` (holds #1580 and #1582) |
| `1579-before` | The base's step loop, generators and frame budget, with a 512-step cap | `11a023e7c` (holds #1580 and #1582) |
| 0.93.0        | Release APK                                                            | `v0.93.0`                           |

Both perf builds were repacked before #1579 moved to the navigation delivery, so they include
#1580 and #1582. A run on them would be a rough reading of this change, not of this branch.

## Why there are no numbers

The weak emulator profile was tried three times on 2026-11-29, the last two inside
`weak-slot.sh 5660` (a slot of two host CPUs of its own):

1. Outside a slot, with about six other emulators up, the instance took 13 minutes to boot. Wave
   then hit two ANRs at its first launch ("failed to complete startup", with SoLoader reading the
   APK), with "System UI isn't responding" showing. This session was stopped when the slot rule
   arrived.
2. In slot 2, the instance didn't reach adb in 25 minutes and was shut down.
3. In slot 1, it booted in 6 minutes and the seed was written. Home was still logging new JS blocks
   after 40 minutes of settling, with no 0.93.0 run to compare against. Then the host ran out of processes
   (`fork: Resource temporarily unavailable`), the emulator went away, and every install failed.

## To measure

Inside one `weak-slot.sh <port>` call: boot `weakEmulator.ts`, seed with `scripts/perf/seed.ts`, let
Home settle and save `SQLite/`. Then, for 0.93.0, a build of this branch and a build of its base:
restore the seed, leave Home up for 240 s and count the "JS blocked" lines for each work (Artist
graph, Home mix inputs, Library read replay, Artist mixes build). Then run `tab-switch` and
`push-settings` with `--launch-settle 15000`, and read `backgroundWork.stepped` from the jsonl.

Before merging: check that no step is slower than in 0.93.0 on the Xiaomi
(`docs/agents/weak-phone.md`), and that Home goes quiet once its work is done.
