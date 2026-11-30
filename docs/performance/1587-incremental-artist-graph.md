# #1587: the artist graph takes in each write

The artist graph's build is kept between reads. A play feeds only the plays after the ones taken
in, a catalog add feeds the songs it wrote or pruned, and a saved page feeds the pages again.
Edges are combined per artist when someone asks for them. Plays are read with their song id, and
each played song's artists once.

## Desktop (Node, sql.js, the 12,000-song fixture with 54,000 plays): a rough reading

Median of 7, one machine, not phone timings:

|                                | Before (full build per read) | After one play (kept) |
| ------------------------------ | ---------------------------- | --------------------- |
| Graph read                     | 427–447 ms                   | 26–28 ms              |
| of which: the plays read (SQL) |                              | 25 ms                 |
| of which: graph work in JS     |                              | about 1 ms            |

The reading that's left is the plays' seal: one aggregate over every play (count and sums) that
catches a play removed, edited, attached or written back in time. In sql.js it runs on the same
thread. On the phone it replays off the JS thread on a read connection, over 12,000 plays.

## Emulator results (weak profile, #1559): one session, a partial reading

These are emulator results, from one session on 30 November inside `weak-slot-fifo.sh 5587`, on
the seed's 12,000 plays. Each launch was cold, with 150 s on Home, then a media-key play and two
skips, then 100 s more.

- **0.93.0** is `C:/w/1574-out/v0930/apk/wave.apk`.
- **Before** is the integration branch before this change. It's #1578's repacked "after" APK, the
  same tree (76c1fde).
- **After** is this branch, repacked at 3444cb4d8.
- 0.93.0's first round ran while the snapshot was being reseeded, so it is left out; a fourth
  round was run at the end in its place.

**The media keys recorded no play**: every launch ended with 12,000 plays. So graph time after
one play was not measured on the emulator. The numbers below cover the launch alone: the first
build, plus whatever catalog adds Home's mixes made.

`JS blocked … by <name>` lines (50 ms or more) per launch, as count / sum / max in ms:

| Name              | 0.93.0 r2 · r3 · r4                         | Before r1 · r2 · r3                        | After r1 · r2 · r3                           |
| ----------------- | ------------------------------------------- | ------------------------------------------ | -------------------------------------------- |
| Home artist graph | 0/0/0 · 2/165/88 · 4/965/418                | 2/327/250 · 2/399/342 · 0/0/0              | 1/67/67 · 0/0/0 · 0/0/0                      |
| Artist graph      | 25/1773/306 · 32/2112/184 · 17/1611/449     | 24/1456/82 · 12/785/153 · 20/1159/90       | 16/977/90 · 8/447/64 · 14/904/112            |
| Home mix catalog  | 1/53/53 · 0/0/0 · 1/1000/1000               | 0/0/0 · 0/0/0 · 2/690/636                  | 0/0/0 · 1/77/77 · 1/1100/1100                |
| Home mix inputs   | 96/7921/580 · 108/10535/407 · 127/11280/288 | 88/6742/356 · 117/11290/1100 · 95/7240/478 | 91/7718/433 · 113/10523/679 · 122/13591/1100 |

What the session shows:

- **Graph blocks fall.** "Home artist graph" falls from 0–4 blocks to 0–1. "Artist graph" (the
  graph as the Artist mixes ask for it) falls from 12–24 blocks and 0.8–1.5 s with Before, and
  17–32 blocks and 1.6–2.1 s with 0.93.0, to 8–16 blocks and 0.4–1.0 s.
- **One step's maximum is above 0.93.0's.** One "Home mix catalog" block took 1.1 s in after-r3,
  against 1.0 s in 0.93.0-r4. The same second's log says "main thread busy 1.1 s". A 1.1 s
  "Home mix inputs" block appears in that launch, and in before-r2 too. That points to an
  emulator stall landing on whatever ran, not to this change. The catalog's first read per launch
  is whole in every build. It is still a measured step slower than 0.93.0, so it is stated here.
- "Home mix inputs" isn't this ticket's work; its spread is the run-to-run variance #1578 saw.

## What the family session should look at

- Graph time after a play. The media key didn't start playback on the seeded queue; start it with
  perf.ts `--playing`, or by tapping Play in Now Playing. Then count the `JS blocked … by Home
artist graph` and `by Artist graph` lines from the play's time onwards. After this change there
  should be none past the launch's first build.
- The same lines per launch, against 0.93.0 and main, as in the table above.
- Scripts: `C:\w\1577-1587-out\session.sh` and `measure.sh`. Two pitfalls:
  - seed.ts `--local` builds the seed without pushing it. Point TEMP and TMP at a private folder
    instead, so concurrent sessions don't share `%TEMP%\wave-seed`.
  - The repacked APK's version code is 8502, so it needs `adb install -r -d`.
- Logs from this session: `C:\w\1577-1587-out\runs\<label>\wave.log`.

## What isn't measured

- Graph time after one play on the weak emulator.
- The Xiaomi's "Home artist graph" lines per session (#1595 is the owner's).
