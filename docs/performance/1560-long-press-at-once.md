# #1560 A long-press menu shows at once after its delay

Ticket #1560, part of spec #1549. Branch `feat/1560-long-press-at-once`, based on
`feat/1549-weak-phone`. Its follow-up, `feat/1560-hold-no-list-render`, takes the list re-render
out of the long press ([below](#the-follow-up-a-long-press-re-renders-no-list)).

**No number in this doc measures the change.** The Xiaomi numbers below are "before" results on
Wave 0.98.1-ti, which doesn't hold this branch. The change reaches the phone with the next `ti`.
No local build could be made, and the S24+ isn't connected. What this ticket cuts was first chosen
from the code path, then checked against the Xiaomi trace (below). The desktop tests check it.

## The long press on the Xiaomi, before (0.98.1-ti)

Recorded on 28 November 2026, 21:32 to 21:40, on the Xiaomi 25118PC98G with Wave 0.98.1-ti
(`dumpsys package`). The owner's settings in that session were a hold delay of **110 ms**
(Settings › Appearance › Touch) and **Full glass on**. Appearance shows the `simplifiedFullOn`
notice: the weak verdict of 21 November stands and the owner turned the full effects back on.
That settles #1550's open question. The `drawLayer [WaveGlassBackdrop]` layers it saw come from
the owner's Full glass, not from a bug in simple effects.

Two traces:

- `hold-song`, 5 holds on the row "Adeus" of Library › Songs, from the runner:

  ```sh
  node scripts/perf/perf.ts run --read-only --locale pt-BR --serial 192.168.15.65:34345 --perfetto \
    --scenario hold-song --song "Adeus" --iterations 5 --label xiaomi-1560-before \
    --meta phone=xiaomi-25118PC98G --meta wave=0.98.1-ti
  ```

  Results: `results/1560-xiaomi-hold-song-before.jsonl`. The release isn't a perf build, so the
  runner gives frames and memory only (5 steps, 159 frames, 25 % late, frame p90 150 ms).

- By hand, since the runner has no tile or player hold: one trace of `adb shell input swipe x y x y
800` holds, 4 on a Home Magic Queue tile ("Beetlebum", `openTrackActions`) and 4 on the mini
  player (the playing song's menu, `openPlayingActions`), each closed with Back. Wave was then sent
  back to Library › Songs, still playing the same song.

Each time counts from the delay elapsing (`ACTION_DOWN` + 110 ms). The menu's first pixels are the
end of the RenderThread frame drawn from the main-thread frame that mounts the menu. Per hold:
`results/1560-xiaomi-holds.txt`, read with `results/1560-tools/`.

| Xiaomi 0.98.1-ti, before   | Holds | Delay to menu's first pixels, median (range) | JS CPU before the menu's commit | Mounting frame, main thread | Its RenderThread frame |
| -------------------------- | ----: | -------------------------------------------: | ------------------------------: | --------------------------: | ---------------------: |
| Library › Songs row        |     5 |                             764 (739–957) ms |                      509–638 ms |            163 (139–198) ms |          40 (25–46) ms |
| Home Magic Queue tile      |     4 |                          1054 (1043–1100) ms |                      390–460 ms |            388 (364–391) ms |        107 (96–118) ms |
| Mini player (playing song) |     4 |                           1001 (987–1057) ms |                      400–410 ms |            368 (359–406) ms |        102 (87–119) ms |

The budget is 100 ms (#1555). Every hold is 7 to 11 times over it.

### What holds the menu's first frame, per thread

**The JS thread (`mqt_v_js`) holds most of it.** It's idle before the touch (2 ms in each 50 ms).
From the delay to the menu's commit it runs flat out: about 520 of the 585 ms on a song row, and
about 400 of the 470 ms before the menu's views mount on Home. A release trace can't see inside
Hermes, so the split below comes from what the UI thread receives.

- On a song row, a first commit lands 360 to 550 ms after the delay, before the row read
  (`songsWithIds`) has opened anything. It holds no menu view. It removes 64 views and inserts 48
  in the songs list, and redraws 80 texts, in a 157 ms main-thread frame. About 330 ms of JS comes
  before it. The row read is short (`mqt_v_native` 11–16 ms). From that commit to the menu's views,
  JS runs about 155 ms more: the menu's own render (the card, its 11 entries and their icons, and
  its placement re-renders).
- On a tile and the mini player, whose menus open without a read, there's one commit. It mounts
  the menu, and also removes 80 views, inserts 165 to 189 and updates 835 to 845 layouts. The menu
  has about 120 nodes, so most of that is Home's lists behind it.

The long press itself re-renders the lists. `Press` calls `holdTouch` as the press fires, and every
list on screen reads `useListScrollable()` so it stops scrolling while the finger is held
(`PagedSongList` and its `LegendList`, Home's `CoverRow`s, `MagicQueueCarousel`,
`LargeTitleScreen`). Each re-renders whole, and a recycled `LegendList` re-lays its cells. I
inferred this from the commits' shape and timing, because JS work has no slices in a release
trace. A perf build's JS profile would confirm it.

**Main thread, in the mounting frame.** On a song row: the premount (the menu's 35 views, 34 SVG
paths, 11 texts and 11 `SvgView`s) takes about 40 ms when it falls in this frame, the mount 21–34
ms, and `Record View#draw` 91–97 ms of self time with no child slice but texts (6–8 ms). On Home
the mount takes 69–92 ms and `Record View#draw` 149–184 ms of self time. The entrance frames after
it mount nothing new and still spend about 57 ms of self time in `Record View#draw`: Full glass
recording its backdrop every frame. So the mounting frame's extra 35–40 ms (song row) to about
100 ms (Home) is first-draw work: the veil's `SvgView` rasterising a 1080×2392 bitmap, the icons'
`SvgView`s, and on Home the lists' re-laid cells.

**RenderThread.** 25–46 ms on a song row, 87–119 ms on Home. The card's glass layer
(`drawLayer [WaveGlassBackdrop] 945 × …`) takes 4–5 ms of it on a song row and 20–24 ms on Home. In
the frames after, Vulkan image allocations (`allocateImageMemory`, 12–19 ms) add to it on Home.

### Whether this ticket's cuts address it

- **The veil as views: yes, in the mounting frame's draw.** The window-sized `SvgView` bitmap is
  part of the 35–100 ms of first-draw self time on the main thread, and its texture upload is on
  the RenderThread. The trace can't split it from the icons' `SvgView`s, so the saving stays
  unmeasured until the next `ti`. It's tens of milliseconds out of 750 to 1050.
- **One placement render: partly.** It takes one re-render of the card out of the roughly 155 ms
  of JS that is the menu's own render on a song row.
- **Not addressed by the first cuts.** The JS before the menu's commit (about 330 ms on a song
  row, most of the 400 ms on Home), which the list scroll lock appears to cause. The follow-up
  below cuts it. Also Full glass's per-frame backdrop recording, which is the owner's choice.

### The follow-up: a long press re-renders no list

Branch `feat/1560-hold-no-list-render`.

**The cause, in the code.** `Press` calls `holdTouch` as the long press fires, which sets the
held-touch store. `useListScrollable()` read that store with `useSyncExternalStore`, and 24 files
called it: every screen's list or scroll view (Library › Songs and every other `SongList` page,
`BrowseLists`, `LargeTitleScreen`, Home's `CoverRow`s and `MagicQueueCarousel`, Settings, Stats,
Search, the artist and album pages), the Now Playing pans (`DismissArea`, `RelatedPanel`,
`ScreenPages`), and **every `SwipeableRow`**, for its swipe's `enabled`. So one press re-rendered
each list and page on screen whole, a recycled `LegendList` re-laid its cells, and each visible
song row re-rendered on top. That fits the trace's list-only commit (64 views removed, 48
inserted, 80 texts redrawn) and Home's 835–845 re-laid nodes. The overlay context and slide to
choose don't add to it: `useIsOverlayOrigin` re-renders only the pressed `Press`, and slide to
choose reads the held touch in an effect, not in a render.

