# #3390 What the speed log costs, and the lines that only count

The speed log (tag `WaveTiming`) has to cost less than the slowness it looks for. Its rules:

1. Keep numbers in memory of a fixed size. Write text only for something slow.
2. Write while nothing moves. A batch waits for the finger, the transition and the quiet after it, and
   asks again every 500 ms. After 10 s it stops waiting for the quiet, never for the finger or the
   transition, unless one lasts a minute (its end was lost) or 1,000 entries wait. A fatal error is
   written at once.
3. Write at most 20 detail lines in any 60 seconds. The rest are counted by kind.
4. Add no render, no message from the UI thread to JS in an animation, and no work on each frame
   outside a transition.

## Cost of each step

Medians of seven rounds in Node 24 on the development PC, the log 10 s full of entries. Hermes is
several times slower, so compare the columns, not the times with a phone's.

| Step                                    | Before   | After    |
| --------------------------------------- | -------- | -------- |
| A render kept for a later block         | 2,127 ns | 13 ns    |
| A React commit noted                    | 3,559 ns | 11 ns    |
| A background slice noted                | 3,879 ns | 19 ns    |
| A touch noted                           | 3,773 ns | 13 ns    |
| A touch counted                         | 69 ns    | 47 ns    |
| A `setImmediate` through the log's wrap | 161 ns   | 151 ns   |
| A line formatted and redacted           | 4,821 ns | 4,368 ns |
| The log trimmed once it is full         | 20 ms    | 18 ms    |

The first four copied an array on each call, to drop what was over 10 s old. They now write over the
oldest slot of a ring. The differences in the last four are noise: what changed is when and how often they run. A trim waits for Wave to
leave the screen unless the log is 512 KB over its limit. During a transition the display's interval is read from
Android once, and again only when a gap doesn't fit it, where it was read on every frame.

Replaying a phone's log through the new rules wrote 67% fewer speed lines and 40% fewer bytes,
before the counting lines below are added.

## What it asks of the phone

Counted on the real modules with a pretend phone at 125 frames a second
(`apps/mobile/src/log/speedLogRig.ts`). These are counts, not times. `Today` is Wave 3.14's log.

| Case                                     | What                    | Off | Today   | New     |
| ---------------------------------------- | ----------------------- | --- | ------- | ------- |
| A tap, 500 ms transition                 | Calls from JS to native | 1   | 64      | 9       |
|                                          | JS frame callbacks      | 1   | 61      | 61      |
|                                          | Lines                   | 0   | 1       | 0       |
| A slow tap, 670 ms transition            | Calls from JS to native | 1   | 85      | 12      |
|                                          | Lines (bytes)           | 0   | 4 (679) | 2 (511) |
| A 10 s scroll, a 60 ms block each second | Writes during it        | 0   | 3       | 0       |
|                                          | Lines                   | 0   | 10      | 0       |
| A minute with a block each second        | Lines                   | 0   | 60      | 15      |

`speedLogBudget.test.ts` holds the log to it: in a 25 s scroll no native call, frame callback or
write; at rest nothing runs; 59 slow blocks in a minute write 20 lines and count 39 as dropped.

Two limits. The JS frame callbacks of a transition stay, as the summary, `field_timing.py` and the
older runs all read the JS count. And JS doesn't hear the lift of a finger a list took over, so it takes
it as down for 3 s: a longer drag without a new touch may see one write, off the JS thread.

## Measuring it on the emulator

`EXPO_PUBLIC_WAVE_SPEED_LOG` chooses the log in a perf build. Every other build ignores it.

| Arm of `isolation.ts` | Value   | What it does                                                                   |
| --------------------- | ------- | ------------------------------------------------------------------------------ |
| `log-off`             | `off`   | No block observer, commit hook, frame callbacks or `WaveTiming` line           |
| `log-today`           | `today` | Wave 3.14's lines, thresholds, write times and reads of the display's interval |
| `combined`            | `new`   | What this page describes                                                       |

    node scripts/perf/isolation.ts log-off timing ../log-off.json bash scripts/perf/lab-x86.sh ../log-off.apk

Then `perf.ts ab` on two of the APKs. `log-today` already keeps its spans in the ring, so for the full
cost of the old log compare with an APK of `main` from before #3390. With `off` the interaction
marks still run, since the runner reads them, but `emulator-check` has no summary to judge.

## The lines

All are written beside `Speed since`, when Wave leaves the screen, and each starts over. A screen is its
route's pattern or `Now Playing`. At most 64 names are kept, and 12 are written, by total time; the
rest are added up as `others`.

    Short JS blocks since 14:02: 41 in 2.9 s (23 soon after a touch); rendering SongList on /songs 12 in 860 ms, longest 96 ms (7 soon after a touch); …
    Short Library reads since 14:02: 9 in 240 ms; …
    Background slices since 14:02: 130 in 610 ms; scan 90 in 400 ms, longest 12 ms; …
    Speed lines dropped since 14:02: 12 (JS block 9, library read 3)
    Tap to sound since 14:02: play, from a file 9: median 80 ms p90 210 ms; skip, streamed 4: median 640 ms p90 1.4 s; unheard 1

- A short block is from 50 to 100 ms, and a short read from 16 to 50 ms. `Soon after a touch` is a touch
  within the second before the block, or during it.
- Tap to sound counts from the finger's lift to the player saying it plays (another song, for a skip or a song
  tap) or stopped. The phone's own audio delay comes after that. `Unheard` had no answer in 15 s. One over a second has its own line: `Slow sound: skip, streamed, 1.4 s from the tap to playing`.
- A seek isn't timed, as the player doesn't say when its sound is back.

`Speed since` ends with what its `unknown` touches were: `unknown that a control felt: 9 of 13 on /`. The
other 4 were taps nothing answered.

Lines that changed:

    JS blocked 320 ms on /library by rendering untimed components: StatsPage > Chart, Row; 40 ms after a touch; during push
    Slow push to /songs from /library: … (budget …); …; content 900 ms; reads: Songs 210 ms; missed 4 frames (longest gap 180 ms; JS), 2 frames (longest gap 60 ms; UI)

- `StatsPage > Chart, Row` is the outermost component of the last commit that rendered, then those it spread into.
  It is read from React's own tree after a block of 100 ms or more, 500 nodes at most.
- `A touch waited for it` stands in for the time after a touch when the touch came during the block.
- A slow tap's line tells its slow screen and missed frames, which had lines of their own.
