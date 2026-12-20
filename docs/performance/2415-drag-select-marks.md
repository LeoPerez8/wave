# Drag-select and Add to Playlist's marks against main (#2415)

Emulator results, `wave-marquee`, labelled with each run's profile. Field logs after the `ti`
release stay the final word; they come after the release and are not in this file.

Two runs. The second (19 December) is the current one: it tests the marks' cheaper reads
(`8a02ec14a`) and the UI-thread auto-scroll (`5fc8d972d`) on the integration after main 1.90.0-ti.
The first run's sections follow it unchanged, as the history the second is read against.

## Second run: tested SHA `e8447947d`

- A: `main` `be166c9ed` (1.90.0-ti). B: `feat/2415-measure-drag-select` `e8447947d`, the
  #2404 integration `4c904a135` with `8a02ec14a` (the marks' reads) and a canvas-only hook on
  Favorites. Perf builds (`perf-apk.sh`) on the kept x86_64 APK `3a09b6950` (its native code
  is a superset of main's), under `C:/w/apk-2415/` (`perf-main-be166c9ed.apk`,
  `perf-b4-e8447947d.apk`).
- Same seed as the first run (`seed.ts --songs 4000 --artists 2`, 60 playlists, 26,700
  entries). Normalize Volume off and, new, **Fix songs online off** on both arms. With it on,
  the harness's network cut makes genre classification retry its lookups on every launch,
  and Wave never went idle (about 240 ms of CPU a second at rest, on old and new main alike;
  70 ms online, 30-60 ms with the setting off). Every sample came before an idle Wave and was
  dropped (`C:/w/apk-2415/ab4-notidle.log`).
- Host: three other sessions' emulators ran throughout (about 3-5 cores of 16), so every arm is
  kept with `--keep-busy`. No other measurement shared the fast profile's CPUs while it ran
  (`perf.ts` queue).

### What changed in the marks

An album's, artist's or genre's card reads its songs' track ids (`selectArtistSongIds`,
`selectAlbumSongIds`, `selectGenreSongIds`) instead of full song rows, and
`selectPlaylistPresence` counts Library songs per playlist in SQL (`count(DISTINCT track_id)`,
one row a playlist) instead of returning every held entry's key. Core's `playlistPresence`
adds those counts to the keys it still reads back for YT Music songs. The marks mean the same:
same keys as adding, every member's entries in a collaborative playlist, a repeated key counted
once (Core and Client tests). On the device's own database, Client's check of all 4,000 songs
takes 39 ms on the desktop (60 playlists marked). No cap.

### A/B against main (fast profile)

`wave-marquee`, fast profile (4 cores on 4 host CPUs, GPU host, 6144 MB, `--no-audio`).
`perf.ts ab`, 2 rounds alternating A and B, 5 iterations each (10 samples an arm),
`--launch-settle 60000 --keep-busy --artist "Amber Ashby"`. Wave went idle before every touch.
Cells are the median (middle half, n); p is Mann-Whitney. Report: `C:/w/apk-2415/ab4/report.md`.

