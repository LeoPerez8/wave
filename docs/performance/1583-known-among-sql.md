# #1583: known videos and Home's playlist seeds asked of SQL

**These are emulator results, not Xiaomi ones.** They come from the calibrated weak profile
(#1559), `wave-marquee` on port 5684, run inside `~/.wave/weak-slot.sh` on 2026-11-30. The seed
is the reference seed from `scripts/perf/seed.ts`. Each run is one cold launch followed by 240 s
on Home. The three builds were interleaved, three rounds each.

- **0.93.0:** the release APK (`C:\w\1574-out\v0930\apk\wave.apk`).
- **before:** a JS repack of `feat/1577-cheaper-computations` at 8cdd6343a (#1580, #1582 and
  #1584 included).
- **after:** a JS repack of this branch at 637fe4313, on the same base. The later merge of #1578
  into this branch was not repacked.

## The two reads (the app log's `Read "…" held JS` lines)

| Run                                 | 0.93.0              | before              | after                |
| ----------------------------------- | ------------------- | ------------------- | -------------------- |
| read the videos the owner knows, r1 | 1.5 s (20,500 rows) | 2.4 s (20,500 rows) | not read             |
| r2                                  | 2.1 s (20,500 rows) | 1.8 s (20,500 rows) | not read             |
| r3                                  | 2.1 s (20,500 rows) | 1.8 s (20,500 rows) | not read             |
| read Home's playlist seed ids, r1   | 2.4 s (12,300 rows) | 1.3 s (12,300 rows) | 897 ms (12,300 rows) |
| r2                                  | 1.0 s (12,300 rows) | 1.4 s (12,300 rows) | 425 ms (12,300 rows) |
| r3                                  | 1.1 s (12,300 rows) | 1.2 s (12,300 rows) | 322 ms (12,300 rows) |

- **Known videos.** Home no longer reads the whole set. `knownAmong` asks only about the saved
  mixes' new songs. This emulator has no network and no saved mixes, so it asked about none, and
  no `read which videos the owner knows` line came above the log's threshold.
- **Playlist seed ids.** The read is now one `SELECT DISTINCT` over `playlist_items_video_idx`,
  where it used to return one row per playlist item (26,749 on the phone) with JSON read on each
  row. It still returns the 12,300 distinct videos, because Core's Magic Queue draw still takes
  the whole pool. Getting tens of rows needs #1585's uniform draw, which uses the new
  `playlistSeedDraw` read (one statement whose rows are the drawn seeds).

## JS blocks of the work involved (count, sum and max in ms, per run)

| Work                   | 0.93.0 r1 / r2 / r3    | before r1 / r2 / r3     | after r1 / r2 / r3      |
| ---------------------- | ---------------------- | ----------------------- | ----------------------- |
| Home known videos      | 1 · 1600 / 0 / 0       | 1 · 78 / 0 / 1 · 962    | 1 · 79 / 1 · 89 / 0     |
| Home Magic Queue seeds | 0 / 0 / 1 · 140        | 1 · 138 / 0 / 0         | 0 / 0 / 0               |
| Magic Queue pages      | 0 / 0 / 0              | 0 / 0 / 0               | 0 / 0 / 0               |
| Home mix inputs (sum)  | 9,267 / 8,363 / 16,486 | 29,803 / 9,202 / 10,667 | 9,411 / 10,919 / 14,516 |

- **Home known videos.** Two after runs show one block of 79 ms and one of 89 ms, where 0.93.0's
  r2 and r3 show none. The read itself is gone, so these blocks are other work that ran in the
  same slice. Over the three runs, after totals 168 ms and 0.93.0 totals 1,600 ms.
- **Home mix inputs.** This change doesn't touch it. Its median is 10.9 s after against 9.3 s in
  0.93.0, which is slower. These runs swing by more than that difference, and #1578 and #1581 own
  this step.

## Store checks (`packages/client/src/db/playlistSeeds.test.ts`, `mixKnown.test.ts`)

- **Index use.** `EXPLAIN QUERY PLAN` shows the playlist source on `playlist_items_video_idx` for
  four reads: `knownAmong`, the seed pool, `playlistSeedsAmong` and `playlistSeedDraw`. The pool
  scan needs no temp B-tree. With a plain `playlist_id IN (…)` the planner picked the playlist
  order index and sorted. The `+` on that column keeps it on the video index.
- **Same answers.** `knownAmong` gives exactly the asked videos that the whole-set read gives. The
  seed pool equals the old paged read as a set. A draw takes every video of the pool about as
  often.

## Unverified

- **Xiaomi.** There's no Xiaomi log yet, so "tens of rows" on the phone isn't checked. On the
  phone, a re-blend asks about the saved mixes' new songs, a few hundred at most.
