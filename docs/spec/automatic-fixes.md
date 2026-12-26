# Automatic fixes

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections.

## Automatic fixes

Most listeners never open Library Health, so better lookups never reached their files (#2925). While
the phone charges on Wi-Fi, Wave fills what songs lack by itself, in small batches, with no
notification and no toast.

- **When it runs** (#2927). Charging, on an unmetered network, with Fix songs online on; it has no
  switch of its own. The three are checked again before each song. A network Android doesn't call
  unmetered counts as mobile data. Batches run in Wave's process while it lives.
- **With Wave closed** (#2928), an Android job of its own wakes Wave for one batch, again ten
  minutes later while songs are due, or six hours later once none is. It asks for a charger, an
  unmetered network and free storage, and isn't scheduled while Fix songs online is off. The
  followed-artists check's background task would run on any network, within one shared time limit.
  When Android stops the job, the song being looked up is due again and what was written is kept.
- **A file is replaced whole.** A kill while the tag library changes a song inside its own file
  breaks it. So every tag edit goes into a copy beside the song, renamed over it only while the song
  is still the file Wave read: one replaced, changed or deleted meanwhile stays as it is, and the
  edit failed. With no room for the copy, or the rename refused, an edit someone asked for is
  written in place (a fragmented M4A can't be); Wave on its own leaves the song. Wave asks for raw
  storage access, or the rename would drop the song from other players' playlists.
- **What it fills.** Empty fields only: cover, lyrics, genre, year and track number, by Library
  Health's own search, then [outdated genres](updated-genres.md). It never moves a song to another
  album, swaps a video, resolves a duplicate or writes a probable genre: those stay with a tap. Nor
  does it set the explicit flag. A song left as is for a problem is skipped for it, and stays left
  as is when a track number found for it changes its recording key. What the file itself has wins
  over the index: lyrics or a genre another app wrote since the last scan are kept.
- **Order.** Songs with the most counted plays come first.
- **Rests.** The phone remembers, per file and problem, when it was last looked up and by which
  version of the search, and never syncs it. A song looked up is due again when the search improves
  or after 90 days, found or not, so lyrics someone deletes don't come back the same night. A failed
  lookup or write isn't a miss: it rests one day, so it neither leads every batch nor holds genres
  back. So do songs no service answered for and one there was no room to write. When a condition
  stops the batch, its latest failures don't rest. Fix Songs runs started by hand are remembered
  too, failed writes included, but one from a menu searches less than Library Health, so Wave still
  searches once after it. Whoever improves a lookup raises the version.
- **An instrumental** isn't left as is by Wave on its own, as a run started by hand does: those
  marks sync and their room is limited, so it only rests.
- **One at a time.** A batch never runs beside another, nor beside a run started by hand: that one
  shows at once, and the batch gives up the song it is looking up, or finishes writing it, before
  the run searches. A batch also stops when it is full, when its time is up, well inside Android's
  limit, when the phone has no room to write a song, or after three songs in a row whose services
  didn't answer.
- **Fixed this week.** A second line under Library Health's "fixed on this device" says how many
  songs Wave fixed on its own in the last seven days, each once, and hides at zero. Those songs
  count as fixed on this device too.
