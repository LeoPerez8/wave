# Automatic fixes

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections.

## Automatic fixes

Most listeners never open Library Health, so better lookups never reached their files (#2925). While
the phone charges on Wi-Fi, Wave fills what songs lack by itself, in small batches, with no
notification and no toast.

- **When it runs** (#2927). Charging, on an unmetered network, with Fix songs online on; it has no
  switch of its own. The three are checked again before each song. A network Android doesn't call
  unmetered counts as mobile data. Batches run in Wave's process while it lives.
- **What it fills.** Empty fields only: cover, lyrics, genre, year and track number, by Library
  Health's own search. It never moves a song to another album, swaps a video, resolves a duplicate
  or writes a probable genre: those stay with a tap. It doesn't set the explicit flag either, which
  Library Health doesn't count. A song left as is for a problem is skipped for it, and stays left as
  is when a track number found for it changes its recording key. What the file itself has wins over
  the index: lyrics or a genre another app wrote since the last scan are kept.
- **Order.** The songs with the most counted plays come first.
- **Rests.** The phone remembers, per file and problem, when it was last looked up and by which
  version of the search, and never syncs it. A song looked up is due again when the search improves
  or after 90 days, whether it was found or not, so lyrics someone deletes don't come back the same
  night. A file Wave can't write to rests too. A request that failed isn't a miss and is made again
  in a later batch. Fix Songs runs started by hand are remembered as well, but one started from a
  menu searches less than Library Health, so Wave still makes its own search once after it. Whoever
  improves a lookup raises the version.
- **An instrumental** isn't left as is by Wave on its own, as a run started by hand does: those marks
  sync and their room is limited, so it only rests.
- **A run started by hand comes first.** It starts at once, and the batch stops after the song it is
  on. A batch also stops when it is full, when its time is up, well inside Android's limit for a
  background task, or after three songs in a row whose services didn't answer.
- **Fixed this week.** A second line under Library Health's "fixed on this device" says how many
  songs Wave fixed on its own in the last seven days, each once, and hides at zero. Those songs count
  as fixed on this device too. The note about sources that stood above the Fix button is gone, since
  each row names its source.
