# Updated Genres

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections.

## Updated Genres

Wave replaces outdated genres by itself (#2929), in the batches of [Automatic fixes](automatic-fixes.md).

- **Last in line.** A genre is replaced only when no song with something missing is due, most played
  first, and only with the one Library Health already offers (see Library Health, Genres in Library
  Health). A song left as is for genre keeps its own.
- **Only what the offer was about.** The file must still have the genres the offer was made against:
  one changed by another app meanwhile stays. A song whose file changed or couldn't be written rests
  90 days. A phone with no room for the copy ends the batch, and the song doesn't rest.
- **Once per song.** Wave never replaces the same song's genre twice on its own, so it doesn't fight
  another app over a tag. A later offer waits for a tap.
- **A typed genre.** Wave has no screen to type a genre. One that adds it passes the typed genre to
  the shared genre decision as the listener's, which then offers nothing in its place. Wave can't
  tell a genre typed in another app from any other tag.
- **The list** (**Gêneros atualizados**) ends Library Health, after Swapped for You, and its row hides
  when empty. Each song shows its old and new genre with **Undo**, newest first, until it is undone or
  its file goes. A genre replaced by a run started by hand isn't there.
- **Undo** writes back every genre the file had, offline too, and that song's genre is never offered
  for replacement again, in a batch or in Library Health. When the file can't be written, the song
  stays listed and a toast says so.
- **Kept before the write.** The old genres are kept on this phone before the file changes, so what a
  kill leaves halfway is settled on the next start. Neither the list nor the undone songs sync.
