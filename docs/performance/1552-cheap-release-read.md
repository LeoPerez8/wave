# #1552 Home's follow cards read only the followed artists

Ticket #1552, part of #1549. Branch `feat/1552-cheap-release-read`.

## The owner's figures

On the reference phone (Xiaomi 25118PC98G, Wave 0.98.1-ti, 28 November), every return to Home
ran `read release listening` (Home's follow cards: new releases, played or not) inside the tab
switch. It held JS for 160 to 180 ms for one row.

## Cause

`followReleaseListening` (`packages/client/src/db/followReleases.ts`) found the followed
artists' Library albums by reading every row of `artists` and keying each name in JavaScript
(Core's `followArtistKey`: accents and case folded, `&` as "and", punctuation dropped, a leading
"The" dropped). SQL can't fold accents, so no `WHERE` could narrow that read, and its cost grew
with the Library's artists, not with the follows.

## Change

- Migration `0072_artist_follow_keys` adds `artists.follow_key`, nullable, with the index
  `artists_follow_key_idx`. It only adds a column and an index; no shipped migration changed.
- Every artist save (`creditArtists` in `db/credits.ts`, the only writer of `artists`) writes the
  name's follow key with it, and re-keys a row whose name changes. A row from before the update
  takes its key the first time a save meets it.
- After launch, Library upkeep (`runLibraryUpkeep`, once the first screen settles, after
  `startupUpkeep`) runs `keyFollowArtists`, which keys the rows from before in slices of 256 and
  takes the background scheduler's free turn (`freeTurn("follow keys")`) between slices.
- The read finds artists with `follow_key IN (<followed keys>) OR follow_key IS NULL` (two index
  searches) and still checks each name it gets in JavaScript. So rows not keyed yet are read
  and checked as before, and the cards are the same before, during and after the keying. Once
  keyed, it reads only the followed artists' rows. The rest of the read (albums, songs, kept
  totals) was already indexed and hasn't changed.

## Tests

`packages/client/src/db/followReleases.test.ts`:

- A Library of 5,000 generated artists and 6,000 songs, plus a followed artist written with an
  accent: the read finds the album, no statement `SCAN`s `artists`, and it reads at most 2 artist
  rows. Before the change it failed with "the read scans the artists table".
- A Library from 0071, migrated: the cards (each release's Library album, played or not) are the
  same before and after `keyFollowArtists`, for names with an accent, a leading "The" and `&`.
  Once keyed, only the 2 followed artists' rows are read.
- A Library written through the store (the reference seed, scaled down): its artists come keyed
  without any upkeep, so the read reads one row per followed artist. Without the change to
  `credits.ts` it read all 200.

## Measurements

**Desktop numbers** (Node 24.19 with sql.js on the PC, `apps/mobile/bench/releaseListening.ts`,
21 runs each, median), not the phone's SQLite or Hermes. The PC was loaded by other agents' builds
and installs, so runs moved by up to 2× between tries. Two runs:

| Library                                          | Artists | Before (no follow keys) | After          |
| ------------------------------------------------ | ------: | ----------------------- | -------------- |
| Reference seed, one followed artist's 2 releases |     900 | 4.65 / 1.77 ms          | 0.82 / 0.43 ms |
| Reference seed, 5 followed artists, 10 releases  |     900 | 6.10 / 3.04 ms          | 3.12 / 1.84 ms |
| Reference seed + 5,000 generated artists         |   5,901 | 31.6 / 27.3 ms          | 3.11 / 2.49 ms |

"Before" is the same code with every `follow_key` null, which reads every artist and keys each
name, as the read did before #1552. The bench checks both give the same answer. "After" no longer
grows with the artists: once keyed, 900 or 5,901 artists cost the same.

### Emulator: not measured (unverified)

The criterion "under 16 ms on the reference seed with followed artists, measured on the
emulator" is **unverified**. No emulator was running, and on the seeded emulator the read would
have nothing to read: the seed writes no release cache, and its followed artists are generated
names, so with the network off (as measurements here run) no release reaches the read. Without
a release it returns before any query. Measuring it needs the seed to write a release cache for
its follows, which is outside this ticket. When that
exists: build this branch (`scripts/emulator-apk.sh`), seed (`node scripts/perf/seed.ts`), and
read `read release listening` from a perf build's log on returns to Home.

### Xiaomi: unverified

"The Xiaomi's next log shows it under the 50 ms block line" is **unverified**: no phone was
connected. It needs a `ti` release with this change on the Xiaomi, and the log's `read release
listening` entries on returns to Home after the first launch's upkeep. The first launch after the
update still reads the unkeyed rows, until the upkeep keys them.

### S24+: not measured.
