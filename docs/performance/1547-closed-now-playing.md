# Song changes with Now Playing closed (#1547)

While playback continues, the sheet observes whether an item exists. Next,
Previous and a crossfade keep that boolean true. The sheet and PlayerView
don't render when the current item, queue entry or network state changes:
they catch up once, after playback has been quiet for 400 ms
(`CLOSED_CATCH_UP_MS`), or in an open's first commit when the open comes
sooner. Reading them only on opening put the new song's render and drawing
between the tap and the open's frames, and the sheet rose on the old song
(#2237). With a finger down (a scroll, a drag, a hold) the catch-up waits for
the lift and 400 ms more (#2247). Changing the song while the sheet is visible
still updates it immediately. The first and last items mount and remove the player as before.

The foreground queue listener warms track details separately. A cold read
can finish after opening. Until it does, the player uses the current item's
title, artist, album and cover. The playhead source stays live.

## Evidence and remaining measurements

The render tests cover closed updates, switching songs while opening, the
first visible cover and playback errors. A render count does not establish
elapsed time on a phone.

Appearance still changes the sheet's ink, background and artwork colours
through theme subscriptions even when playback hasn't changed. The earlier
phone trace included 55 mini-player blocks on Appearance. It did not isolate
the cost of those subscriptions. #2184 scopes colour updates. #2182 should
measure Appearance separately from Next, Previous and crossfade, and record
whether PlayerView still exceeds 50 ms on each device with Full glass on.
