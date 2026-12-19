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

PENDING
