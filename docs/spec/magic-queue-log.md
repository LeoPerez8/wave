# Magic Queue log

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections.

## App log: Magic Queue

The numbers these lines give are in [the Goal](../spec.md).

- **Magic Queue plays (#2602).** At play end, one `MagicQueue` line records the queue start (Now Playing uses `menu`, recognition uses `search`), batch and place, file or stream, novelty, genre fit, confirmed or probable genre beside the tag (#2835), ending, dislike and whether the first artist was new. A random session tag and artists numbered in order of appearance let us measure repeats without logging titles, names, albums, playlists or IDs (#2904).
  - **Genre decisions (#3437).** Ranked picks and opening songs with known genres include the seed's leading family and style, song family, style and hint, New music target (%), radio position (from 1, 0 if absent), genre reserve status and whether an artist profile supplied the stream family. Only catalogue keys appear, with `unknown` for missing values and `other` for unlisted tags. Older plays and stand-ins may omit these fields.
  - The opening song is `first` even if ranked. A Library song filling in for a late batch is a `stand-in`.
  - New means no prior counted play. Next within 30 s is an `early-skip`, later a `late-skip`.
  - Exclude manual additions, the original list in Continue Queue, songs already playing when used to start a queue and older entries without places.
  - Removing or disliking an unplayed recommendation in Up Next logs the action even after Undo. Clear, deleted files, Don't play explicit and other accounts' dislikes log nothing.
  - `node scripts/queue-capture/magic-plays.ts <files from scripts/fetch-logs.sh>` reports early skips and discoveries (new songs heard out) per log, completion overall and for new songs, session songs, skip runs, artists and discovery outcomes. Opening songs appear separately so Home's choices and subsequent ranking can be evaluated independently.
- **Magic Queue discoveries (#2904).** Seven days after a recommendation new to the listener was heard to the end, one line says whether they have since played it again by choice, starred it, put it in a playlist, downloaded it or disliked it, with what started the queue, file or stream and the genre fit. Heard to the end can be a phone in a pocket; coming back can't. Only what happened in those seven days and still stands counts, however late the line is written: it waits on the phone (500 at most) for the first play that ends after them.
  - In a shared playlist, only an entry known to be the listener's counts.
  - Played by choice is from any list, by hand, or as the song a queue was started from, one already playing included. The last songs of a list the listener played, which Continue Queue went on from, count too. A Magic Queue, DJ, mix, Jam or Listening Party that brings it again doesn't count.
- **Opening genres (#3038).** For song starts, time from the tap to the first picks and to completion, both pick counts, whether the first picks came early, how many checks finished out of the pool, requests and failures. Compare repeat starts with cold starts, then early skips and discovery. The goal is fewer early skips without losing discoveries.
- **Magic Queue genres (#2877).** Once queued, each batch logs genre coverage off the tap path. It counts distinct streams ranked and taken by genre source (own confirmed or probable, artist only, none), including how many gaps Last.fm 2020 alone could fill. Same genres and DJ filter before ranking, raising the unknown share. The same script prints the shares.
