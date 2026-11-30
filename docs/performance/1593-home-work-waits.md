# #1593 Home's background work waits for the owner to stop navigating (weak phone)

Ticket: #1593 (spec #1577, navigation delivery). Branch `feat/1593-home-work-waits`, based on
`feat/1599-navigation-from-lift` at `8c3cceaaf`.

**These are emulator results** (weak profile #1559, `wave-marquee`, 2 cores on 2 host CPUs,
SwiftShader, 4096 MB, inside `weak-slot.sh`). The Xiaomi criterion is unverified.

## What changed

- Core's `homeWorkOpensAt` (`packages/core/src/homeWorkQuiet.ts`) says when Home's work may take
  its next slice. On a phone whose measured verdict is "simple", it waits until no finger has
  touched Wave for `quietMs` (1.5 s), and takes nothing for `startDelayMs` (7.5 s) after Home first
  settles. While a finger is down, it waits for the lift. Someone off Home waiting for the work
  (`homeWork.wanted`, e.g. a Magic Queue waiting for the snapshot) opens it at once, as before. A
  strong phone gets `-Infinity` (no change).
- `homeWork` (`apps/mobile/src/home/homeWork.ts`) follows the finger (`fingerDown`) and the
  measured verdict through `quietWith`, wired once in `home/homeWorkQuiet.ts`. Home's mixes, the
  recommendation snapshot, the artist graph and the Magic Queue carousel's seeds already took
  their turns through `homeTurnOf`, so they all wait. After the gate holds, `homeTurnOf` asks its
  frame or free turn again.
- `homeWork.quietTurn` waits for the quiet alone, whether or not Home is in sight. The known-videos
  read (`Home known videos`, one 1.2 s block on the emulator) uses it. That read also runs for a mix
  page opened over Home, so Home's sight can't gate it without changing a strong phone.
- Perf meta `homeWorkQuiet`: `{ weak, holds, heldMs }`.

This is a move: the same work, kept off the taps. Results are unchanged.

## Where the values come from

The owner's weak-phone log (Xiaomi, "Phone effects: simple") has 19 sessions from 0.92 to 1.0.0,
each with at least 5 navigations. A navigation's tap is its "Slow tab/push/pop" line's time minus
its `settled`.

| Measure                                                  | p10    | p25    | p50    | p75   |
| -------------------------------------------------------- | ------ | ------ | ------ | ----- |
| Tap to next tap, within a run (gaps under 10 s, n = 344) | 0.88 s | 1.45 s | 3.15 s | 5.1 s |
| First navigation after Home's first screen (n = 15)      | 1.6 s  | 2.3 s  | 7.5 s  | 25 s  |

`quietMs` = 1.5 s is the ticket's figure and the p25 gap in a run (the 1.0.0 session alone: 1.42 s).
`startDelayMs` = 7.5 s is the median first navigation. Home's mixes are kept on the phone, so the
delay shows the last mixes a little longer and leaves nothing empty.

## Method

Each build is installed on the same instance and gets the same saved seed (`scripts/perf/seed.ts`, then
5 minutes of a first build so mixes are kept, as on a phone that has used Wave). The network is off,
and the verdict `simple` is written to the key-value store. Each build gets a cold start
(`am start`), 5 s, then 10 tab taps cycling Library, Playlists and Home, then a stay on Home. Round 1
taps 1.2 s apart and stays 10 minutes. Round 2 taps 2.5 s apart and stays 3 minutes. The blocks are
the "JS blocked" lines between the first tap and 3 s after the last.
"Home's" means a block named `Home …`, `Artist graph`, `Artist mixes build` or
`Genre mixes build`. `Library read replay` is counted apart: Home and other readers share that name.

Builds, all JS repacked onto the kept x86_64 APK:

| Label  | JS                                                                 |
| ------ | ------------------------------------------------------------------ |
| 0.93.0 | `v0.93.0` (`C:/w/1574-out/v0930`, its log says 0.99.0: the native) |
| before | `feat/1599-navigation-from-lift` at `8c3cceaaf`                    |
| after  | this branch at `79f99f85b` (without the `quietTurn` fix)           |

## Results (emulator)

Blocks during the 10 switches:

