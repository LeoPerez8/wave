# #1578 Credit splitting and name normalisation cost a fraction per pass

Ticket #1578, part of spec #1577. Branch `feat/1578-credit-interner`, based on the integration
branch `feat/1577-cheaper-computations` at `e412fc437`.

## What changed

- **One plain splitter.** `splitCredit(credit)` with no known credits used to build a new splitter
  (its regexes and a known-credit Set) on every call. It now uses one shared plain splitter. With
  no known credit, the splitter also skips looking for a known run of names.
- **A per-pass interner.** `interned(compute)` (`packages/core/src/interned.ts`) maps each raw
  string to its computed value for the length of one pass. A pass over many songs sees the same
  few credits again and again, so each credit is now split and folded once per pass instead of
  once per song. The interner is created inside the pass and dropped with it.
  - The Library finder (`libraryFinderSteps`, `growingLibraryMatches`, `libraryImportFinderSteps`)
    interns its artist-name sets, on the Library side and the YT Music side.
  - The played-song finder of the mixes (`playedFinderSteps`) does the same.
  - The familiar pool's artist check (`discoverMixLevels`) interns each credit's identity keys.
  - `internedCreditSplit(knownCredits?)` is exported for callers that split many credits.
- **`catalogSeedKey` normalises once.** It folded the name twice (once for the check, once for the
  key). It now folds it once, and the artist graph build and `artistGraph()` use an interned
  `catalogSeedKeys()` per build.

## Results are equal

- Every existing Core test passes unchanged (`pnpm --filter @wave/core test`: 6,815 pass after the
  merge of the integration branch).
- New tests pin the interned path against the plain one: `internedCreditSplit` equals `splitCredit`
  over a set of tricky credits across two rounds, equals `creditSplitter(known)` with known
  credits, and keys on the raw text. `libraryFinder(library)(song)` equals
  `library.find((key) => recordingMatches(key, song))` over songs sharing credits.

## Desktop benchmark (Node, not the phone)

`node bench/creditPasses.ts` in `packages/core`, `RUNS=15`, medians. Before is `e412fc437`'s Core
with the same bench file, run back to back with this branch on the same machine (loaded by other
sessions), twice each.

| Step                                             | Before (run 1 / 2) | After (run 1 / 2) |
| ------------------------------------------------ | -----------------: | ----------------: |
| Library finder: build over 20,000 keys           |   104.5 / 102.8 ms |    29.3 / 44.8 ms |
| Library finder: build + 5,000 lookups            |   147.5 / 144.0 ms |    43.6 / 65.5 ms |
| Artist mix (known songs + familiar pool)         |    94.5 / 110.6 ms |    34.1 / 56.6 ms |
| Artist graph (5,000 catalog songs, 20,000 plays) |     72.4 / 93.7 ms |    21.5 / 27.6 ms |

The artist mix runs on a Library shaped like the fast-again fixture at 12,000 songs (480 artists,
1,200 albums, credits "Artist N") with 3,000 streamed songs.

## Emulator results (weak emulator profile, not the Xiaomi)

These are emulator results. The Xiaomi wasn't measured, so the weak-phone criterion is
unverified.

- **Instance.** `wave-marquee` on the weak profile (2 cores, `swiftshader_indirect`, 4096 MB), my
  own instance `emulator-5578`, pinned with `~/.wave/weak-slot.sh` to its own two host CPUs (slot
  3, logical CPUs 10 and 12). The whole session (boot, install, seed, measure, shutdown) ran in
  that one slot on 29 November 2026.
- **APKs.** JS-only repacks onto the b66 base APK: before is `e412fc437` (the integration branch
  before this ticket), after is `6dc909c3e` (this ticket). 0.93.0 is the released 0.93.0 APK.
- **Method.** `scripts/perf/seed.ts` seeded a Library, Wave was left to settle until its log
  went quiet, and the app data was snapshotted. Before each cold launch the snapshot was restored,
  then Wave stayed on Home for 240 s. Three rounds interleaved 0.93.0, before and after. Each
  pass that blocked JS logs a "JS blocked … by <work>" line; the table sums those lines per
  pass, over the three rounds.
- The perf runner has no step for these passes, so this is a launch proxy: it measures the passes
  Home runs on its own after a cold start, not a scripted user flow.
- Earlier runs on CPUs shared with other sessions' emulators were discarded.

| Pass (3 rounds × 240 s) | 0.93.0 blocks / mean / max | Before blocks / mean / max | After blocks / mean / max |
| ----------------------- | -------------------------- | -------------------------- | ------------------------- |
| Home mix inputs         | 93 / 103 / 2000 ms         | 170 / 82 / 516 ms          | 141 / 79 / 429 ms         |
| Artist graph            | 21 / 80 / 189 ms           | 57 / 91 / 239 ms           | 14 / 77 / 233 ms          |
| Artist mixes build      | 15 / 96 / 298 ms           | 60 / 89 / 426 ms           | 23 / 93 / 554 ms          |
| DJ opening              | 24 / 92 / 405 ms           | 26 / 62 / 174 ms           | 37 / 81 / 210 ms          |
| Home artist graph       | 0                          | 2 / 80 / 94 ms             | 1 / 292 / 292 ms          |
| Genre mixes build       | 0                          | 0                          | 0                         |

How many times a pass runs depends on what Home is woken by (background writes, network
lookups), not on this change: before ran 119 mix-input passes in its third round and 16 in its
first. So compare the mean and max of one pass, not the totals.

- Per pass, after is at or below 0.93.0 on every pass that ran in both: Home mix inputs 79 vs
  103 ms, Artist graph 77 vs 80 ms, Artist mixes build 93 vs 96 ms, DJ opening 81 vs 92 ms.
- Two numbers are higher than 0.93.0, and the emulator can't settle either. One Artist mixes
  build pass blocked 554 ms in after's first round (its other 22 stayed under 190 ms; 0.93.0's
  worst was 298 ms). Home artist graph ran once in after (292 ms) and never in 0.93.0, so there's
  nothing to compare it with.
- On the emulator, the gain per pass is within the noise. The desktop bench above shows the cut
  in the work itself.
