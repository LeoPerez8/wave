# #1588 Home's mix inputs after a play update only what the play changed

Ticket: #1588 (spec #1577, proposal 11, finishing #1553). Branch `feat/1588-incremental-mix-inputs`,
on `feat/1577-cheaper-computations` with #1589 merged.

## What changed

After a play, the kept read (`createKeptMixInputs`, `apps/mobile/src/home/mixInputs.ts`) used to
sum every artist's totals again (every played song's credits parsed again), resolve every counted
streamed row again, rebuild the played finder over every recording key, and rank every artist with
a full sort. After a Library change it sorted the songs and artists in JS. Now:

- **Artist totals** (`mixArtistTotalsSteps`, Core `keptMixPlays.ts`): kept with the read. A Library
  song's play adds that song's new plays to the artists it credits. A whole re-read (a sync) compares
  each row with the kept one and adds only the changed songs. A song whose plays or credits went away,
  or whose latest play moved back, has every song summed again.
- **Played finder** (`keptPlayedFinderSteps`, `growingPlayedFinder`): grows by the keys a play adds.
  A whole re-read grows it when it lost no key, else builds it again.
- **Streamed credits**: the resolver is built in steps (`streamedCreditResolverSteps`) when a streamed
  play first needs it, kept until the Library's songs change, and its answer is remembered per video
  (`streamedArtistsMemo`). What the streamed plays add (`mixStreamedTotalsSteps`) is kept until they're
  read again.
- **Top artists**: `topEntityPlaysSteps` keeps the top 20 as it goes, with no sort of every artist.
  It gives what `rankEntityPlays` gives.
- **A streamed play** now says so (`LibraryChange.streamedOnly`, from `PlayHistory.ts`). The mix
  inputs then read the streamed plays again and keep the Library songs' play totals, recording keys
  and credits: a streamed play writes none of them (`play_totals` sums Library events only).
  Before, a streamed play read every play source again.
- **Songs and artists after a Library change**: SQLite orders them (`mixSongsInOrder`,
  `mixArtistsInOrder`: title, artist, path, then id, all BINARY; sort name, then id), so the JS sort is
  gone. When the song list (`listSongs`, the shared `songs` query) was read after the last write, the
  store takes its rows and reads only the genre tags (`mixSongsOfList`; ties on title, artist and
  path go by id, as before).

## Desktop timing

`node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON apps/mobile/bench/keptMixInputs.ts [--before]`
(Node 24, node:sqlite; the 12,000-song fixture, 1,200 streamed songs with a play each, one playlist
of 26,714 YT Music entries; 15 runs). `--before` times the reader as it was: copy it there first with
`git show 5f479925f:apps/mobile/src/home/mixInputs.ts > apps/mobile/src/home/mixInputsBefore.ts`
(delete it after). Before and after were run interleaved, two rounds each:

| Kept read                   | Before (median, ms) | After (median, ms) |
| --------------------------- | ------------------: | -----------------: |
| After a Library song's play |        119.1, 106.6 |           7.1, 7.5 |
| After a streamed play       |        546.0, 538.4 |       285.0, 293.4 |
| From scratch (for scale)    |    1,036.3, 1,076.4 |   1,100.5, 1,067.7 |

The 80 ms that `1553-incremental-mix-inputs.md` measured after a Library song's play is about 110 ms
on this loaded machine today, and falls to about 7 ms.

What is left after a streamed play is the known-videos part (`mixKnownVideosSteps`, about 80 ms
here): it walks every playlist entry again (26,714 here) because the streamed plays changed, and the
non-D list is sorted again. Making it update by video is the next step. It runs in steps, so it's no
block, but it is still work.

## Emulator and Xiaomi

Not measured per ticket (owner's rule, 30 November): the family session against 0.93.0 and `main`
covers it. The Xiaomi criterion (no "Home mix inputs" block over 50 ms after a counted play) is
unverified. What that session should look at:

- Log lines named `Home mix inputs` (the snapshot's Library part) after a counted play, a Library
  song's and a streamed one's. Play a Library song to its counted point, then a YT Music song, with
  Home under Now Playing, and compare the blocks and the reads after each.
- After a streamed play there should be no `read Home's mix play totals`, `read Home's mix credits`
  or `read Home's mix played recordings`, only `read Home's mix streamed plays`.
- After a scan batch or a deleted song: `read Home's mix song genres` when the song list was read
  since the last write, else `read Home's mix songs by title`.

## Behaviour kept

- `keptMixInputs.test.ts`: after each write in a sequence (Library plays, streamed plays as the player
  now announces them, a star, playlist edits, a deleted song, a Library play and a streamed play after
  it, a sync) the kept read equals a read from scratch. A new test checks the shared song list is
  taken when nothing was written after it, and not when something was.
- Core `keptMixPlays.test.ts`: artist totals after plays equal a sum from scratch (also when a song's
  credits or plays go away), the grown played finder finds what a finder of every key finds, the top
  of a ranking equals `rankEntityPlays`' first entries, a streamed song's artists resolve once per
  video. `mixInputsChanges.test.ts`: a streamed play reads only the streamed plays again.
