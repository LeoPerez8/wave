# #1589: the song list read without Drizzle's mapping

Spec #1577, proposal 12. Branch `feat/1589-raw-song-list`, on `feat/1577-cheaper-computations`
at `61287a608`.

## What changed

- `listSongs`, `mixSongsPage` / `mixSongs` (Home's mix songs) and `selectPlayableSongs` read
  `trackQuery`'s rows through `songRows` (`packages/client/src/db/tracks.ts`). It is one raw
  statement whose fixed text is built once at module load. Its rows come back as value arrays
  (`decodedValues` in `offThreadReads.ts`) and one module-level `songRow` decodes them. Drizzle no
  longer maps 22 fields per row through its columns. Off the JS thread, the replay decodes the rows
  once per read, in steps, and decodes them ahead when the read runs again, as it does for
  `decodedRows`. The row shape is unchanged: the same keys in the same order.
  `songRows.test.ts` checks every field against Drizzle's rows, read here and replayed.
- `selectPlayableSongs` binds its ids as one JSON list (`json_each`) instead of chunked `IN`
  lists, so its statement text no longer changes with the number of ids.
- Played totals: Home's mix build and the follow suggestions read all time as Core's
  `EVERY_PLAY` (`keptPlayTotals.ts`). It runs to the last moment a `Date` can hold, which is also
  the last moment of a whole kept block. Its kept-totals plan is a single block range that never
  changes. Before, `{ from: null, to: Date.now() }` changed its parameter on every run, which
  stopped the replay from fetching it ahead. Plays are kept as they're written, so the result is
  the same, except that plays a phone stamped in the future now count too.
- `LibraryStore` keeps one read function per window (played totals) and per playlist opened
  (`keptReads`). The replay's plan is keyed by the function, so a read that was built anew for
  each call ran each statement in a pass of its own and rebuilt every query before it in each pass.
  The same read run again now runs in one pass.
- `followReleaseListening` ("read release listening") runs a fixed number of statements, however
  many releases it checks. Before, it ran about four per release, and a replay ran one pass per
  statement.

## Measured

**Desktop (Node 24, sql.js, this PC), not a phone.** The whole `listSongs` read on 3,000 songs,
with SQLite running on the same thread, median of 20 runs (`C:/w/1577-1589-out/bench/songs.ts`):

| Read                          | Median  | Min     |
| ----------------------------- | ------- | ------- |
| Drizzle `trackQuery` (before) | 55.0 ms | 45.8 ms |
| `songRows` (after)            | 42.4 ms | 23.3 ms |

These times include sql.js running the statement, which is most of both numbers. On the phone,
SQLite runs on a native thread, and only the mapping or decoding is held on the JS thread.

**Emulator: not measured for this ticket.** The owner moved weak-emulator measurement to one
session per family branch (2026-11-30). This ticket's queued session was dequeued before it held
a slot. The Xiaomi criterion and the "not slower than 0.93.0" criterion are unverified until the
family session runs.

## What the family session should look at

Lines in `files/logs/wave.log`. A read is logged only when it holds JS longer than the read budget,
so a read missing from the log stayed under budget:

- `Read "list songs" held JS … ms`: 116–146 ms on the Xiaomi before. It runs when Library ›
  Songs opens and on Library changes.
- `Read "read Home's mix songs" held JS`: 126–131 ms before. It runs in Home's mix build after
  launch.
- `Read "read release listening" held JS`: it runs on each return to Home when the seed's follow
  row shows (the default seed has 5 follows with 3 releases each).
- `Read "sum up played albums and artists" held JS` and `"sum up played artists"`: Home's mix
  build and Settings › follow suggestions.
- `Read "open the playlist" held JS`: Library › Playlists › `Archive`, opened twice. The second
  open should be the cheaper one.

A ready session script is in `C:/w/1577-1589-out/session.sh`. It boots, then for each build
(0.93.0, before, after, twice) it uninstalls, installs, seeds with `--no-launch`, launches,
waits 120 s on Home, then opens Library › Songs and Playlists › Archive and does three
Home/Library returns. `parse.sh` next to it counts the lines above per run. Its port is 5758, and
the APKs are in `C:/w/1577-1589-out/{before,after}/wave.apk` (JS repacks of `61287a608` and
`3dd80a4f4`).