**What changed.**

- Scrolling: the lock is in the scroll view (`motion/HeldScrollLock.tsx`). `HeldScrollView` and
  `HeldAnimatedScrollView` are React Native's and Reanimated's scroll views that read the held
  touch themselves and turn their own `scrollEnabled` off. A `LegendList` gets one through
  `renderScrollComponent` (`heldListScroll`, `heldAnimatedListScroll`), and `SongList` sets it for
  every song list. When the press fires only those views re-render. Their children are the
  elements their parent drew last, so React skips them, and no list, row or page re-renders. A
  list's own `scrollEnabled={false}` (a playlist row being dragged, a one-page Related carousel)
  still wins.
- Pans: `heldTouchFree` (`motion/heldTouchFree.ts`) is one shared value, set as the press fires
  (as the mini player's own already was). A swipeable row, the sheet's drag, the page turn and
  Related's rise take it as their pan's `enabled`, so the UI thread stops them with no re-render.
- `useListScrollable` is gone. A test keeps it from coming back (below).

What stays: the menu's entries, its highlight, slide to choose, the scroll lock while the finger
is held (now set by the scroll view itself, in the same commit as before, and before the finger
can move onto the menu), and TalkBack (no view, label or focus changed).

**The menu's own render (about 155 ms on a song row).** Looked at, not cut here. After the first
run's single placement render, what's left is the card, its 11 entries and their icons, which is
what the menu draws. Cutting it needs a perf build's JS profile to say which part costs the most.

**Tests.** `apps/mobile/src/perf/holdTouchRenders.test.ts` (render counting, as the other perf
tests). Before the change: holding a finger re-rendered `LargeTitleScreen` (1 render became 2) and
all of 40 swipeable rows (40 pan hooks became 80), and the guard listed the 24 files above. After:
no re-render, the scroll view's `scrollEnabled` turns false while held and back on lift, and each
row's pan is off while held. The guard fails if any file but the lock reads the held touch as React
state, or if `SongList` stops passing the locked scroll view.

**Numbers.** None measured. On the Xiaomi: pending the next `ti`. Its installed release can't take
a local build, so nothing was installed on it. What to compare: the song row's list-only commit
should be gone, and so should most of the 330–400 ms of JS before the menu's commit.

The first attempt at this trace (18:10 the same day) stopped at its first touch with
`INJECT_EVENTS`. The owner then turned on USB debugging (Security settings), and taps went through.

## What holds the menu's first frame, from the code

From the delay elapsing to the menu's first frame (#1555's `longPressMenu` step), a long press on
a song row runs:

1. Pressability's long-press timer, on the JS thread. It is late by however long JS is busy.
2. `measurePressed` (`measureInWindow`), answered synchronously by Fabric.
3. The row's handler. On Library › Songs and a genre's songs, `openTrackActionsById` first reads
   the song's row (`songsWithIds`), one async SQLite read, because the paged list holds only what
   its rows show. Other lists open the menu at once.
4. `openOverlay`, then the host's `OverlayCard`: a hidden, unbounded layout of the card, then a
   re-render that places it where it settles. Then the frame is drawn, and the entrance (140 ms of
   fade and scale) starts in it.
5. That first frame draws the veil, the highlight's tint, the card's glass (an opaque `View` under
   simple effects, #1491) and the menu's entries.

What this ticket cuts:

- **The veil no longer rasterises a bitmap on the UI thread.** The veil was a `react-native-svg`
  `Svg` the size of the window, holding one even-odd path. On Android, `SvgView.onDraw` draws its
  content into a new `ARGB_8888` bitmap of the view's size (`drawOutput`,
  `Bitmap.createBitmap(width, height)`) the first time it's drawn, in software on the UI thread.
  The RenderThread then uploads it as a texture. A window-sized bitmap is about 10 MB on a
  1080×2400 screen, and a new one is made in every menu's first frame, because every menu
  mounts a new veil. The veil is now one plain `View`. With a highlighted row, the row's hole is
  the inside of that view's border: Core's `veilRing` gives the frame and a border wide enough to
  reach every corner of the window (`ceil(hypot(width, height))`). A border's inner corners round
  by its radius less its width, so the hole keeps the row's corner radius. With nothing
  highlighted, it's a plain view filling the window. Both are drawn by the RenderThread as one
  rounded-rect stroke or one rect. The veil's colour (the scrim at 25 %), its hole and the accent
  tint in it are as before.