| Interaction                  | Metric               |                      A: main |                            B |        Change |      p | Call          |
| ---------------------------- | -------------------- | ---------------------------: | ---------------------------: | ------------: | -----: | ------------- |
| Card, one song               | JS thread CPU        |    580.5 (530.3–612.4), n 10 |    615.3 (527.8–686.8), n 10 |           +6% |  0.734 | no difference |
| Card, one song               | Process CPU          | 1833.8 (1504.8–2043.2), n 10 | 1768.5 (1433.7–2031.1), n 10 |         −3.6% |  0.734 | no difference |
| Card, one song               | Late frames          |           9 (8.3–10.8), n 10 |         8.5 (5.3–10.5), n 10 |         −5.6% |  0.701 | no difference |
| Card, 2,000-song artist      | Tap to first frame   |      357.3 (307–477.6), n 10 |     307.6 (59.1–405.9), n 10 |          −14% |   0.14 | no difference |
| Card, 2,000-song artist      | JS thread CPU        |    461.4 (433.6–511.1), n 10 |    553.9 (482.9–717.3), n 10 | +20% (+93 ms) |  0.089 | no difference |
| Card, 2,000-song artist      | Process CPU          | 1383.2 (1207.5–1544.6), n 10 | 1524.9 (1251.4–1915.7), n 10 |          +10% |  0.273 | no difference |
| Card, 2,000-song artist      | Late frames          |            6.5 (5–7.8), n 10 |             9 (7.3–10), n 10 |          +39% |  0.128 | no difference |
| Card, Select All (4,000)     | Tap to first content |       46.8 (31.1–88.8), n 10 |       38.8 (22.5–70.5), n 10 |          −17% |  0.521 | no difference |
| Card, Select All (4,000)     | Process CPU          |   939.2 (620.6–1685.2), n 10 |   796.1 (585.3–1109.7), n 10 |          −15% |  0.427 | no difference |
| Drag-select (B) / scroll (A) | UI thread frame work |     105.6 (87.3–122.1), n 10 |      292.6 (272–319.8), n 10 |         +177% | <0.001 | B slower      |
| Drag-select (B) / scroll (A) | JS thread CPU        |      90.6 (72.6–139.5), n 10 | 2340.3 (2215.8–2452.3), n 10 |        +2483% | <0.001 | B slower      |
| Drag-select (B) / scroll (A) | Process CPU          | 1528.9 (1388.1–1628.8), n 10 |   4382 (4189.4–4547.8), n 10 |         +187% | <0.001 | B slower      |
| Drag-select (B) / scroll (A) | Late frames          |         13 (10.5–15.5), n 10 |           53 (52–55.8), n 10 |         +308% | <0.001 | B slower      |
| Drag-select (B) / scroll (A) | Tap to first frame   | 1620.2 (1584.5–1700.7), n 10 |      824.9 (719–904.8), n 10 |          −49% | <0.001 | B faster      |

Every other card row (frame work, render, UI CPU, longest frame) is "no difference".

**Against the first run.** The artist card's JS went from +67% (+315 ms, p 0.001) to +20%
(+93 ms, p 0.089, not significant), and its process CPU from +33% (p 0.034) to +10% (p 0.27).
The marks' first frame (`addToPlaylist.marks`, B, ms from the tap; median of 10):

| Subject                  | First run | Second run (range)           |
| ------------------------ | --------: | ---------------------------- |
| One song                 |  ≈ 650 ms | 767 ms (521–901)             |
| 2,000-song artist        |  ≈ 1.25 s | 782 ms (621–1,180)           |
| Select All (4,000 songs) |   > 2.5 s | 0.9–1.5 s (by hand, 4 tries) |

