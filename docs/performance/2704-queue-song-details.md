# #2704 Queue song details: a row each

Every change of the queue's entries used to write the details of all its YT Music and unsearched
songs as one JSON value. They are now rows of `queue_songs` in the Library database, written only
when a song is new or its details changed (Core's `queueSongsWrite`). 20 songs added to 500 write
20 rows and the queue's own. No phone or emulator time was measured here.

The entries still go as one JSON value (`playback_state.queue`): the player, the version before and
Undo all read that shape, and an entry is a fraction of a song's details.

## Who writes and reads the saved queue

| What                                                                  | Writes                                                                              | Reads                                                                            |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `playback_state` and `queue_songs`, one transaction                   | `PlaybackPersistence`, 500 ms after a change and on leaving; the position every 5 s | the launch's restore                                                             |
| The player's copy: memory (`QueueSnapshot`) and files (`ResumeStore`) | `Queue`'s settle, after the Library's                                               | JS picking the queue back up, playback resumption (media controls, Android Auto) |
| `playback.ytTracks` in the settings store                             | `copyForEarlierVersions`, as Wave leaves the screen and on saves while it's away    | versions from before #2704; this one, for a song `queue_songs` hasn't            |

- **Undo** puts back a queue held in memory; its songs are new to the next save if they were dropped.
- **Android Auto and Party** change the same queue, so they save as any change does.
- **Save as Playlist** writes a playlist, not the saved queue.
- **The desktop** has its own copy of the details (`ytMusic.ts`) and leaves `queue_songs` empty.

## Killed between two writes

1. Before the transaction ends: the queue before, with its songs.
2. After it, before the player's copy: the Library has the new queue and the player the one before.
   A song that left stays in `queue_songs` for one more save, so either queue has its songs.
3. After the player's copy: both have the new queue. Only the copy for earlier versions is behind,
   and the next time Wave leaves the screen writes it, even in a new process that saved nothing.

A save that fails, the Library's or the player's, sends the queue whole with the next change, or as
Wave leaves the screen when none comes first.

A rolled back update reads `playback.ytTracks`. The copy is written when the queue's songs or their
details differ from the last copy: as Wave leaves the screen, before Install Now's reload, and with
each save made while Wave isn't on screen (Android Auto, the notification). On screen it waits, since
it writes every song's details. So it lacks songs when Wave changed the queue on screen, ended there
(a kill or a crash) and was rolled back before it next left the screen, or when the copy's own write
failed the last time. The copy can go once no version from before #2704 can come back.
