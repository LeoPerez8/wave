# Speed after #2691: 2.17.2-ti against 2.23.2-ti

In progress. No timed tap or screen has a valid result yet; this holds what is measured so far.

- **A**: v2.17.2-ti, `7398f9f70`. **B**: v2.23.2-ti, `fc209e798`.
- B does not have release 5 of the speed work, so nothing here speaks for it.
- The comparison covers every change between the two tags, not only #2691.
- Data: the reference seed (3,000 songs, 900 artists, 1,500 albums, 26,700 entries in 60 playlists,
  the largest with 3,858, and 12,000 plays). It is the same in both versions.

## Database operations, timed on the PC

These ran in Node on the PC, not on the emulator or a phone, so read the ratios and not the
milliseconds. Each value is the median of six runs, with the lowest and highest run in brackets.
A and B alternated. p is an exact Mann-Whitney test on the runs' medians. Two of the eight pairs
ran while the PC was at 89-100% CPU; they were left out and two more were run.

| Operation                                    | A, ms               | B, ms               | Change | p     |
| -------------------------------------------- | ------------------- | ------------------- | ------ | ----- |
| Playlist check after an edit, mid-size       | 109.8 (106.1-176.8) | 1.6 (1.6-1.7)       | -99%   | 0.002 |
| Playlist check after an edit, 3,858 entries  | 112.9 (106.1-148.0) | 16.1 (15.3-17.4)    | -86%   | 0.002 |
| Playlist check, full count                   | 110.2 (106.9-118.1) | 116.8 (109.8-121.6) | +6%    | 0.132 |
| End of a scan, matching every playlist entry | 69.4 (67.7-73.6)    | 2.2 (2.1-2.2)       | -97%   | 0.002 |
| End of a download, matching one new song     | 0.24 (0.23-0.25)    | 0.27 (0.26-0.46)    | +15%   | 0.002 |
| Scan with 150 changed songs, matching them   | 0.85 (0.81-0.88)    | 0.95 (0.94-1.00)    | +12%   | 0.002 |
| Recap of a year, reading plays               | 315.1 (305.7-326.9) | 182.2 (179.6-188.7) | -42%   | 0.002 |
| Recap of a month, reading plays              | 188.0 (184.1-195.9) | 59.9 (58.6-66.0)    | -68%   | 0.002 |

## Work counted, not timed

Rows returned to JavaScript by one operation. Rows SQLite walks inside a query are not counted.

| Operation                                    | Rows, A | Rows, B | Queries, A | Queries, B |
| -------------------------------------------- | ------- | ------- | ---------- | ---------- |
| Playlist check after an edit, mid-size       | 26,700  | 314     | 1          | 2          |
| Playlist check after an edit, 3,858 entries  | 26,700  | 3,918   | 1          | 2          |
| Playlist check, full count                   | 26,700  | 26,760  | 1          | 2          |
| End of a scan, matching every playlist entry | 29,701  | 1       | 4          | 3          |
| End of a download, matching one new song     | 1       | 1       | 2          | 2          |
| Scan with 150 changed songs, matching them   | 150     | 150     | 2          | 2          |
| Recap of a year, reading plays               | 65,159  | 35,282  | 37         | 14         |
| Recap of a month, reading plays              | 30,741  | 6,496   | 27         | 14         |

What one row mounts, from the render harness:

| Row          | Elements, A | Elements, B | Icon paths, A | Icon paths, B |
| ------------ | ----------- | ----------- | ------------- | ------------- |
| Song row     | 35          | 30          | 8             | 3             |
| Playlist row | 22          | 17          | 6             | 1             |

## Part 2: where B's JavaScript time goes

These are shares taken **under load**, on 2.23.2-ti only. They rank costs inside the JavaScript
thread. They are not milliseconds and not a before/after result.

- Device: `wave-marquee, fast profile: 4 cores on 4 host CPUs, GPU host, 4096 MB`.
- One app session with Hermes's sampling profiler on. Each share is of the samples in which
  JavaScript was running, in the 1.5 seconds after each tap.
- The PC was busy, so the sampler reached only 80 to 100 samples a second. Differences under about
  5 points mean nothing. Search is one tap and Back from the pages has few samples.
- The app had been open for one minute when the taps began, so its start-up work was still running.
  The emulator was online for the first part of the session. Both raise the background column.

| Interaction                  | Taps | Busy samples | Background work | Native view work | Garbage collection | Context changes | Clock reads |
| ---------------------------- | ---- | ------------ | --------------- | ---------------- | ------------------ | --------------- | ----------- |
| Search, first open           | 1    | 81           | 40%             | 10%              | 5%                 | 7%              | 15%         |
| Tab to Library               | 5    | 216          | 32%             | 9%               | 7%                 | 10%             | 14%         |
| Tab to Playlists             | 5    | 238          | 27%             | 16%              | 6%                 | 8%              | 14%         |
| Tab to Home                  | 5    | 274          | 28%             | 5%               | 10%                | 13%             | 13%         |
| Open the 3,858-song playlist | 5    | 352          | 2%              | 17%              | 13%                | 8%              | 5%          |
| Back from the playlist       | 5    | 206          | 32%             | 6%               | 5%                 | 6%              | 21%         |
| Open Now Playing             | 5    | 440          | 29%             | 13%              | 14%                | 3%              | 2%          |
| Close Now Playing            | 5    | 126          | 13%             | 12%              | 5%                 | 2%              | 9%          |
| Library > Playlists          | 4    | 323          | 0%              | 14%              | 11%                | 5%              | 2%          |
| Open Songs                   | 4    | 293          | 0%              | 21%              | 15%                | 3%              | 2%          |
| Hold a song                  | 4    | 370          | 2%              | 30%              | 16%                | 6%              | 0%          |

The columns overlap: a clock read inside background work counts in both. "Native view work" is
`completeRoot` and `createNode`, the calls that hand a new tree to the native side.

### Threads on a tab switch

Median share of the UI, render and JavaScript threads' CPU over 18 switches in B, also under load:

| To        | Switches | UI  | Render | JavaScript |
| --------- | -------- | --- | ------ | ---------- |
| Library   | 7        | 13% | 70%    | 17%        |
| Playlists | 5        | 8%  | 77%    | 15%        |
| Home      | 6        | 9%  | 72%    | 19%        |

Emptying the JavaScript thread would remove at most about a fifth of this CPU. That bounds CPU, not
the time to first content, which has not been measured. What the render thread draws has not been
broken down either.

In one B arm, 2 of 10 tab switches also re-rendered Home's content (24 tile layout effects each).

### Costs found in the code

- `mapInSteps` reads the clock after every database row (`packages/client/src/db/offThreadReads.ts:549`).
  Core's slicer reads it about once a millisecond (`packages/core/src/backgroundWork.ts:76`). In a
  start-up profile this loop made 44% of all clock reads, and clock reads were 10% of all samples.
- `propagateContextChanges` and `propagateParentContextChanges` take 8% to 13% of the JavaScript of
  a tab switch: React walking mounted trees after a context value changed. Which context is not
  known yet.
- `selectReleaseAnswers` (`packages/client/src/db/releaseDates.ts:71`) was 26% of the samples after
  opening Now Playing. It is background work that landed there, not part of the opening.
- `rememberPathStates` (`packages/core/src/pathStates.ts:55`) was 11% of Library > Playlists.

## Not measured yet

- Every before/after time of a tap, a screen or a launch.
- Stats: the profile session did not find it on Home.
- The start-up profile by screen, the render thread's own costs, and the cost of covers.
- Sort keys, date formatting and the queue save, on Hermes.
