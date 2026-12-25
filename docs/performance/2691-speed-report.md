# Speed after #2691: 2.17.2-ti against 2.23.2-ti

**No tap, screen or launch got measurably faster to the finger on the emulator, and no slowdown is
confirmed.** The database work behind an edit, a scan and Recap did get much cheaper, and B does less
background JavaScript.

- **A**: v2.17.2-ti, `7398f9f70`. **B**: v2.23.2-ti, `fc209e798`.
- B does not have release 5 of the speed work, so nothing here speaks for it.
- The comparison covers every change between the two tags, not only #2691.
- Data: the reference seed (3,000 songs, 900 artists, 1,500 albums, 26,700 entries in 60 playlists,
  the largest with 3,858, and 12,000 plays). It is the same in both versions.

## What still costs most

Ordered by how much each could give back. "Ceiling" is what switching it off gave, or its share.

| Cost                                           | Where                   | Ceiling                                                                       | File                                                                                           |
| ---------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Press animation on the tab button              | Tab switches            | 89% of the render work left with slide and glass off; first content unchanged | `apps/mobile/src/motion/Press.tsx:155`, `:488`                                                 |
| Tab slide                                      | Tab switches            | 83 ms of render work, 19%; first content unchanged                            | `apps/mobile/src/chrome/tabEntry.ts`                                                           |
| Background reads for suggestions               | Opening a playlist      | 22% of JavaScript samples                                                     | `packages/client/src/db/recommendationPages.ts:28`                                             |
| Glass behind the bars                          | Tab switches            | 50 ms of the first frame; about 30 ms of first content, not significant       | `apps/mobile/modules/wave-glass/android/src/main/java/expo/modules/waveglass/WaveGlassView.kt` |
| Context walks from expo-router's routing queue | Tab switches            | At most 8% to 13% of JavaScript, for all contexts together                    | `expo-router/build/global-state/routingQueueContext.js:66`                                     |
| Clock read after every database row            | Reads in the background | Clock reads are 13% to 21% of JavaScript after some taps                      | `packages/client/src/db/offThreadReads.ts:549`                                                 |

The slowest screens to first content in B are Library > Playlists (749 ms), Stats (693 ms) and the
3,858-song playlist (410 ms). They have not been broken down yet.

## Taps on the emulator, before and after

**No interaction got measurably faster to the finger.** These are emulator results, on
`wave-marquee, fast profile: 4 cores on 4 host CPUs, GPU host, 6144 MB`, with full effects.

Each cell is the median, with the middle half of the values in brackets. The arms alternated, and an
arm counts only if other programs on the PC used 1.5 cores or less. Lyrics and genre lookups were off
in both versions, and the emulator was offline.

| Interaction                                 | A, ms               | B, ms               | Change | p     | Taps A / B |
| ------------------------------------------- | ------------------- | ------------------- | ------ | ----- | ---------- |
| Tab switch, all tabs: first frame           | 120.6 (78.9-187.4)  | 104.6 (70.9-183.4)  | -13%   | 0.379 | 30 / 30    |
| Tab to Library: first frame                 | 116.4 (93.2-143.7)  | 98.6 (68.0-158.7)   | -15%   | 0.312 | 12 / 12    |
| Tab to Playlists: first content             | 119.7 (104.8-201.8) | 102.5 (94.0-295.3)  | -14%   | 0.536 | 9 / 9      |
| Tab to Home: first content                  | 208.7 (131.4-271.9) | 241.9 (121.0-288.9) | +16%   | 1     | 9 / 9      |
| Open the 3,858-song playlist: content       | 367.8 (327.6-373.7) | 409.8 (266.1-466.6) | +11%   | 0.768 | 6 / 9      |
| Back from it: first content                 | 103.6 (96.5-107.8)  | 131.2 (109.8-163.4) | +27%   | 0.263 | 6 / 9      |
| Tab switch, all tabs: render thread CPU     | 363.7 (299.2-499.1) | 363.4 (264.5-450.0) | 0%     | 0.589 | 30 / 30    |
| Tab switch, all tabs: JavaScript thread CPU | 98.0 (51.2-213.6)   | 75.5 (39.5-144.7)   | -23%   | 0.264 | 30 / 30    |

