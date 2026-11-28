# #1553 Home's mix inputs read only what changed: rows and time after a play

Ticket: #1553 (parent #1549). Branch `feat/1553-incremental-mix-inputs`, based on
`feat/1549-weak-phone` at e0a590ed3 (Wave 0.98.1-ti).

## What changed

The recommendation snapshot's Library part (`Home mix inputs`) used to read every source again
after each write that reached it: the Library's songs and artists, every play total, the credits,
the streamed plays and all 26,714 playlist entries on the Xiaomi (420 ms in one read). It also read
everything again after 60 s unused.

Now the app keeps the last read (`createKeptMixInputs` in `apps/mobile/src/home/mixInputs.ts`), and
Core's `mixInputsAfter` (`packages/core/src/mixInputsChanges.ts`) decides from each
`LibraryChange` what to read again:

| Write                                         | Read again                                                |
| --------------------------------------------- | --------------------------------------------------------- |
| A Library song's play (`plays` with its id)   | that song's play totals, recording keys and credits       |
| A streamed play, a sync, an import            | every play source (totals, keys, credits, streamed plays) |
| A star, a folder change                       | nothing                                                   |
| A playlist edit (`playlists` with its ids)    | the entries of those playlists                            |
| A playlist change naming none                 | every playlist entry                                      |
| A scan batch (`tracks`, `scanned`)            | songs, artists and plays; the playlist entries are kept   |
| Any other Library change (download, deletion) | songs, artists, plays and every playlist entry            |
| Nothing (only the 60 s idle rule)             | nothing: the kept read is still current                   |

Core's `mixKnownSongs` is split into parts (`mixKnownPlayedSteps`, `mixKnownVideosSteps`,
`mixKnownNonDSteps`, `mixKnownSongsOf`), so a play rebuilds only the played-songs finder and
keeps the Library finder, the 26,714-entry video index and the non-D list. A read that fails or is
cancelled gives its writes back to the next one (`mixInputsJoined`).

## What was measured

**Desktop** (Node 24.19.0 on the PC, node:sqlite, the `fastAgainFixture` Library):

- `apps/mobile/src/library/databaseTests/keptMixInputs.test.ts` counts the rows each read returns.
- A throwaway timing script (not kept) over the 12,000-song fixture plus one playlist of 26,714
  YT Music entries: five reads from scratch against five kept reads, each after one Library song's
  play.

## Results

**Desktop**, rows read (the test's own log):

| Read                 | 1,000 songs | 12,000 songs |
| -------------------- | ----------: | -----------: |
| From scratch         |       6,040 |       72,480 |
| Kept, after one play |           3 |            3 |
| Kept, after a star   |           0 |            0 |

After a play the reads are `mixPlayedRecordingKeysOf`, `mixPlayTotalsOf` and `mixCreditsOf`, for
the song played only; the test fails if a play reads `mixSongs`, `mixArtists`, `mixPlayTotals` or any
playlist entry.

**Desktop**, time (12,000 songs, 26,714 playlist entries, five runs each):

| Read                 |   Median | Runs (ms)                    |
| -------------------- | -------: | ---------------------------- |
| From scratch         | 1,951 ms | 1953, 1931, 1994, 1781, 1951 |
| Kept, after one play |    80 ms | 80, 80, 72, 72, 98           |

The 80 ms left after a play is JS work, with no read: the play totals and artist credits summed
again, the top artists ranked, and the played-songs finder rebuilt over every played recording key.
It runs in `runSteps`' 6 ms slices on Home's turns, so it is not one block. Making those sums
incremental too is possible, but the ticket's goal was the reads.

## Behavior kept

- `keptMixInputs.test.ts`: after each of a sequence of writes (a Library song's play, a second
  song's two plays, a streamed play, a star, songs added to a playlist, an edit naming no entry, a
  new playlist, entries removed, a playlist deleted, a song deleted, a sync), the kept read equals a
  read from scratch: songs, artists, plays, top artists, non-D songs, and `known` / `inLibrary` for
  120 probe songs. Breaking the per-playlist re-read on purpose fails it ("songs added to a
  playlist: non-D songs").
- A read that fails gives its writes back: the next read equals a read from scratch.
- Core: `mixInputsChanges.test.ts` (10 tests) and the existing `mixKnownSongs` tests, unchanged,
  pass over the split parts.
- Home's mixes are built from the same `MixIndexes` as before, so they show the same.

## Not measured, and negative results

- **Emulator: unverified.** The criterion's emulator run (a seed with real-sized playlists, no
  `Home mix inputs` block over 50 ms after a play) wasn't done. The full x86_64 build
  (`scripts/emulator-apk.sh`) failed in CMake on this worktree: the link test has no `--target`, and
  CMake's temp paths under `node_modules/.pnpm/react-native-screens@…/android/.cxx` reach 281
  characters. Mapping the worktree to a drive letter didn't help, because Gradle resolves packages
  through Node's real paths, and `NODE_PRESERVE_SYMLINKS` breaks pnpm's resolution. A JS repack
  of the kept 22 Nov APK (`~/.wave/repack-js.sh`) installed and launched on `wave-marquee` with the
  reference seed, but crashed at startup (`tellJournal`: undefined is not a function), since about
  50 Kotlin files changed since then. A build from a shorter worktree path should work.
- **Xiaomi: pending.** Its next log should show no `Home mix inputs` block after a play, and none
  of the 60–90 ms blocks while the owner navigates.
- **S24+: not measured.**
- The 60 s idle rule (`RECOMMENDATION_SNAPSHOT.library.idleMs`) now keeps the read when nothing was
  written. Before, it read everything again, which also counted a play that started after the
  kept read's `now` (a synced play from a phone whose clock runs ahead). Now that play is counted at
  the next read that reaches plays.
