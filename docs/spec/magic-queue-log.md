# Magic Queue log

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections.

## App log: Magic Queue

The numbers these lines give are in [the Goal](../spec.md).

- **Magic Queue plays (#2602).** Each song a Magic Queue plays writes one line when its play ends (tag `MagicQueue`): what started the queue (Now Playing's Magic Queue button is `menu` and a recognized song is `search`), the song's batch and place in it, whether it played from a file or a stream, whether it was new to the listener, how its genre fits the queue's seed, whether it was weighed by a precise genre beside its tag (confirmed or probable, #2835), how the play ended, a random tag for its session, its first artist's number in that session, whether that artist was new to the listener, and whether the song was disliked by the end. It never holds a title, artist, album, playlist or id. The tag is drawn for the log and the artists are numbered as they come, so neither can be traced to a name (#2904).
  - The song a queue opens on is `first`, even when a batch ranked it, and a Library song played while no batch had answered is a `stand-in`.
  - A song is new when the listener had no counted play of it before this one. A Next within 30 s is an `early-skip`, a later one a `late-skip`.
  - These write no line: a song added by hand, the ordinary queue a Continue Queue session goes on from, the song already playing when a queue is started from it, and a song queued by a version that didn't keep places.
  - A recommendation the listener took out of Up Next before it played writes a line too, saying whether they removed or disliked it. An Undo leaves the line. Clear, a deleted file, Don't play explicit and another account's dislikes write none.
  - `node scripts/queue-capture/magic-plays.ts <files from scripts/fetch-logs.sh>` reads the lines back and prints the early-skip rate and the discovery rate (new and heard to the end) of the recommendations, a row per log when given several, then how many were heard to the end, new songs heard to the end apart, the songs, skip runs and artists of a session, and what came of the discoveries. The first songs have their own table, so a poor pick in Home's 3x3 isn't blamed on the ranking or the other way round.
- **Magic Queue discoveries (#2904).** Seven days after a recommendation new to the listener was heard to the end, one line says whether they have since played it again by choice, starred it, put it in a playlist, downloaded it or disliked it, with what started the queue, file or stream and the genre fit. Heard to the end can be a phone in a pocket; coming back can't. Only what happened in those seven days and still stands counts, however late the line is written: it waits on the phone (500 at most) for the first play that ends after them.
  - In a shared playlist, only an entry known to be the listener's counts.
  - Played by choice is from any list, by hand, or as the song a queue was started from, one already playing included. The last songs of a list the listener played, which Continue Queue went on from, count too. A Magic Queue, DJ, mix, Jam or Listening Party that brings it again doesn't count.
