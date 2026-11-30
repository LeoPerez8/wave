# #1581 Adding a radio to the candidate catalog takes a few ms, off the Magic Queue's path

Ticket #1581, part of spec #1577 (survey proposal 3). Branch `feat/1581-catalog-add-off-path`,
based on the integration branch `feat/1577-cheaper-computations` at `852037271`, then merged with it at `813a8b163`.

## What changed

- **Prune in SQL, at most once an hour.** An add used to read every catalog song's id and
  last-seen time into JS, run `catalogLeaving` on them, and delete by id in chunks. Usually it
  deleted nothing. `pruneCandidates` now runs three or four statements on the last-seen indexes:
  delete songs past 60 days, delete radios past 60 days, count what's left, and, past 5,000
  songs, delete the oldest (`ORDER BY last_seen_at, video_id`). No song is read into JS.
  `catalogPruneDue` (Core) prunes on a session's first add and then at most once an hour.
  `LibraryStore` keeps the last prune time. `catalogLeaving` is still Core's rule and is the test
  oracle: a store test checks that the SQL prune deletes the same songs.
- **One pass for a song radio's seed artists.** `CatalogPage.seed` became `seeds`. A song radio
  used to run one whole add, prune included, for each artist the seed credits, on the same songs.
  `catalogSeen` now counts every seed's radio in one pass, so a page is one transaction.
- **One statement per table.** The add reads only the page's songs, and only the radios of
  those it already had, over `json_each(?)`. It writes the songs in one upsert and the radios in
  another. The old add did 100-row Drizzle inserts.
- **Off the batch's path.** A song radio's page is written on a free turn
  (`noteRadio`). While a Magic Queue batch is being picked, the write waits until the batch is
  queued, or until it ends some other way (`whileBatchQueues` around `pick`). No reader of the
  batch needs the write first. The offline fallback reads the catalog only when no radio
  answered, so no new page exists, and the batch's `catalog` input is a snapshot taken
  before the radios answer. Home's mixes still write at once (`noteRadioNow`), because the mix
  build reads the catalog right after.

## Results are equal

- The Core and client tests pass unchanged apart from the `seed` → `seeds` rename.
- Core: one page with several seeds gives the same entries as one page per seed in turn.
- Client: the SQL prune deletes exactly `catalogLeaving`'s set on a 10,300-song catalog seen
  over 90 days. Some songs are stale, the cap cuts through one day's songs, and ties are broken
  by video id.

## Statements per add (store test, 5,000-song catalog)

`packages/client/src/db/candidateCatalog.test.ts`, "A page added to a full catalog (#1581)":

| Add                                               |                                                                     Statements |        Rows read into JS |
| ------------------------------------------------- | -----------------------------------------------------------------------------: | -----------------------: |
| 50-song page (20 known), two seeds, prune not due |                                                                              4 | 40 (20 songs, 20 radios) |
| 50 new songs, prune due (50 songs over the cap)   |                                                                      at most 8 |            1 (the count) |
| Before: the same page, two seeds                  | 2 × (page reads + 1 upsert per 100 rows + a read of all 5,000 songs + deletes) |             about 10,080 |

## Desktop benchmark (Node with sql.js, not the phone)

A 5,000-song catalog with a 50-song page (25 known, 25 new) from a song radio crediting two
artists. 15 runs each, medians. The machine was loaded by other sessions.

| Add                                             |  Median |      Min–max |
| ----------------------------------------------- | ------: | -----------: |
| Before: two adds (one per artist), each pruning | 23.0 ms | 13.0–36.9 ms |
| After: one add, prune due (the session's first) |  4.8 ms |  3.0–10.1 ms |
| After: one add, prune not due                   |  3.6 ms |   1.7–5.8 ms |

## Weak emulator (#1559): not measured, criterion unverified

No emulator numbers. The Xiaomi criterion and the weak-emulator criterion (against 0.93.0 and
against the integration branch before the change) are both **unverified**.

- First session (29 November, 23:52, `wave-marquee` weak profile on emulator-5684): the network
  check ran right after boot and found no DNS. The Magic Queue tiles sit below Home's first
  screen, so the script found none. Without a radio answer, no catalog write happens, so the run
  could measure nothing. I stopped it after the first round of the "before" build. A later
  read-only check on two other sessions' instances showed DNS working there, so the network was
  probably just not up yet at the check.
- Second session: I fixed the script (wait for DNS, scroll Home for the tile). It then waited
  2 hours in `weak-slot.sh` and never got a slot. Other sessions took each freed slot first, and
  two of them started on the ports I had picked (5684, then 5694). The run hit its time limit.

Ready for whoever measures it:

- APKs (x86_64 repacks): `C:/w/1577-1581-out/before/wave.apk` (integration branch at
  `852037271`) and `C:/w/1577-1581-out/after/wave.apk` (`804640821`, this change, before the
  formatting commit). 0.93.0: `C:/w/1574-out/v0930/apk/wave.apk`.
- `C:/w/1577-1581-out/session.sh` runs the whole session inside one weak slot. For each build it
  installs, seeds with `seed.ts --no-launch`, adds a 5,000-song catalog with the device's
  `sqlite3` (`catalog.sql`), starts a Magic Queue from a Home tile three times, and keeps
  `wave.log`.
- What to read in each log: `JS blocked … by Library write: add to the candidate catalog`,
  which should be absent after the change since the add is now under the 50 ms threshold; the
  `Magic Queue radio` line; and `Magic Queue first batch: N ms`. The write's slice must not fall
  between the last two.
