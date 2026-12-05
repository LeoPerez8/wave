# #1622 Recap availability reads only the history pages a write touched

Ticket: #1622 (parent #1577). Lane evidence: `1599-1577-delivery-lane.md`, "JS blocks over 50 ms",
row "Recap availability": main 1.0× 57 ms per run, comp 2.3× 292 ms, all 4.0× 484 ms.

## What the code shows

- #1620 (merge `d55142b06`) changed nothing on Recap availability's path: `statsLive.ts`,
  `recapAvailability*.ts`, Core's `recap.ts` and `countedListeningPage` are the same on both sides
  of the merge (only `RecapStories.tsx`'s icon imports moved).
- Its own JS work never holds a task for 50 ms: each page's SQL runs off the JS thread and its
  rows are mapped in "Library read replay" steps of 8 ms; Core's `finish` runs in gentle slices.
- A block log line names "Recap availability" for any unnamed block in the second after one of
  its free turns (`freeTurnEffect` → `whenFree`, `TURN_WORK_MS`), when no slice or timed render
  held it. In every lane log, its blocks fall during Home's cold-start load, among Home's own
  reads and renders. So the 57 → 484 ms is other work in Recap's turn windows, not Recap
  computing longer.
- What makes those windows many: every history write (`record the play`, `update the play`
  every 15 s while playing, `end the play`) bumps `listeningHistoryVersion`, and Recap availability
  read the whole history again on each one — 24 pages and 24 free turns for the lane's
  12,000 plays. A read takes many seconds on the weak emulator, so its open turn windows cover
  most of a playing session's start. The #1577 computations moved more of Home's start into
  unnamed continuations ("Home mix inputs" blocks went from 8 to 2–3 per run), which is what
  then lands in those windows.

## What changed

- Core `createKeptRecapAvailability` keeps the history's pages (each summed per period) between
  reads. `changed(from)` drops the pages that may hold a play from id `from` on; `inZone` drops
  them all in another time zone; `finish` adds up the kept sums with the same filter and order as
  `availableRecaps`.
- `LibraryStore.listeningHistoryChangedFrom(version)` gives the lowest play id the history writes
  since `version` may have changed: the play's own id for record/update/end, "after every play"
  for an import, 0 (all) for a sync or a version too old to tell.
- Stats' `recaps` reads only from the first dropped page on.

## Guard

`apps/mobile/src/library/databaseTests/recapAvailabilityWrites.test.ts`, on the fast-again
fixture (10,000 plays, 20 pages): a recorded play, 8 updates and its end cost 200 page
statements before and 10 after (one per write), with `availableRecaps`' full-read answer after
each. Core's `recapAvailability.test.ts` checks the kept answer against a full read after changes
at the end, the middle and everywhere, a read cut short, and a zone change.

## To compare in the branch measurement

Label `JS blocked … by Recap availability` in each run's `wave.log`, table "JS blocks over 50 ms",
row "Recap availability", against the `main` (57 ms per run) and `v0930` columns of
`1599-1577-delivery-lane.md`. Also row "Library read replay", which holds the page reads' own
mapping.