The other interactions, in the same layout:

| Interaction                                 | A, ms               | B, ms                | Change | p     | Samples A / B |
| ------------------------------------------- | ------------------- | -------------------- | ------ | ----- | ------------- |
| Cold start: process start to Home's content | 2220 (1987-2236)    | 2099 (1966-2201)     | -5%    | 0.770 | 9 / 9         |
| Cold start: Android's launch time           | 3052 (2884-3118)    | 3199 (2825-3332)     | +5%    | 0.836 | 9 / 9         |
| Cold start: longest frame's work            | 413.5 (363.1-446.9) | 567.3 (443.6-575.5)  | +37%   | 0.042 | 9 / 9         |
| Search, first open: first content           | 211.1 (172.9-271.1) | 167.5 (133.1-234.9)  | -21%   | 0.480 | 9 / 9         |
| Search, first open: whole app's CPU         | 532.2 (478.4-868.8) | 1101.7 (683.7-1513)  | +107%  | 0.013 | 9 / 9         |
| Hold a song: menu's first content           | 70.0 (65.3-95.8)    | 64.9 (61.9-77.9)     | -7%    | 0.427 | 9 / 9         |
| Open Now Playing: first content             | 85.3 (23.1-119.7)   | 42.0 (36.7-89.4)     | -51%   | 0.724 | 9 / 9         |
| Close Now Playing: first content            | 12.7 (9.6-35.1)     | 14.6 (9.9-56.9)      | +15%   | 0.659 | 9 / 9         |
| Library > Playlists: first content          | 721.6 (618.8-807.2) | 749.0 (572.3-1012.7) | +4%    | 0.649 | 11 / 9        |
| Back from it: first content                 | 158.1 (126.0-470.5) | 152.3 (136.3-253.2)  | -4%    | 1     | 12 / 9        |
| Back from it: longest frame's work          | 146.0 (122.6-190.7) | 211.5 (203.4-226.4)  | +45%   | 0.036 | 12 / 9        |
| Open Stats: first content                   | 599.1 (565.1-692.7) | 692.8 (542.9-918.8)  | +16%   | 0.168 | 31 / 30       |
| Back from Stats: first content              | 155.3 (119.0-232.3) | 219.6 (131.8-347.6)  | +41%   | 0.117 | 34 / 30       |

- 3 of the 10 Library > Playlists arms were busy and are out. None of the launch, Search, Now Playing
  and hold arms was busy. Three launch pairs were thrown out because two
  measuring scripts shared the emulator.
- The longest frame of the launch and of Back from Library > Playlists, and Search's CPU, are candidate
  regressions, on weak evidence: about 100 comparisons were made, so about 5 would pass by chance. Search's
  extra CPU is not on its JavaScript, UI or render threads, which did not change.
- Stats was planned at 6 valid arms a side; the alternating order gave A 7. One of 16 arms was busy and
  two recorded nothing. Five taps in A came before Wave was idle and are left out. Earlier Stats arms
  are void: A had opened another page. Every tap counted here opened Stats.
- Thrown out as busy: 2 of 8 tab-switch arms and 5 of 10 playlist arms. 40 earlier arms are also out
  because they recorded no taps at all. No arm was dropped for its result.
- The spread is wide, and one arm's median can be twice another's. A gain of 10% to 20% could hide in
  it. A 2x gain would very likely have shown on tab switches; the playlist has fewer taps.
- **Correction.** An earlier version gave Back from the playlist +171% JavaScript CPU (p 0.008) as a
  possible regression. That figure had each version's idle CPU taken off, and A works in the
  background while idle (about 220 ms a window) where B hardly does. Before that subtraction, Back
  used 260.9 ms of JavaScript CPU in A and 135.7 ms in B (-48%, p 0.002). The fresh arms below agree.
- Every "CPU" row on this page has idle CPU taken off, so it has the same weakness.
- Taps from the same arm are not independent, so the real p values are somewhat higher.

### Is B slower on the 3,858-song playlist?

**Not confirmed, for Back or for Open.** The plan was fixed before the first arm: 6 valid arms a side,
5 opens and Backs in each, order swapped every other pair, every valid arm counted. Of 14 arms, one of
each version was thrown out as busy. "Pooled" adds the 2 A and 3 B arms from the first run.

