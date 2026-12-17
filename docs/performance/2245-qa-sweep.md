# #2245 QA sweep: feat/2245-native-perf at 582459902

Emulator results from wave-marquee on the fast profile (4 cores on 4 host CPUs, GPU host, 6144 MB,
Android 15 x86_64). Build: release x86_64 APK of `5824599022f4d45fb072d918c38380d3b0a4d5a4`
(PR #2346) with the default env, so no `EXPO_PUBLIC_WAVE_TABS` and no `NATIVE_*` switches. Library
from `scripts/perf/seed.ts` (3,000 songs, 60 playlists, Archive with 3,858 entries). The emulator was
offline for streaming, so YT Music playback, related songs and suggestions fail by design.

The app was driven with adb (`input`, `motionevent`, uiautomator dumps). Screenshots are on the
QA machine under `C:/w/apk-2245-qa/shots/` and are not in the repo. Timings come from WaveTiming
lines in the app log.

## Results

| #   | Check                                                                   | Result                                                                   |
| --- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| 1   | Cold launch, warm relaunch                                              | PASS                                                                     |
| 2   | Tabs, 20 rapid switches, scroll restoration                             | PASS (1 dropped tap in 46 verified switches, not reproduced)             |
| 2   | TalkBack on tabs                                                        | PARTIAL (tree and states right; explore-by-touch can't be driven by adb) |
| 3   | Home: scroll, DJ, Magic Queue, card press and long-press                | PASS                                                                     |
| 3   | Upcoming Shows                                                          | N/A (the seed has no shows, so the section is hidden by design)          |
| 4   | Playlists list, grid, detail, Find, drag reorder                        | PASS                                                                     |
| 4   | Archive open time                                                       | PASS (no 1.5 s block: longest 319 ms cold, about 120 ms warm)            |
| 4   | Swipe actions on song rows                                              | **FAIL, regression** (a right swipe plays the song)                      |
| 4   | Selection mode, download progress                                       | NOT RUN (out of time; downloads need the network)                        |
| 5   | Long-press menus: song, album, artist, playlist, Home card              | PASS                                                                     |
| 6   | Local Search accuracy                                                   | PASS                                                                     |
| 6   | Playlist sorted by release date                                         | PASS (applies; order not checked against tag years)                      |
| 7   | Now Playing: cold, warm, after song change, Related, Back, pass-through | PASS                                                                     |
| 7   | Queue inside Now Playing                                                | PARTIAL (Add to Queue confirmed by toast; queue list not opened)         |
| 8   | Crashes and ANRs                                                        | PASS (none from the app during the sweep)                                |

## Details

### 1. Launch

`am start -W` TotalTime, cold: 1059, 984, 871 ms. Hot relaunch: 134, 138, 170 ms. Home showed
each time (`01-cold.png`, `01-warm.png`).

### 2. Tabs

- I tapped and verified 46 switches one by one, checking the selected tab and its content after
  each. One failed. At step 15 of the first run, Library had been re-tapped and then Home was
  tapped. Library stayed selected and on screen, and it still did 2 s later (`02-fail-15.png`). The
  selection never moved, so the tap was dropped rather than the tab getting stuck. Six targeted
  repeats (Library, Library, Home) and a 26-step rerun had no failures.
- Bursts: 5 bursts of 20 random taps at adb pace, and 3 bursts of 20 taps 80 ms apart from one
  shell. Each ended on the right tab, with its own content and nothing from another tab
  (`02-burst-*.png`).
- Scroll restoration: Home, Library and Playlists each kept their position after switching away and
  back (`02-scroll-*.png`).
- TalkBack: tabs show as views with content-desc Home, Library, Playlists and Search, and the right
  selected state. Content of hidden tabs is not in the accessibility tree. Tabs switch with
  TalkBack on. Injected taps skip explore-by-touch, so the double-tap gesture itself was not tested
  (`02-tb-*.png`).

### 3. Home

- Section order while scrolling: New from Artists You Follow, Wave card, DJ, Magic Queue, In your
  orbit, Artist mixes (offline error), Recently played, Recently added, Most played albums, Most
  played, Favorites, Most played artists, Stats.
- DJ opens the DJ picker, and Back returns to Home. Magic Queue press starts the queue, and its pager
  swipes to page 2 of 3.
- Card press ("Lights Silver (Single)") opens the album. Card long-press opens the native menu (Go
  to Artist, Hide; `03-card-hold.png`). Back closes only the menu, and Go to Artist opens the
  artist.

### 4. Library and Playlists

- Archive open, three rounds:
  - Cold: response 65 ms, first frame 124 ms, content 1.1 s. JS blocks were 71 ms (rendering
    PlaylistItems), 65 ms and 118 ms (Playlist in Library). The read "open the playlist" held JS
    for 319 ms.
  - Warm: first frame 107 and 142 ms, content 178 and 176 ms, longest JS block 105 to 122 ms.
- Find in Playlist "Running" filters correctly (`04-find-playlist.png`). Minor: in the filtered
  list only the first row ("Running Home") kept its drag grip.
- Drag by grip moved "Rivers Silver Session" down 3 places, and the move survived reopening.
- Grid: Choose how playlists show › Large Cards switches to cards, and List switches back
  (`04-grid.png`).
- Playlist actions menu: Back closes only the menu and leaves Archive open
  (`05-playlist-menu.png`).

#### FAIL: a right swipe on a song row plays the song instead of adding it to the queue

Settings › Swipe actions is on, with Left = Remove and Right = Add to Queue (the defaults).

Repro on 582459902:

1. Open Playlists › Archive.
2. Swipe a song row from left to right. I used `input swipe 300 y 850 y 150`, and also a 500 ms
   swipe and raw motionevents from x=150 to 780.
3. The song starts playing with the toast "New queue playing / Undo" (`04-swipe-fast.png`). Nothing
   is added to the queue.

It does the same on Library › Songs rows. A left swipe (900 to 300) on Archive's "Running Home"
does not remove the row.

On main (`kept-main-c53cf0140.apk`, same emulator and data, same swipe on Archive rows), the swipe
does not play the song and no "New queue playing" toast shows (`04-swipe-main2.png`). I did not
open main's queue to confirm the add. **Regression** from the native playlist viewport: the row
handles the gesture as a tap.

### 5. Long-press menus

| Target                     | Open                       | Action                               | Cancel                                      | Back closes only the menu   |
| -------------------------- | -------------------------- | ------------------------------------ | ------------------------------------------- | --------------------------- |
| Song (Search result)       | yes (`05-song-menu.png`)   | Queue: "Added to Queue", menu closes | n/a                                         | yes, Search stays           |
| Album (Library shelf)      | yes (`05-album-menu.png`)  | n/a                                  | n/a                                         | yes, Library stays          |
| Artist (Library › Artists) | yes (`05-artist-menu.png`) | Shuffle plays the artist             | n/a                                         | yes, the list stays         |
| Playlist (Playlists list)  | yes                        | n/a                                  | a tap outside closes it, and the list stays | yes, from Archive's actions |
| Home card                  | yes                        | Go to Artist                         | n/a                                         | yes                         |

### 6. Search and sorting

- "Amber Ainsley": the Library's songs by Amber Ainsley come first under Songs ("Dancing Home 8",
  "Dancing Together 3"), then online results (`06-search-amber.png`).
- "Rivers Silver": the Library album "Silver Rivers" by Amber Ashby shows under Albums, and Songs
  lists its songs first. "Rivers Silver Session" is not a Library song (it is a streamed playlist
  entry with no download marker), so its absence is right.
- Archive › Sort › Release date · Newest first reorders the list, and the sort button reads "Sort,
  Release date · Newest first" (`06-release-newest.png`). Release-date lookups block JS 53 to 66 ms
  each.

### 7. Now Playing

- Cold: after force-stop and launch, a mini player tap opens it (`07-np-cold.png`). Missed 6 frames
  on that open, longest gap 148 ms (JS).
- Warm: missed 1 to 2 frames, longest gap 25 to 41 ms.
- After a song change, Next track updates the mini player, and Now Playing shows the new song
  (`07-np-after-change.png`).
- Related: a drag up shows Related ("Couldn't load the related songs" offline;
  `07-np-related.png`). The first Back returns to Now Playing, and the second closes it
  (`07-np-after-back1.png`).
- Pass-through: after closing with the chevron, a tap on the Archive row "Leaving Alone 3" plays it.

### 8. Crashes and ANRs

- `adb logcat -b crash`: the only entry is a toybox `grep` segfault from my own log command. Nothing
  from `dev.leoperez.wave`.
- `/data/anr`: 7 traces, all from 09:30 local time during emulator boot, before the branch APK was
  installed. One belongs to the previous Wave install on the image ("failed to complete startup");
  the others are system apps. The logcat has no `am_anr` or `ANR in` lines from the sweep.

## Not covered

Selection mode, download progress, swipe-left on main, and TalkBack double-tap on a real device.
