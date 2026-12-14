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
- `useLocalResults` searches in the keystroke's render for up to 16 ms instead of one step, so
  the whole ranking normally shows with the keystroke. Anything left goes on in 6 ms free turns,
  and a partial ranking still never shows.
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

## What's left

A broad query still costs in proportion to its matches: a first letter matched by half the
Library ranks half the Library. The bench's worst letter (8,000 matches) takes about as long as
the scan. If the weak emulator's p90 (#2254) is over budget for first letters, the next step is
keeping each one-letter list in ranked order, so a limited query stops after its first matches
per kind and only counts the rest.