| To first content | A, ms           | B, ms           | Change | p     | Taps A / B |
| ---------------- | --------------- | --------------- | ------ | ----- | ---------- |
| Back, fresh arms | 130.0 (116-161) | 130.1 (116-158) | 0%     | 0.957 | 30 / 30    |
| Back, pooled     | 123.9 (104-157) | 131.2 (114-160) | +6%    | 0.747 | 36 / 39    |
| Open, fresh arms | 397.9 (300-494) | 409.8 (361-513) | +3%    | 0.189 | 30 / 30    |
| Open, pooled     | 372.5 (304-456) | 409.8 (346-504) | +10%   | 0.225 | 36 / 39    |

- With 95% confidence, the fresh arms put Back in B between 30 ms faster and 29 ms slower, and Open
  between 94 ms faster and 160 ms slower. Open could still hide a real change.
- JavaScript CPU in the tap's window, nothing taken off, fresh arms: Back 249.0 ms in A and 123.4 in B
  (-50%), Open 1,395.5 and 1,268.6 (-9%). Compared by arm medians, p is 0.004 and 0.007.
- No commit was looked for, because there is no confirmed slowdown to trace.

What JavaScript ran in the 2.5 seconds after Back, from one profiled session of 12 Backs in each
version. These are shares of busy samples, not milliseconds.

| Function                                          | A   | B   |
| ------------------------------------------------- | --- | --- |
| Release date lookup (`library/releaseDates.ts`)   | 39% | <1% |
| Reading playlist entries for suggestions          | <1% | 6%  |
| `completeRoot`, handing the new screen to Android | 6%  | 15% |
| React's context walk (both functions)             | 11% | 9%  |