| Run           | All blocks | Home's (max)            | Library read replay | Navigations logged |
| ------------- | ---------- | ----------------------- | ------------------- | ------------------ |
| 0.93.0, 1.2 s | 36         | 1 (107 ms)              | 10                  | 2                  |
| before, 1.2 s | 20         | 4 (170 ms)              | 2                   | 2                  |
| after, 1.2 s  | 56         | 1 (1.2 s, known videos) | 14                  | 4                  |
| 0.93.0, 2.5 s | 59         | 9 (256 ms)              | 13                  | 4                  |
| before, 2.5 s | 92         | 8 (801 ms)              | 29                  | 6                  |
| after, 2.5 s  | 97         | 7 (375 ms)              | 24                  | 7                  |

- At 1.2 s between taps, the only block of Home's work in the after build was `Home known videos`.
  That led to the `quietTurn` fix. None of the mix, snapshot or graph work blocked during the run.
- At 2.5 s between taps, each pause is longer than the 1.5 s quiet. The work takes slices in the
  last second of each pause, and its unsliced steps still block (`Artist mixes build` up to 375 ms,
  `Home mix inputs`). That's 7 blocks against before's 8, and a longest of 375 ms against 801 ms.
  The criterion "no block of Home's work over 50 ms" holds only for a run faster than the quiet.
  Cheaper steps are the other #1577 tickets' job. A quiet of 3 s (the owner's median gap) would
  cover this run too.
- Only 2 to 7 of the 10 taps became a navigation. The weak instance, still busy with its cold start,
  merged or dropped the rest. All three builds did this, so their counts aren't per tap.

Tab switch timings, slow tabs only (the integration branch doesn't have #1600's line, so these
count from the press, with a tap's hold about 0):

| Run           | Response p50 | First frame p50 |
| ------------- | ------------ | --------------- |
| 0.93.0, 1.2 s | 2.6 s        | 3.2 s           |
| before, 1.2 s | 1.1 s        | 1.5 s           |
| after, 1.2 s  | 943 ms       | 1.2 s           |
| 0.93.0, 2.5 s | 809 ms       | 1.1 s           |
| before, 2.5 s | 964 ms       | 1.7 s           |
| after, 2.5 s  | 874 ms       | 1.6 s           |

**Slower than 0.93.0:** in the 2.5 s round, the after build's tab switch is slower than 0.93.0's
(response 874 against 809 ms, first frame 1.6 against 1.1 s). The before build is just as slow
(964 ms, 1.7 s), so this branch didn't cause it, and these are medians of 4 to 7 switches. In the
1.2 s round, both branch builds are faster than 0.93.0.

### Does Home's work go quiet after a cold start? (the open question from #1579)

In the 10-minute stay after round 1's cold start:

| Build  | Last block of Home's work | Last JS block of any kind | Blocks of any kind after 300 s |
| ------ | ------------------------- | ------------------------- | ------------------------------ |
| 0.93.0 | 411 s                     | 663 s (still going)       | 494                            |
| before | 154 s                     | 233 s                     | 0                              |
| after  | 158 s                     | 178 s                     | 0                              |

On this instance, the integration branch goes quiet about 3 to 4 minutes after a cold start, with
or without the gate, and the gate barely delays the end of Home's work (158 against 154 s). 0.93.0
does not go quiet within 11 minutes: its Home mix re-ranks, DJ opening, taste profile and kept play
totals were still blocking at the end. #1579's 40 minutes of blocks came from a build that held
#1580 and #1582, on a host overloaded to the point of failing forks, so that reading doesn't
describe this branch.

## Not verified

- The Xiaomi (`docs/agents/weak-phone.md`).
- The `quietTurn` fix for `Home known videos` has no emulator run. Its tests pass. A build of it
  (`C:/w/1577-1593-out/after2`, this branch after merging `c1a429b3d`) is ready, with its scripted
  session (`session2.sh`: boot, seed, two cold starts with taps 1.2 s apart), but it waited 2 hours
  for a weak slot and never got one.
- A strong phone keeps today's behaviour by construction (`weak: false` gives `-Infinity`; tests
  "a strong phone's …"). It wasn't measured on a phone.

Raw results on the PC, not in the repo: `C:/w/1577-1593-out/runs/`, scripts beside them
(`measure.sh`, `parse.mjs`, `pooled.mjs`).