Select All's marks still come after the harness's 2.5 s window cuts the phase off, so its
times are from hand runs on the same build (the perf mark against the tap's `touch` entry). The
one-song card is unchanged within its spread; it reads one song either way.

**50 ms (#1599).** Unchanged: Select All's card shows within 50 ms on both arms; the song and
artist cards don't on this emulator on either arm, and B is not slower to show any card.

**Drag-select still costs JS.** With the auto-scroll on the UI thread the drag's first frame
came 49% sooner, but a 3 s drag still runs 2.3 s of JS and 53 late frames against a plain
scroll's 13. The JS is the selection itself: every row that comes under the finger checks
it and re-renders the list's selection. That is for a follow-up ticket;
it isn't the marks' work.

### Weak profile: a long drag with edge auto-scroll

`wave-marquee` on the weak profile (2 cores on 2 host CPUs, GPU `swiftshader_indirect`,
4096 MB, `--no-audio`), B only (`e8447947d`), same seed and settings. `perf.ts run --scenario
drag-select --iterations 3` (`C:/w/apk-2415/weak-B4.log`):

- 14/14, 49/49 and 43/43 frames late. The first drag kept drawing for 12 s (render 7.8 s of
  CPU, swiftshader); the other two settled 1.9 and 2.1 s after the hold, against 6.3–10.4 s in
  the first run. JS 0.7, 7.1 and 1.6 s per drag: the weak runs spread widely.
- By hand (`w11-mid.png`, `w12-after.png` in
  `C:/Users/Administrator/wave-mocks/ideas-round-3/impl-shots/2404-main-merge/`): no blank
  rows mid-hold or after. A 3 s hold at the bottom edge took the selection from 1 to 26 songs.
  Without scrolling the finger reaches about row 10, so the list scrolled about 16 rows. The
  design gives about 42 in 3 s (16 rows a second fully deep, ramping from 35% over 1.2 s; the
  finger is over the selection bar, so fully deep). The first run's JS loop scrolled about 5
  rows in 4 s. So the UI-thread scroll moved about three times as far, still well short of the
  design's speed on this profile.
- The row the finger went down on stayed unchecked in the hand run: the scripted drag's first
  move jumps 137 px, into the next row, before the gesture starts. That's an artefact of the
  coarse `input motionevent` steps, not seen with a real finger or in the canvas.

### Left open (second run)

- Drag-select's JS per checked row (above): a follow-up ticket, not #2404's marks.
- Once, in an app session right after the A/B, Select All's card showed no marks after 60 s in
  three tries; Client's check answered in 39 ms on that database. Five fresh tries, on the same
  build and on a build logging the check, marked it in 0.35–1.5 s. Not reproduced.
- Weak-profile startup on a fresh seed showed "Wave isn't responding" until the app was closed
  and opened again.

## First run (18 December): `5ffe33d5e`

Fast profile: `emulator.ts --port 5562 --no-audio` (4 cores on 4 host CPUs, GPU host, 6144 MB).

### Builds and fixture

- A: `main` `e864e168e`. B: `feat/2415-measure-drag-select` `5ffe33d5e`, the #2404
  integration tip `9b7b520af` (#2409 marks, #2410/#2414 drag-select, #2411) plus one perf-only
  mark. Both are perf builds (`perf-apk.sh`) on the same kept x86_64 APK (`3a09b6950`'s native
  code, a superset of main's), kept under `C:/w/apk-2415/`.
- Seed: `seed.ts --songs 4000 --artists 2`, so each artist has 2,000 songs (`Amber Ashby` is
  the 2,000-song artist) and Select All is 4,000 songs. 60 playlists, 26,700 entries.
- Normalize Volume off; the first-launch dialogs (Open song links, Find release dates)
  answered.

### What the harness gained

- `add-to-playlist-song`, `add-to-playlist-artist` and `add-to-playlist-all`: the card opened
  from a song's menu, an artist's menu and the selection bar after Select All. Timed from the
  tap to the card's first frame, with `addToPlaylist.marks` (B only) as a phase: the first
  frame after the marks are set.
- `drag-select`: Library › Songs selecting, a finger put down on the first song, moved to 40 dp
  above the bottom edge and held there 3 s (`edgeDrag`, `input motionevent`). On B the list
  auto-scrolls and checks rows; on A the same finger scrolls the list.

Run them with `--artist "Amber Ashby"` on that seed.

### Presence check

The presence read is already batched (1,000 songs a statement, one bound JSON list) and
indexed. On the seed's database (desktop SQLite, `node:sqlite`, median of 7):

| Subject           | Songs | Entries held |  Read |
| ----------------- | ----: | -----------: | ----: |
| One song          |     1 |            3 |  0 ms |
| 2,000-song artist | 2,000 |        6,008 | 20 ms |
| Whole Library     | 4,000 |       12,016 | 33 ms |

`EXPLAIN QUERY PLAN`: `SEARCH playlist_items USING INDEX playlist_items_track_idx (track_id=?)`.
No cap or further index was added.

### A/B against main (fast profile)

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

### Weak profile: a long drag with edge auto-scroll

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

### Left open

- The UI-thread auto-scroll is unmeasured (above).
- After weak runs a song was sometimes playing ("Couldn't play this file"): the harness's
  `Select` tap can land on a row when the menu is slow to open. Not looked into further.
- Field logs after the `ti` release are not in this file.
