# #1587: the artist graph takes in each write

The artist graph's build is kept between reads. A play feeds only the plays after the ones taken
in, a catalog add feeds the songs it wrote or pruned, and a saved page feeds the pages again.
Edges are combined per artist when someone asks for them. Plays are read with their song id, and
each played song's artists once.

## Emulator (weak profile, #1559): not measured

The emulator criterion is **unverified**. Two sessions were tried on 29-30 November:

1. The first ran inside `weak-slot.sh 5587`, but its seed failed: another session was writing
   the same `%TEMP%\wave-seed` folder at the same time (`adb: failed to stat local file`), so the
   database held 22 plays instead of 12,000. Also, the repacked "after" APK (version code 8502,
   from the kept base APK) wouldn't install over the 9900 build without `-d`. Every number from
   that session is discarded (`C:\w\1577-1587-out\runs-invalid-1`).
2. The second (private seed folder, `install -d`) waited 2 hours for a weak slot and never got
   one: all three were held by other tickets' sessions. It never booted.

Scripts to rerun it: `C:\w\1577-1587-out\session.sh` and `measure.sh`. They boot, seed, settle
and snapshot, then run three interleaved rounds of 0.93.0, the integration branch before this
change (#1578's "after" APK, same tree 76c1fde) and this branch. Each launch has 150 s on Home,
then a media-key play and two skips 30 s apart. Run them with
`bash ~/.wave/weak-slot.sh 5587 bash ~/.wave/heavy.sh bash C:/w/1577-1587-out/session.sh`, and
count `JS blocked … by Home artist graph` / `by Artist graph` lines after the play.

## Desktop (Node, sql.js, the 12,000-song fixture with 54,000 plays): a rough reading

Median of 7, one machine, not phone timings:

|                                | Before (full build per read) | After one play (kept) |
| ------------------------------ | ---------------------------- | --------------------- |
| Graph read                     | 427–447 ms                   | 26–28 ms              |
| of which: the plays read (SQL) |                              | 25 ms                 |
| of which: graph work in JS     |                              | about 1 ms            |

The reading that's left is the plays' seal, one aggregate over every play (count and sums) that
catches a play removed, edited, attached or written back in time. In sql.js it runs on the same
thread. On the phone it replays off the JS thread on a read connection, over 12,000 plays.

## What isn't measured

- Graph time after one play on the weak emulator, and how it compares with 0.93.0.
- The Xiaomi's "Home artist graph" lines per session (#1595 is the owner's).
