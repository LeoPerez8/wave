# #1547: a song change doesn't render the closed Now Playing

#1533 made the mini player time only its own render, and the blocks it used to carry on a song
change turned out to be the closed Now Playing following the new song in the same commit:
`rendering PlayerView`, 81 blocks around song changes in the Xiaomi's 26–28 November log
(`1533-mini-player-song-change.md` › Left for later).

## Cause, on main at 6eb17f109

The closed sheet keeps its player shown out of sight, so an open's first frame is right
(`NowPlayingSheet`'s `PlayerPane`, an `Activity` that stays visible while closed). It rendered in
a song change's own commit for two reasons, both synchronous `useSyncExternalStore` updates:

- The sheet handed it the live `item` and `playing`.
- `PlayerView` read the song itself: the whole playback state (for its notice), the queue's
  current track (`useCurrentTrackId`, also inside the star's `useNowPlayingStar`, twice) and the
  streamed track keyed by it. So it rendered on a song change even with its props unchanged.

`closedPlayerRenders.test.ts` showed it: with the stores reporting a song change and the props
as they were, `PlayerView` rendered once.

## First attempt: the player a render behind (bac2c05e8, a1fd6002f)

- The player read the song only from its props: the sheet handed it `trackId` with the item, and
  the star, the streamed artist and the artist link used it. The playback state was read for the
  notice's text alone.
- Closed, the sheet handed the player the song a render behind (`useClosedFollow`, on
  `useDeferredValue`), so a song change committed without it and React rendered it next, at a
  lower priority.

### Measured: not enough (weak emulator)

**Weak-emulator results**, not a phone: the open-tickets measurement of 5 December 2026
(`wave-marquee` weak profile, 2 cores, swiftshader, one full perf build of the integration branch
at 0840f07ab with main and the branch repacked onto it). Library › Songs › Play, then the mini
player's Next three times with Now Playing closed; the seed's songs fail to play there, but Next
still changes the song. The mini player's Previous swipe changed no song, so Previous wasn't
measured. Blocks over 50 ms within 7 s of each press:

| build     | presses with a `PlayerView` block | `PlayerView` blocks (ms)             | also                                 |
| --------- | --------------------------------: | ------------------------------------ | ------------------------------------ |
| main r1   |                            3 of 3 | 87, 69, 80, 109, 81, 246, 178        | –                                    |
| main r2   |                            3 of 3 | 198, 73, 60, 172, 120, 145           | –                                    |
| branch r2 |                            2 of 3 | 101, 70, 187, 505, 528, 339, 305, 87 | `rendering NowPlayingSheet` 559, 276 |

Where the branch run's 3,911 ms of `rendering PlayerView` (15 blocks) came from, by the journey's
step marks:

| when                                                                                 | `PlayerView`                                | `NowPlayingSheet`  |
| ------------------------------------------------------------------------------------ | ------------------------------------------- | ------------------ |
| Library › Songs › Play (the first song, the player mounting behind the closed sheet) | 117, 412, 482, 83, 313, 200 = 1,607 ms      | 314, 141           |
| Next 1, closed                                                                       | 101, 70, 187, 505, 528, 339, 305 = 2,035 ms | 559                |
| Next 2, closed                                                                       | 87                                          | 276                |
| Next 3, closed                                                                       | –                                           | –                  |
| Previous ×3 (no song change)                                                         | –                                           | –                  |
| the first of three opens and closes, later                                           | 182 (the close)                             | 126, 97 (the open) |

So the opens explain only 182 ms of it; most came from song changes with the sheet closed. Two
things kept rendering it there:

- The sheet itself still followed the playing item, play state and track (`useSyncExternalStore`),
  so it rendered on every change of the playback state, not only at the song change: on the
  emulator each song fails to play, and the status, the error and the play state each changed it.
- A deferred render is still one block: React renders `PlayerView` at a lower priority, but in one
  piece, and each of those changes (and the notice the failure set, which `PlayerView` followed
  itself) started another one, seconds after the press.

## Second change: closed, the sheet follows nothing

- **`useFollowWhileShown`** (`closedFollow.ts`) replaces the deferred follow. Shown, it is a plain
  store subscription. Closed, it subscribes to nothing and keeps the value the sheet last showed,
  so a song change, a play, a pause or a failure renders neither `NowPlayingSheet` nor
  `PlayerView`. The sheet reads the item, the play state and the queue's current track through it,
  and `PlayerView` reads its notice through it.
- **Opening catches up in the open's first commit:** `shown` turns true, the gate reads the stores,
  and the sheet and the player render the playing song there.
- **Playback starting or ending still renders the closed sheet.** The gate is keyed on whether
  anything plays (one boolean the sheet follows), so the first song mounts the player behind the
  closed sheet as before, and an open only updates it rather than mounting it; a song change in
  between leaves the boolean as it was.
- **The race with #1604.** The sheet's first frames are drawn on the UI thread before JS hears of
  the open, and until the open's commit the player holds the song it last showed. So the frames
  don't show the previous song, a song change while closed marks the player stale on the UI thread
  (`playerStale`, a shared value set from the stores without a render), and the player's page is
  drawn transparent while it is. The open's first frames show the sheet's ground and controls
  without the cover and title, and the open's first JS commit shows the new song's cover, title
  and progress. The ground's colours are the previous song's until that commit too.

What a song change still renders elsewhere (the mini player, the Transport or Scrubber if they
follow stores of their own) logs under its own name or as untimed components, not as either of
these two.

## Tests

- `nowPlaying/closedFollow.test.ts`: closed, song changes render neither a sheet nor its player
  and leave the store with no listener; opening after a song change, or in the same batch, commits
  the playing song first; shown, the sheet follows in the change's own commit; after a close, later
  changes wait for the next open; closed, the first song after none and the end of playback still
  render it, songs in between don't. A source guard checks that `NowPlayingSheet` and `PlayerView`
  read the playing song only through the gate (no direct playback or queue subscription but
  whether anything plays, no `useCurrentTrackId`, no deferred value). On the first attempt's code
  the guard fails on `NowPlayingSheet.tsx`.
- `nowPlaying/closedPlayerRenders.test.ts` (render counts): a song change in the playback and queue
  stores renders `PlayerView` zero times; closed, playback failing renders it zero times and leaves
  it no playback listener (on the first attempt's code it rendered once); shown, the notice still
  replaces the album when playback fails.

## Measuring it (emulator)

**The second change was not measured** on an emulator or a phone: the run that sent it back had
no emulator step left. To check it, with Now Playing closed: Library › Songs › Play, then Next and
Previous from the notification's media keys (`adb shell input keyevent 87` for Next, `88` for
Previous: the mini player's Previous swipe changed no song in the last run), or
`perf.ts run --scenario skip-library`. No WaveTiming block line over 50 ms naming
`rendering PlayerView` or `rendering NowPlayingSheet` should come after any of them; the first
Play may still log them (the player mounting). Then open Now Playing right after a Next and look
at the first frames: the sheet without the cover, then the new song, never the previous one.

## An Appearance change

A theme, accent or motion change is not a song change and isn't gated: every reader of the
setting renders again in one commit (on a theme or accent change, every `useThemeColor` reader
through the colour book, #1617, and every class Uniwind restyles), the closed Now Playing included
(`Background`, the artwork's colours, the title's style). In the 26–28 November log the blocks
on `/settings/appearance` held a median of 294 ms (274–433 ms, 55 blocks), over the 50 ms line.
Nothing since has measured that path, and this ticket doesn't change it, so it stays over the
line. Follow-up to file: **an Appearance change redraws the whole app in one commit**; a start
would be the closed Now Playing and the hidden tabs catching up when they show, as the closed
player now does with a song.
