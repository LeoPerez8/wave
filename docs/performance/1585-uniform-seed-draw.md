# #1585: Home's Magic Queue row draws its seeds without weights it doesn't need

**No emulator or Xiaomi numbers yet.** On 2026-11-30 the owner moved emulator measurement from
each ticket to each family. The family session on `feat/1577-cheaper-computations` measures this
change against 0.93.0 and `main`. This ticket's one session failed before it measured anything:
the install got an unconverted path, and the seed ran before shared storage was mounted. It was
stopped so it would free its slot. The numbers below are a desktop timing of Core's draw only.

## What changed

- **Even draws.** At the default Popularity (3), every song weighs the same. Core's
  `magicQueuePages` and `redrawMagicQueuePage` now pick by index: one random number a pick, with a
  listed song swapped out by the last one (a partial Fisher-Yates). They never call
  `popularityOf`.
- **The pool from SQL.** At that step, Home's read (`magicQueuePagesRead`) no longer reads every
  playlist video (`Home Magic Queue seeds`) or the snapshot's popularity, which waits on
  `Home mix inputs` and the catalog. It asks `playlistSeedsAmong` about the played and shown
  videos, and `playlistSeedDraw(27, leftOut)` for a sample of the rest. Core's
  `videoSample: { size, videoIds }` maps uniform picks over `files + size` onto that sample.
  Every read returns at most 27 rows in the test with 300 playlist videos.
- **`pickWeighted`.** Weights live in one `Float64Array`, picked songs in a `Uint8Array` bitmap,
  with no object per item and no splice. The total is still summed again for each pick, in the same
  order, so the draws are bit-identical to before. A test compares it with a copy of the old code
  over 200 random cases. Removing the picked songs from a page's pool compacts the pool in place,
  where the old code spread the whole pool as call arguments.
- **Other Popularity steps.** These still read the whole pool and the snapshot popularity, so
  their results equal today's. `candidateRadioCounts` (#1582) can't stand in for the snapshot
  here. A Library track's popularity comes from the catalog song it matches by metadata
  (`inLibrary`), not from `tracks.video_id`, so a count grouped by video would give different
  results.
- **Seeded sequences.** At Popularity 3 the random sequence differs from before, so a given seed
  picks other songs. No Core or app test pinned an exact sequence, so no test changed for that
  reason. New tests check the distribution: each song lands on the first page about equally often,
  and files and sampled videos come in proportion to their counts.

## Desktop timing of Core's draw (Node 24 on the PC, not a phone)

Three pages from a pool the size of the reference seed: 3,000 files and 12,300 playlist videos,
with 1,000 files and 4,000 videos played. Each line is the median of 50 runs after 20 warm-up runs.

| Draw                                        | before  | after   |
| ------------------------------------------- | ------- | ------- |
| Popularity 3, whole pool                    | 13.3 ms | 2.9 ms  |
| Popularity 3, sampled videos (the app path) | n/a     | 1.4 ms  |
| Popularity 1, whole pool                    | 14.2 ms | 10.2 ms |

On the Xiaomi, the log had `Home Magic Queue seeds` at 106 ms and `Magic Queue pages` at 55 ms. At
the default slider the first no longer runs. The second's draw is about a tenth of what it was.

## For the family session

- **Ready script.** `C:\w\1577-1585-out\session.sh`, run as
  `bash ~/.wave/weak-slot-fifo.sh 5726 bash C:/w/1577-1585-out/session.sh`. It boots, installs,
  seeds, lets the app settle, keeps a snapshot, then runs three interleaved rounds of 0.93.0,
  before and after, each 150 s on Home. The logs land in `C:\w\1577-1585-out\runs\<label>\wave.log`.
  The APKs `before\wave.apk` (base 56edb228c) and `after\wave.apk` (this change on that base)
  are JS repacks. Both path bugs are fixed in the script, but the fixed script hasn't run yet.
- **What to look at.**
  - `JS blocked … by Home Magic Queue seeds`: none expected at the default slider.
  - `JS blocked … by Magic Queue pages`: should stay under 50 ms.
  - `Read "read Home's playlist seed ids"`: shouldn't appear at the default slider.
  - `Read "draw Home's playlist seeds"`: tens of rows at most.
  - Whether the row's pages arrive before the `Home mix inputs` blocks end.
- **The weak emulator.** It logs only blocks over 50 ms. In #1583's runs, neither of the two
  blocks above came over that threshold, so the read lines and the row's arrival may be all the
  emulator shows.

## Unverified

- **Xiaomi criterion.** "Home Magic Queue seeds" and "Magic Queue pages" under 50 ms is not
  measured on the Xiaomi or the emulator.
- **0.93.0 comparison.** "No step slower than 0.93.0" is not measured. The family session owns it.