- The release date lookup is background work. A repeats it after the taps, and B stopped:
  `8f8cb5c5e` (#2692) and `8684e1db0` (#2693) changed it. It probably explains most of A's extra CPU.
- Home's re-render is not the cause: `HomeContent` was 1% of A's samples and did not show in B's.
- `completeRoot` has a larger share in B. The timed arms show no cost from it: from the tap reaching
  JavaScript to the commit took 22.7 ms in A and 18.4 in B (p 0.802).
- No function that our releases added stands out in B's Back. The sampler ran at different rates in
  the two sessions, so compare what ran and not how much in total.
- On Open, B's largest JavaScript cost is `recommendationEntriesPage`
  (`packages/client/src/db/recommendationPages.ts:28`), 22% of samples: background reads for
  suggestions. A spent 20% deciding the download button; that is 3% in B (`62b24cc19`, #2695).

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
the time to first content.

### What the render thread draws on a tab switch

From one Perfetto trace of B: 10 switches, 1.2 seconds after each tap, on
`wave-marquee, fast profile: 4 cores on 4 host CPUs, GPU host, 6144 MB`. The trace was on and the PC
had about 1.9 cores of other work, so read this as proportions and counts.

- The emulator has no measured verdict, so it showed the tab slide and glass. A phone measured weak
  skips the slide, and draws opaque bars unless the owner turned Full glass on. This section is about
  a phone with full effects.
- The render thread drew 102 frames, about 10 for each switch. In most of them the whole tab screen
  moved, so it was drawn again.
- Each frame held about 19 render passes, 23 framebuffer changes and 49 rectangle fills.
- 75 of the 102 frames also drew the glass three times: mini player, tab bar and Search. All three
  share one recording of the screen, but each blurs its own copy, so the GPU works on it three times.
- The main thread mostly waited for the render thread.
- Texture uploads were small, and no shader compile appeared among the 32 largest entries.

Passes, frame count, blur and full-screen redraws are properties of what Wave asks for, so they should
carry over to a phone. The driver calls (`rcCreateSyncKHR`, `glBufferDataSyncAEMU` and the other
`encode` entries) are the emulator passing commands to the PC, and should not. The emulator's
milliseconds for blur say nothing about a weak phone's GPU.

### Tab switch with one cost switched off

B only, PC quiet (1.2 cores or less), 6144 MB profile above, 10 switches a run. Slide off and press
off are throwaway builds; the glass was switched by the performance build's glass probe. "First
content" is the tapped tab drawn. "Render work" is the render thread's work over the whole switch.

| Switched off          | Base to compare     | First content, ms | p     | Render work, ms | p      | Frames  | Switches |
| --------------------- | ------------------- | ----------------- | ----- | --------------- | ------ | ------- | -------- |
| Glass behind the bars | as shipped          | 159 → 130         | 0.093 | 435 → 414       | 0.409  | 14 → 16 | 20 / 20  |
| Blur alone            | as shipped          | 159 → 151         | 0.261 | 435 → 436       | 0.610  | 14 → 13 | 20 / 10  |
| Slide                 | as shipped          | 159 → 144         | 0.732 | 435 → 352       | 0.001  | 14 → 12 | 20 / 10  |
| Tab button's press    | slide and glass off | 116 → 115         | 0.625 | 334 → 37        | <0.001 | 14 → 2  | 20 / 20  |

- **The press animation is the largest render cost.** With slide and glass already off, close to what
  a weak phone draws, it makes 12 of the 14 frames and 89% of the render work. The screen settled in
  140 ms without it against 390 with it. It does not delay the tab itself. File:
  `apps/mobile/src/motion/Press.tsx:155` and `:488`, 140 ms in and 140 ms out.
- **Correction.** An earlier version said glass costs half of the first frame (117.5 → 59.5 ms). The
  first frame after a tap is usually the press's, not the tab's. Glass delays that first sign of the
  touch by about 50 ms (119.9 → 70.2, p < 0.001, both runs). On the tab itself its ceiling is about
  30 ms and is not significant. The "first frame" rows in the before/after table have the same limit.
- Glass takes each frame from 1 render pass to about 19, in one trace of each.
- The glass and slide results should carry over to a phone with full effects. A phone measured weak
  skips both. The blur result may not carry over: the PC's graphics card blurs almost for free.
- The press result should carry over to every phone, weak ones too, though a phone's own milliseconds
  will differ.

### Why tab switches walk so much context

An instrumented copy of B's bundle logged every context walk over 24 switches. Each switch walked
about 26,000 to 29,000 nodes of React's tree.

| Context                                                   | Nodes walked per switch | Readers found |
| --------------------------------------------------------- | ----------------------- | ------------- |
| expo-router's routing queue (`routingQueueContext.js:66`) | about 13,000            | none          |
| react-navigation's focus, state and tab contexts          | about 7,000 to 11,000   | some          |
| react-native-screens' `TransitionProgressContext`         | about 2,900             | none          |

The routing queue is the largest. Its provider changes value when a navigation enters the queue and
again when it leaves, and each change walks the mounted screens.

### Why Home re-rendered on tab switches

Home's content re-rendered on all 24 switches, not on 2 of 10 as first recorded. `useSnapshotted`
(`apps/mobile/src/home/homeSnapshot.ts`) listens for a finger while it still holds the saved snapshot.
The React Compiler kept the first copy, so the snapshot never went away, and every touch drew the
saved lists and then the read ones. The earlier count came from render spans, which need a committed
layout effect; Home is hidden for part of a switch, which probably hid the rest.

`d53abd487` (#2733) fixed this in v2.23.3-ti. B does not have it, so B's tab times include this cost.

### Costs found in the code

- `mapInSteps` reads the clock after every database row (`packages/client/src/db/offThreadReads.ts:549`).
  Core's slicer reads it about once a millisecond (`packages/core/src/backgroundWork.ts:76`). In a
  start-up profile this loop made 44% of all clock reads, and clock reads were 10% of all samples.
- `propagateContextChanges` and `propagateParentContextChanges` take 8% to 13% of the JavaScript of
  a tab switch. The contexts are named above.
- `selectReleaseAnswers` (`packages/client/src/db/releaseDates.ts:71`) was 26% of the samples after
  opening Now Playing. It is background work that landed there, not part of the opening.
- `rememberPathStates` (`packages/core/src/pathStates.ts:55`) was 11% of Library > Playlists.

## Not measured yet

- Where Stats spends its time.
- A real phone. Everything timed here ran on an emulator with full effects.
- Release 5 of the speed work, and anything after v2.23.2-ti.
- The start-up profile by screen, and the cost of covers.
- Sort keys, date formatting and the queue save, on Hermes.
