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

## What changed

- **The player reads the song only from its props.** The sheet hands it `trackId` with the item;
  the star, the streamed artist and the artist link use it. The playback state is read for the
  notice's text alone, which a song change leaves as it was unless the notice itself changes.
- **Closed, the sheet hands the player the song a render behind** (`useClosedFollow`, on
  `useDeferredValue`). A song change commits the mini player and the screen in front without the
  player; React then renders the player with the new song at a lower priority, in an
  interruptible render, before JS rests. Shown, the player follows in the same commit as before.
- **Opening reads the live song.** The sheet's open renders with `shown` true, which hands the
  player the playing song directly, so the open's first JS commit shows it even if the
  low-priority render hadn't run yet.

## Tests

- `nowPlaying/closedPlayerRenders.test.ts`: a song change in the playback and queue stores
  renders `PlayerView` zero times; handed the new song, it renders once with its title, artist
  and album; the notice still replaces the album when playback fails.
- `nowPlaying/closedFollow.test.ts`: closed, a song change commits first without the player and
  then with it, which renders once; shown, the player follows in the change's own commit; a song
  change and an open in the same batch show the new song in the first commit.

## Measuring it (emulator)

Labelled as the weak emulator, with Now Playing closed: Library › Songs › Play, then the mini
player's Next (`perf.ts run --scenario skip-library`), and Previous. Look for WaveTiming block
lines naming `rendering PlayerView`; none over 50 ms should come at a song change. Since the
player now renders in a separate low-priority commit, a block there would name `PlayerView` in a
commit of its own rather than the song change's. The emulator runs `-no-audio`, so a crossfade
can't be set off there; the phone's next exported log on the `ti` release confirms it.

The race left: the sheet's first frames are drawn on the UI thread before JS hears of the open
(#1604). If the finger lifts within the low-priority render's time after a song change (the
render the song change used to do synchronously), those UI-thread frames show the previous
song until JS commits the open.

## An Appearance change

A theme, accent or motion change is not a song change and isn't deferred: every reader of the
setting renders again in one commit (on a theme or accent change, every `useThemeColor` reader
through the colour book, #1617, and every class Uniwind restyles), the closed Now Playing included
(`Background`, the artwork's colours, the title's style). In the 26–28 November log the blocks
on `/settings/appearance` held a median of 294 ms (274–433 ms, 55 blocks), over the 50 ms line.
Nothing since has measured that path, and this ticket doesn't change it, so it stays over the
line. Follow-up to file: **an Appearance change redraws the whole app in one commit**; a start
would be the closed Now Playing and the hidden tabs following it at a lower priority, as the
player now follows a song.