- **One render places the card, not two.** The host read the veil's size and settled the heading
  in one layout effect, which re-rendered the card. A second layout effect then read the card's
  height, which re-rendered it again. Both happened before the first frame, and each re-render
  ran the card's whole subtree as written. The compiled build skips the menu's content, but the
  context consumers (`MenuChoices`, `CardHeading`) still re-render. Now the first effect also
  reads the card's height when the heading it settles is the one the hidden layout drew, which is
  the usual case. One render then places the card. Only when the measured veil changes the
  heading (edge-to-edge drawing that shows a row the window says is hidden) does the height wait
  for the heading's re-render, as before.

What it doesn't change: the hold delay, the entrance (its 140 ms fade and scale), the glass, the
menu's entries and highlight, slide to choose, and TalkBack. The veil's `Pressable`, which closes
the card, and the focus sent into the card are untouched. The Library › Songs row read (step 3)
stays: a menu needs the full song row. On the Xiaomi it took 11 to 16 ms of `mqt_v_native` (above),
so it isn't what holds the menu.

**The glass under simple effects.** #1550 saw three `drawLayer [WaveGlassBackdrop]` layers on
every frame on the Xiaomi under 0.98.1-ti. Under simple effects, `glassLayers` returns `opaque` and
`GlassSurface` draws a plain `View`, mounting no `NativeGlassView`. The owner has Full glass on
(above), so the layers are the full effects the owner chose. The menu's own glass draws the same way.

## Numbers

| Where             | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests (Node) | Core `overlayOrigin.test.ts`: `veilRing` for a row, a tile cut by the screen edge, a small hole's clamped corners, and no hole. App `overlay/overlayHost.test.ts`: the host draws no `Svg`; its ring view has the expected frame; a card with no origin dims the whole window; opening a menu takes 2 commits (was 3); a heading changed by the veil still places the card, in 3. App `perf/holdTouchRenders.test.ts` (follow-up): a held finger re-renders no screen list and no swipeable row, still turns their scrolling and swipes off, and only the lock reads the held touch as React state. |
| Emulator          | Unverified: not built. No local Android build has worked on this PC during spec #1549 (#1555, #1556, #1558: Windows path limits under the worktree path).                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Xiaomi 25118PC98G | Before (0.98.1-ti, delay 110 ms, Full glass on): from the delay to the menu's first pixels, 764 ms median on a Library › Songs row (5 holds), 1054 ms on a Home tile (4), 1001 ms on the mini player (4). After: pending the next `ti` release, which also brings #1555's first `Long-press menu` WaveTiming lines.                                                                                                                                                                                                                                                                                 |
| Galaxy S24+       | Unverified: not connected. The change removes work on every phone, so it shouldn't make the S24+ slower, but that isn't measured.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Criteria

- [ ] On the Xiaomi, the time from the delay to the menu's first frame meets the budget (100 ms,
      #1555). Not met before: medians of 764 to 1054 ms on 0.98.1-ti. This ticket's cuts take off
      tens of milliseconds. The follow-up takes the list re-render out of the long press, which
      the trace puts at most of the 330–400 ms of JS before the menu's commit. After: pending the
      next `ti`.
- [ ] The menu's entries, its highlight, slide to choose and TalkBack work as before. Checked in
      code and tests: only the veil's drawing and the number of placing renders changed. The
      highlight's tint, the veil's close button and the card's focus are untouched. Not checked on
      a device.
- [ ] The S24+ gets no slower. Unverified: not connected.
