# Search looks a keystroke up instead of scanning the Library (#2248)

Parent: #2245. Budget: a keystroke's complete local results within 50 ms at the p90 on the weak
emulator with the 10,000-song stress fixture, and no JS block over 50 ms. That measurement belongs
to the spec's final report (#2254); this change is proven by Core's tests and a desktop bench.

## What changed

**Before.** Each keystroke ran Core's search over every prepared entry of the kept index
(#1354), 512 entries per step. Only the first step ran in the keystroke's render; the rest waited
for free turns, about 20 of them on a 10,000-song Library, so complete results arrived late.

**After.**

- Core's catalog (`createSearchCatalog`) keeps a lookup beside each source's prepared entries
  (`packages/core/src/searchPostings.ts`). An entry is filed under the first one, two and three
  letters of each word of its name, of each other word (artist, album) its name doesn't already
  file, and of its name spelled as one word. A query takes the list of its shortest word and the
  compact list; Core's own matching (`tierOf`) and ranking (`compareHits`) decide every candidate,
  so the results are those of the reference search over every entry. A query of one short word
  matches every entry under it, and entries filed only by artist or album rank by their compact
  name alone.
- The lookup follows the catalog as the entries did. A full read builds it in the same 6 ms
  slices as the entries. A single row patched in (a tag edit, a deletion, and now a download
  landing, which used to prepare the whole source again) changes it in place under a version:
  an index made before the edit keeps its results. After 256 + 1/8 of the source's entries of
  such edits, the next patch prepares the source afresh and drops them.
- Ranking no longer makes an object per match: a match is compared with the last kept one first
  (`addHit`).
- `useLocalResults` searches in the keystroke's render for up to 4 ms instead of one step, so
  the whole ranking normally shows with the keystroke. Anything left goes on in 6 ms free turns,
  and a partial ranking still never shows (Render budget, below).
- A scan batch of up to 256 rows goes in place like a single edit: its rows leave and come back
  ranked between their kept neighbours, and only they are prepared and filed (Write tax, below).
- Stopping the index (`startSearchIndex`'s stop) keeps what was built out of sight. Started again
  with the Library's version unchanged (`libraryChangeVersion`, moved by every published change),
  the warm index shows at once and nothing is read again. A change missed while stopped still
  discards it and builds afresh.

Kept in JS: the ticket allowed FTS5 or a native-thread index. Both would duplicate Core's
normalization, accent folding, compact matching and tie-breaking in another language or in SQL,
and parity would have to be proven twice. The lookup leaves Core's rules as the only ones and
removes the scan, the cost the ticket names.

## Proof

- `packages/core/src/searchCatalogParity.test.ts`: on a generated 10,000-song Library (five
  sources, accents, apostrophes, punctuation, leading articles, digits), every prefix of every
  word and of 45 typed titles, artist and album names, and compact and accented spellings give the
  same top result, groups, totals and items as `createSearchIndex` over every entry. Limits 1, 12
  and none, and a download skip, are all checked. Then twelve rounds of tag edits, downloads, scan
  batches and deletions, with parity checked after each.
- The same file checks that a query's work follows its matches: the steps it takes are at most
  two per 512 matches, not one per 512 entries.
- `searchCatalog.test.ts`: a download landing alone prepares one entry in one step and earlier
  indexes keep their results; after many edits in place a patch prepares the source afresh and
  still matches the reference.
- `apps/mobile/src/search/useLocalResults.test.ts`: a first letter on 10,000 songs is ranked
  complete in the keystroke's render, and past the budget only the complete ranking shows.
- `apps/mobile/src/search/searchIndexRestart.test.ts`: a restart with the Library unchanged
  shows the warm index at once and reads nothing; a missed change builds afresh.

## Desktop numbers

This PC, Node 24 (V8), measured while other lanes kept the CPU at 100%, so read them as
ratios. Hermes on the weak emulator is several times slower.

A Library of 10,000 songs, 1,000 albums and 800 artists whose names draw on 6,000 words with
skewed frequency (11,800 entries; `s` matches 4,224 and `e` 5,815). Each query is cold (no
earlier query narrows it), limit 50:

| Query                           | Reference scan p50 / p90 | Lookup p50 / p90 |
| ------------------------------- | -----------------------: | ---------------: |
| First letters a–z               |          1.7 ms / 3.5 ms |  0.8 ms / 1.7 ms |
| Typing a word, letter by letter |         0.01 ms / 1.5 ms | 0.01 ms / 1.1 ms |

`node bench/searchCatalog.ts 10000` (12 syllables make every name, so each letter matches about
half of the Library) reports one more row: cold keystrokes p50 5.0 ms → 0.1 ms, p90 8.8 ms →
4.2 ms.

Memory: the lookup adds about 1.8 MB of heap for the 10,000-song Library above (catalog heap 6.1 MB
→ 7.9 MB, `--expose-gc`, after GC).

## Write tax

The lookup is paid for on every Library change. `node bench/searchWriteTax.ts 10000 7` times each
change on the bench's 10,000-song Library (11,900 entries) against the catalogue before #2248,
vendored as `packages/core/bench/before2248/` from `origin/main` at `527751cc3`. Each run builds a
fresh catalogue in the app's 250-entry steps, then patches in a scan batch of 200 retitled songs,
a tag edit (one song's artist and album), a download landing and a deletion, each prepared to the
end. Seven counted runs after one warm-up of each, alternating; median (range), nearest rank.
Desktop, Node 24, with other lanes loading the CPU, so read the ratios:

| Change                 |           Before #2248 |                   #2248 | Entries filed |
| ---------------------- | ---------------------: | ----------------------: | ------------: |
| Full build (full scan) | 36.0 ms (28.7–53.6 ms) | 70.6 ms (55.0–106.1 ms) |        11,900 |
| Scan batch, 200 songs  |    7.5 ms (5.7–9.8 ms) |     4.0 ms (2.7–8.7 ms) |           200 |
| Tag edit, one song     |    0.1 ms (0.0–0.2 ms) |     0.1 ms (0.0–0.1 ms) |             1 |
| Download landing       |    4.2 ms (2.4–6.3 ms) |    0.1 ms (0.1–10.1 ms) |             1 |
| Deletion               |    0.0 ms (0.0–0.1 ms) |     0.0 ms (0.0–0.0 ms) |             0 |
| 39 cold keystrokes     | 47.6 ms (38.7–58.9 ms) |   18.1 ms (9.9–56.9 ms) |               |

- **Full build: about 2× the old one.** Filing every entry under its words' first letters costs
  about as much again as preparing it. A full read runs in 6 ms idle slices, once per start, and
  a restart with the Library unchanged reuses the warm index, so this lands off the keystroke
  path. On the weak emulator a 10,000-song build is several times slower: Pending (#2254).
- **Scan batch: was 4× the old one, now cheaper.** The first measurement (quieter machine) gave
  7.6 ms → 31.8 ms: a batch of more than one row fell back to preparing the whole source again,
  which reused the prepared entries but filed all 10,000 of them in a new lookup. A batch now goes
  in place (`placeRows` in `searchCatalog.ts`) and files only its own rows. The old catalogue
  walked the whole source too, so the batch is now cheaper than before #2248.
- **Tag edit, download, deletion: one entry each.** A download used to prepare the whole source
  again (the old 4.2 ms); it now goes in place.
- Bounds: `packages/core/bench/searchWriteTax.test.ts` fails if a change files more than its own
  rows (a batch of 200 at most 200, one edit or download at most 1, a deletion none) or, over five
  runs, if a batch's median passes 25% of the build's or a single change's 5%.

**Verdict: kept.** The write tax doesn't cancel the read win. The build costs about 35 ms more
on each full read (a start, or a change missed while stopped), in idle slices; each keystroke saves about a millisecond at the median and a few
at the p90 (below), on the tap-to-pixel path. Incremental changes now cost the same as before
#2248 or less. Serialization: none; the lookup is JS objects in Core, with no JS↔native crossing.

## Render budget

A keystroke's cost with the lookup (`node bench/searchCatalog.ts 10000`, cold: no earlier query
narrows it, 39 queries of first letters and words typed letter by letter, limit 50, the same
loaded desktop): p50 0.0 ms, p90 2.9 ms, longest 4.7 ms. The whole scan: p50 1.5 ms, p90 5.1 ms,
longest 7.9 ms.

`useLocalResults` used to search in the keystroke's own render for up to 16 ms: a broad first
letter could hold the frame that echoes the typed letter for a whole frame. With the lookup, the
median keystroke needs well under a millisecond and the p90 about 3 ms on desktop, so the render
now searches for at most 4 ms. On Hermes, several times slower, typed refinements still finish in
the render; a broad first letter goes on in 6 ms free turns and shows complete a frame or two
later, never as a partial ranking. `useLocalResults.test.ts` checks the bound. Lab: the weak
emulator's keystroke-to-results p90 and the share finishing in the render are Pending (#2254).

## What's left

A broad query still costs in proportion to its matches: a first letter matched by half the
Library ranks half the Library. The bench's worst letter (8,000 matches) takes about as long as
the scan. If the weak emulator's p90 (#2254) is over budget for first letters, the next step is
keeping each one-letter list in ranked order, so a limited query stops after its first matches
per kind and only counts the rest.
