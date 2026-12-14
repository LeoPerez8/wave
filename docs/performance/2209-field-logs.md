# Native interactions (#2209) in field logs

Did the native interactions work (#2209: #2213, #2214, #2215, #2216, #2217, #2220, #2223) make Wave
faster on real phones? This compares the app logs phones uploaded (`scripts/fetch-logs.sh`) for the
builds before it and after it. No emulator runs. Logs fetched 2026-12-14 at 20:20 UTC, the 9 days
the `wave-logs` bucket held (each upload carries the phone's whole log, so entries go back to
October).

## Builds

| Group         | Builds                                   | What they ran                                                                            |
| ------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| Before        | 1.60.0 to 1.70.0 (12 to 14 Dec)          | the old interaction path                                                                 |
| Before, older | 1.48.0 to 1.58.0                         | the old path, for context                                                                |
| 1.71.0        | 1.71.0 (14 Dec, 09:00 to 14:44 UTC)      | #2220 landed; hidden player surfaces swallowed taps (#2223), so it logged almost no taps |
| After         | 1.72.1 to 1.72.5 (14 Dec from 17:02 UTC) | #2220 restored with the touch fix (#2223)                                                |

1.71.1 and 1.72.0 shipped the revert (#2221) and count as before; no phone logged a tap on them.

## Sample

Seven phones uploaded logs. Three ran a build from after the change, all three with builds from
before it too, so the comparison is mostly within each phone:

| Phone               | Android  | Before (1.60 to 1.70) | After (1.72.x)       |
| ------------------- | -------- | --------------------- | -------------------- |
| A, Xiaomi           | 15       | 11 launches, 102 taps | 2 launches, 12 taps  |
| B, Galaxy S24 class | 17       | 2 launches, 6 taps    | 2 launches, 23 taps  |
| C, Galaxy S24 class | 17       | 5 launches, 111 taps  | 6 launches, 234 taps |
| Four other phones   | 16 to 17 | 165 taps (two phones) | none                 |

After is about three hours of use on one phone (C) and a few minutes on two others. Read every
"after" number with that in mind.

## How it's measured

Each tap at or under budget writes nothing of its own; the "Speed since" summary Wave writes every
few minutes counts every tap by kind with its median and p90 (first frame on screen, JS first
frame, response). A slow tap also writes its own `Slow …` line. The numbers below pool summary
windows: the n-weighted median of the window medians, and the same for p90. That's an estimate of
the pooled median, not an exact one. Budgets come from Core's `TIMING_BUDGETS`.

## Results

First frame on screen, ms (median / p90), taps in brackets. "All" pools every phone; "paired" keeps
phones A, B and C only.

| Scenario                          | Before, all      | After, all       | Before, paired | After, paired  | Verdict          |
| --------------------------------- | ---------------- | ---------------- | -------------- | -------------- | ---------------- |
| Tab switch                        | 134 / 216 (41)   | 61 / 79 (130)    | 122 / 216 (27) | 61 / 79 (130)  | Better           |
| Push (open a screen)              | 181 / 267 (26)   | 105 / 149 (30)   | 135 / 151 (12) | 105 / 149 (30) | Better           |
| Pop (Back)                        | 146 / 177 (38)   | 68 / 68 (8)      | 59 / 132 (24)  | 68 / 68 (8)    | Unknown (8 taps) |
| Now Playing open                  | 30 / 36 (44)     | 30 / 37 (21)     | 32 / 36 (32)   | 30 / 37 (21)   | Same             |
| Now Playing close                 | 69 / 100 (26)    | 39 / 64 (17)     | 41 / 60 (15)   | 39 / 64 (17)   | Same to better   |
| Queue                             | 139 / 142 (25)   | 94 / 126 (20)    | 139 / 139 (18) | 94 / 126 (20)  | Better           |
| Long-press menu (after its delay) | 82 / 96 (75)     | 98 / 124 (13)    | 74 / 96 (62)   | 98 / 124 (13)  | Worse, #2239     |
| Home content                      | 226 (41 windows) | 133 (20 windows) | 159            | 133            | Better           |

Response (touch to the first JS reaction) moves the same way: tab 87 → 46 ms, push 162 → 75 ms,
pop 62 → 33 ms. Now Playing open's response is 8 → 5 ms.

On phone C alone, the one with real use on both sides: tab 114 → 61 ms, push 135 → 105 ms, Queue
140 → 106 ms, Now Playing open 22 → 24 ms, Now Playing close 35 → 38 ms, long-press menu
43 → 98 ms.

### First Now Playing open after a launch

The first open of a process can only be told apart when the first summary window holding an open
has exactly one. That held for 15 of the 22 launches on 1.60 and later.

| Builds        | First opens (phones) | First frame median / p90 / max | Response median | Later opens, first frame median |
| ------------- | -------------------- | ------------------------------ | --------------- | ------------------------------- |
| Before, older | 23 (3)               | 34 / 55 / 516 ms               | 10 ms           | 31 ms                           |
| Before        | 8 (4)                | 29 / 41 / 66 ms                | 12 ms           | 30 ms                           |
| After         | 6 (2)                | 30 / 32 / 38 ms                | 4 ms            | 26 ms                           |

The first open's dropped frames, from the first `Now Playing open … missed` line of each process:
the UI thread missed a median of 2 frames before (15 launches, 5 phones, longest gap 106 ms) and 1
after (7 launches, 2 phones, longest gap 69 ms); JS missed 4 in both. No phone logged a slow Now
Playing open on 1.72.x (11 slow ones before, 63 ms first frame median).

Verdict: **same**. The log doesn't show the first open getting slower, but it measures only the
sheet's first frame and the dropped frames of its rise, not when the artwork and controls are drawn
or whether the song had changed while the sheet was closed. #2237 (in progress) follows a
regression in the rise's dropped frames after a song change, which began with 1.67.0, before this
work.

### Smoothness and stability

|                                      | Before (paired)                  | After            |
| ------------------------------------ | -------------------------------- | ---------------- |
| Hitches (500 ms to 3 s) per 100 taps | 13.7                             | 0.7              |
| Freezes (3 s or more)                | 35, all on phone A (11 launches) | 0 in 10 launches |
| JS blocks over 50 ms, median         | 75 ms                            | 64 ms            |
| Taps over budget                     | 61%                              | 70%              |
| Crashes, ANRs                        | none recorded                    | none recorded    |

Phone A, the one that froze, ran 1.72.x for two launches only, so the freeze count after says
little. The summaries' `slow` count stayed near two thirds of taps on both sides. No session ended in a crash or ANR in either
group; the "closed by Android" lines are background kills, too few per build to compare.

## Verdict per scenario

- Better: tab switch, push, Queue, Home content, hitches.
- Same: Now Playing open, including the first open after a launch; Now Playing close.
- Worse: long-press menu first frame, 43 → 98 ms on phone C (#2239).
- Unknown: pop (8 taps after), launch time, memory, crashes (none either side).

## What the logs couldn't tell

- Launch time: no line times a launch. Home content after a launch is the nearest proxy.
- Memory: Wave logs memory only while downloading and on Android's low-memory warnings in the
  background.
- The first Now Playing open is recoverable for about two thirds of launches, and only its first
  frame and dropped frames are logged.
- Which path (native or fallback) served a tap, and how long Wave was on screen in each window.

#2240 proposes the lines that would close these gaps.

## Reproducing

From the repo root, on the owner's machine (`apps/sync/README.md` › App logs): list the account
folders under `logs/` in the `wave-logs` bucket, run `scripts/fetch-logs.sh <account id> 9` for each
into a folder outside the repo, then:

```sh
python -I scripts/research/field_timing.py <folder with the wave-log-*.txt files>
```

The fetched logs hold song titles and account ids: keep them out of the repo.
