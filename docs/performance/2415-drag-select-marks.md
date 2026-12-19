# Drag-select and Add to Playlist's marks against main (#2415)

Emulator results, `wave-marquee` on the fast profile (`emulator.ts --port 5562 --no-audio`: 4
cores on 4 host CPUs, GPU host, 6144 MB). Field logs after the `ti` release stay the final
word; they come after the release and are not in this file.

## Builds and fixture

- A: `main` `e864e168e`. B: `feat/2415-measure-drag-select` `5ffe33d5e`, the #2404
  integration tip `9b7b520af` (#2409 marks, #2410/#2414 drag-select, #2411) plus one perf-only
  mark. Both are perf builds (`perf-apk.sh`) on the same kept x86_64 APK (`3a09b6950`'s native
  code, a superset of main's), kept under `C:/w/apk-2415/`.
- Seed: `seed.ts --songs 4000 --artists 2`, so each artist has 2,000 songs (`Amber Ashby` is
  the 2,000-song artist) and Select All is 4,000 songs. 60 playlists, 26,700 entries.
- Normalize Volume off; the first-launch dialogs (Open song links, Find release dates)
  answered.

## What the harness gained

- `add-to-playlist-song`, `add-to-playlist-artist` and `add-to-playlist-all`: the card opened
  from a song's menu, an artist's menu and the selection bar after Select All. Timed from the
  tap to the card's first frame, with `addToPlaylist.marks` (B only) as a phase: the first
  frame after the marks are set.
- `drag-select`: Library › Songs selecting, a finger put down on the first song, moved to 40 dp
  above the bottom edge and held there 3 s (`edgeDrag`, `input motionevent`). On B the list
  auto-scrolls and checks rows; on A the same finger scrolls the list.

Run them with `--artist "Amber Ashby"` on that seed.

## Presence check

The presence read is already batched (1,000 songs a statement, one bound JSON list) and
indexed. On the seed's database (desktop SQLite, `node:sqlite`, median of 7):

| Subject           | Songs | Entries held |  Read |
| ----------------- | ----: | -----------: | ----: |
| One song          |     1 |            3 |  0 ms |
| 2,000-song artist | 2,000 |        6,008 | 20 ms |
| Whole Library     | 4,000 |       12,016 | 33 ms |

`EXPLAIN QUERY PLAN`: `SEARCH playlist_items USING INDEX playlist_items_track_idx (track_id=?)`.
No cap or further index was added.

## A/B against main (fast profile)

`perf.ts ab`, 2 rounds alternating A and B, 5 iterations each (10 samples an arm),
`--launch-settle 15000 --keep-busy`. The host ran other sessions' emulators the whole time, so
every arm ran beside other work; a sample where Wave never went idle before the touch is left out
(2 of A's 40, 1 of B's 40). Cells are the median (middle half, n); p is Mann-Whitney. Report:
`C:/w/apk-2415/ab3/report.md`.

| Interaction                  | Metric               |                     A: main |                            B |         Change |      p | Call          |
| ---------------------------- | -------------------- | --------------------------: | ---------------------------: | -------------: | -----: | ------------- |
| Card, one song               | Tap to first frame   |     413.9 (149.6–638), n 10 |     222.6 (85.9–444.9), n 10 |           −46% |  0.186 | no difference |
| Card, one song               | UI thread frame work |   310.6 (277.8–472.3), n 10 |    401.2 (299.6–480.4), n 10 |           +29% |  0.734 | no difference |
| Card, one song               | JS thread CPU        |  547.3 (412.1–1084.9), n 10 |    480.6 (462.7–506.3), n 10 |           −12% |  0.385 | no difference |
| Card, one song               | Late frames          |             6 (5–8.8), n 10 |           9 (7.3–10.5), n 10 |           +50% |  0.119 | no difference |
| Card, 2,000-song artist      | Tap to first frame   |    445.2 (345.5–485.5), n 9 |       309.8 (274.9–375), n 9 |           −30% |  0.112 | no difference |
| Card, 2,000-song artist      | JS thread CPU        |    473.8 (391.5–497.8), n 9 |     788.8 (741.2–881.1), n 9 | +67% (+315 ms) |  0.001 | B slower      |
| Card, 2,000-song artist      | Process CPU          | 1281.6 (1072.3–1415.7), n 9 |  1703.8 (1592.4–1858.1), n 9 |           +33% |  0.034 | B slower      |
| Card, 2,000-song artist      | Late frames          |                6 (6–7), n 9 |                9 (7–12), n 9 |           +50% |  0.109 | no difference |
| Card, Select All (4,000)     | Tap to first content |      51.4 (32.2–81.7), n 10 |       27.5 (22.8–38.5), n 10 |           −46% |  0.064 | no difference |
| Card, Select All (4,000)     | Longest frame's work |       80.7 (66.5–114), n 10 |       65.2 (57.7–76.8), n 10 |           −19% |  0.186 | no difference |
| Drag-select (B) / scroll (A) | UI thread frame work |    145.2 (139.2–201.3), n 9 |      331.3 (279.9–445), n 10 |          +128% |  0.003 | B slower      |
| Drag-select (B) / scroll (A) | Longest frame's work |       80.1 (65.3–97.4), n 9 |     104.4 (92.5–133.6), n 10 |           +30% |  0.045 | B slower      |
| Drag-select (B) / scroll (A) | JS thread CPU        |        90.8 (90–115.9), n 9 |   2555.5 (2523.9–2689), n 10 |         +2714% | <0.001 | B slower      |
| Drag-select (B) / scroll (A) | Process CPU          | 1682.1 (1485.5–1761.7), n 9 | 5158.8 (4905.9–5323.8), n 10 |          +207% | <0.001 | B slower      |
| Drag-select (B) / scroll (A) | Late frames          |             16 (14–27), n 9 |             54 (50–57), n 10 |          +238% |  0.001 | B slower      |

Every other card row (frame work, render, UI and process CPU) is "no difference". Main has no
drag-select, so its drag row is the same finger scrolling the list: the comparison prices what
drag-select costs over a plain scroll, not a regression of an existing feature.

**50 ms (#1599).** Neither arm shows the card within 50 ms of the tap on this loaded emulator
for one song or an artist (≈220–450 ms medians); Select All's card does (27.5 ms on B, 51.4 ms
on A). B is not slower to show any card.

**The marks' first frame** (`addToPlaylist.marks`, B, ms from the tap): one song 534–1156
(median ≈650); 2,000-song artist 1016–1715 (≈1.25 s); Select All: none inside the 2.5 s window.
Late frames rose from 6 to 9 for the song and artist cards (p 0.12 and 0.11, not
significant), so "no dropped frame when the marks arrive" is not shown either way; the artist
case costs +315 ms of JS (the songs read and its decoding).

Where the time goes (a manual run on a settled app, temporary marks, not committed):

| Subject           | Songs read | Presence read | Marks' frame after |
| ----------------- | ---------: | ------------: | -----------------: |
| 2,000-song artist |   1,357 ms |        434 ms |             107 ms |
| Whole Library     |   4,617 ms |      1,590 ms |              75 ms |

The SQL itself takes 20–33 ms on the desktop (above); on the emulator the reads wait off the JS
thread behind the app's background reads (6 JS long tasks in the Library's 6.2 s, 792 ms in all,
the longest 402 ms). The presence read is not the slow part, so no cap was added and nothing is
owed on #2404.

## Weak profile: a long drag with edge auto-scroll

`wave-marquee` on the weak profile (2 cores on 2 host CPUs, GPU `swiftshader_indirect`, 4096 MB,
`--no-audio`), B only, same seed, network off. `perf.ts run --scenario drag-select
--iterations 3` (`C:/w/apk-2415/weak-B.log`):

- 21/21, 30/30 and 29/29 frames late; the list kept drawing for 6.3, 10.4 and 9.1 s after a
  3 s hold; JS CPU 3.1–3.7 s per drag.
- By hand (`w7-selecting.png` … `w10-after.png`): no blank rows, but a 4 s hold at the edge
  scrolled about 5 rows (7 → 13 checked) where the design gives ≈40. The JS loop got 3–6 frames
  a second and each frame's step is capped at 0.05 s of scroll, so the list crawled.

That is a stutter, so the auto-scroll moved to the UI thread (`5fc8d972d`): `useFrameCallback`
scrolls with Reanimated's `scrollTo` on the list's animated ref, each frame's step capped at
0.1 s, and JS hears only when another row comes under the finger (`scheduleOnRN`). Core's
`edgeScrollSpeed` became a worklet (`worklets.test.ts` checks it). Every drag-select list passes
its scroll view (Songs, Favorites, an artist's tabs, an album, a playlist); a list without one
keeps the JS loop.

**Measuring it again did not give a usable number.** The weak A/B (JS loop against UI loop,
`C:/w/apk-2415/abw.log`) and a fast A/B (`C:/w/apk-2415/abf/`) both ran with 3–4.7 host cores
taken by other sessions' emulators: the weak arms never let Wave go idle (0.75–0.86 cores of JS
while idle) and one install broke; the fast emulator's system server stopped answering after a
re-seed. A single weak run of the UI build (`weak-C.log`) stayed 99% late with render work
(swiftshader) dominating. Re-run `perf.ts ab --a perf-b-5ffe33d5e.apk --b perf-c-5fc8d972d.apk
--scenario drag-select` on a quiet host before calling the change a win.

## Left open

- The UI-thread auto-scroll is unmeasured (above).
- After weak runs a song was sometimes playing ("Couldn't play this file"): the harness's
  `Select` tap can land on a row when the menu is slow to open. Not looked into further.
- Field logs after the `ti` release are not in this file.
