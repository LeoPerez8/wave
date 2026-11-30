# #1584 A Magic Queue asks for its radio at the tap and ranks the Library once per batch

Ticket #1584, part of spec #1577. Branch `feat/1584-magic-queue-radio-first`, based on the
integration branch `feat/1577-cheaper-computations` at `0a0ce61ae` (#1580 and #1582 merged).

## What changed

- **The radio read starts at the tap.** A batch (`MagicQueue.ts` › `pick`) used to build its
  genre profiles over the whole Library, map and index the Library, and rank the radios once
  before any network read started. It now draws its radios first and calls `startMagicRadioRead`.
  That snapshots what the readers hold and forks the reads. Each radio's `low` is an Effect that
  waits for the plan, and only a continuation read waits for it. A first page (or a cached
  page's refresh) starts at once. The plan is still `magicRadioReadPlan` over a ranking of what
  the radios held when the reads started, as before. `songRadioSession.read` takes
  `low: boolean | Effect<boolean>`. A continuation's deadline is taken after the wait.
  `releaseMagicRadioRead` settles an undecided plan as "not low", so a batch that stops early
  leaves no read waiting.
- **The Library half of a ranking is prepared once per batch.** Core's new
  `radioRankingLibrary(Steps)` walks the seed's graph neighbourhood once and marks each Library
  song as near or not. Each kept song's genre fit, signal weight and taste are computed when a
  ranking first keeps it, and memoised. Every original ranking of the batch (the plan ranking, the
  ranking after the reads, and a faithful session's fallback) reuses it while the session's
  signals are the same array. Before, every ranking walked the neighbourhood again and weighed
  every near song again.
- **Session signals are indexed once per ranking** (by song and by artist) instead of every
  candidate scanning every signal. A signal counts once per candidate, as before.
- **Popularity is read only when asked**, through #1582's `rankingPopularity` (one grouped count
  for the radios' songs). The catalog-wide popularity Map is gone.
- **DJ mood features of the catalog are read by a join** (`djCatalogMoodFeatureRows`, which joins
  `dj_mood_features` with `candidate_songs`). The catalog's video ids are no longer passed into
  the read. `songGenres` still takes the catalog's ids.

## Results are equal

Core (`node --test` in `packages/core`), `radioRankingLibrary.test.ts`:

- An oracle copy of the pre-#1584 ranking matches the new one over 400 random scenarios: pages,
  Library, local recordings, signals of every kind, taste, graph, genres, and every Faithfulness
  and Popularity step.
- A Library half prepared once ranks like an unprepared ranking for three option sets, over 200
  scenarios.
- A ranking without Library songs never walks the graph.
- For the same inputs and the same random source, a batch plans its reads (`magicRadioReadPlan`)
  and completes (`completeMagicRadioBatch`) as before, over 100 scenarios.

App: `songRadioSession.test.ts` covers the two cases. A read whose plan is pending reads its first
page at once, and reads the continuation only once the plan says low. A plan that says not low
reads none. Client: `djMoodFeatures.test.ts` checks that the joined read equals the read by the
catalog's ids.

## Measurements

### Emulator: not measured, criterion unverified

My own weak-profile instance could not be booted on 29 November 2026. Seven emulator instances
from other sessions were running, and the machine had 1.0–1.6 GB of free memory. The weak profile
asks for 4096 MB. The #1578 note records that a 4096 MB boot timed out with five instances up, and
that every emulator on the machine died at once under memory pressure. Booting one would have put
the other sessions' instances at risk, so I didn't.

I checked again at 21:00 under the weak-slot rule (`~/.wave/weak-slot.sh`, one of 3 CPU slots per
measurement). Nothing had changed: 1.2 GB was free and the emulators held 8.7 GB. All 3 slots were
held by live measurements (ports 5636, 5660 and 5620). The slots share out CPUs, but memory is what
stops a boot here. A later measurement has to run inside a free slot, and only once about 5 GB is
free.

So these criteria are **unverified**:

- "Magic Queue radio … took" starts within a few hundred ms of the tap.
- "Magic Queue first batch" is about the radio time plus 1 s.
- There are fewer "Magic Queue batch" blocks.
- The 0.93.0 comparison.

Even with a booted instance, the reference seed holds no radio pages or saved mixes (#1582's
note). A Magic Queue batch needs network on and a start from a song (Now Playing › Magic Queue).
The radio read then fills the pages.

Nothing here is known to be slower than 0.93.0. That is unmeasured, not shown.

### Host proxy: a batch's original rankings (Node 24, this machine)

`/c/w/1577-1584-out/bench.ts`. It compares `rankRadioSongs` at `0a0ce61ae` with this branch:
`radioRankingLibrary` once, then the rankings with it. The setup is 3 radios × 50 songs, 400
artists, 40 signals, taste over 200 songs and 100 artists, and a 60-artist graph. Each row is the
median of 25 runs after warm-up. Both rankings were checked equal in every row.

| Library songs | original rankings per batch | before | after  |
| ------------- | --------------------------- | ------ | ------ |
| 3,000         | 2                           | 3.7 ms | 3.2 ms |
| 3,000         | 3 (faithful fallback)       | 5.1 ms | 4.2 ms |
| 8,000         | 2                           | 4.8 ms | 4.4 ms |
| 8,000         | 3 (faithful fallback)       | 8.2 ms | 7.0 ms |

A first version weighed every Library song when the half was prepared. It was slower than before
(3,000 songs, 2 rankings: 4.7 ms against 3.2 ms), because the old ranking skipped songs far from
the seed before weighing them. Weighing lazily, a song when a ranking first keeps it, fixed that.

The ranking is a small part of a batch on the host. The change the ticket is after is the order:
the radio's network wait now overlaps the Library's profile, mapping and indexing instead of
following them. Only the emulator log can show that gain.
