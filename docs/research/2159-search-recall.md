# Search recall and direct recording links (#2159, #2166)

## Scope

This is a retrospective desktop experiment. No app data, tags, held-out ballots or
original captures change. Count the same 2,578 identified recordings as the desktop
baseline, with two additional unresolved copies reported separately. A search hit,
a uniquely returned ISRC and a confirmed version are three different measurements.

## Direct reference set

The MusicBrainz dump of 2026-12-10 links recordings to YouTube URLs. Use exact
case-sensitive video IDs. Reject a video linked to multiple recordings, a video
recording or video attribute, a missing current streaming relationship, multiple
codes and codes shared across recordings in the full dump. Ignore release and
artist URLs. This selects independently of the text search. Editorial errors and
shared upstream sources are possible. These references cannot prove audio identity.

Of 2,348 identified groups with video IDs, 388 linked and 204 passed. Among these,
49 had complete single-row results in the old ReccoBeats experiment and all codes
agreed (descriptive two-sided Wilson 95% lower bound 92.7%). The other 155 include
songs with multiple releases, search misses and incomplete logs.

Across the current Library and candidates from 25 silent development starts, six
requests for 217 distinct codes returned features for 216. Only requested codes
were kept. Core aggregates repeated releases with its existing per-field lower
median. All 203 Library profiles with a complete triple also had all ten dimensions.

| Origin             | Recordings | Linked | Ten dimensions |
| ------------------ | ---------: | -----: | -------------: |
| Download only      |      2,292 |    198 |            197 |
| Download and saved |         33 |      4 |              4 |
| Import only        |          9 |      2 |              2 |
| Saved only         |        244 |      0 |              0 |

A retrospective join on the unchanged desktop snapshot gives 4/225 complete pairs,
35 with one complete side and zero complete seed edges. There are no appends in these
first batches. This uses the actual silent development file, separate from earlier
reconstructed radio pages. It assumes unchanged track IDs for local candidates.
At selection all 225 lacked evidence. No real-use transitions or votes were added.

## Searching without the code

Freeze the query sequence in step 3 below and score the expected ISRC only after
retrieval. All 204 desktop references remain in the denominator. The initial
full-credit search returned the reference in 154 cases (75.5%). A second query
with simplified credits recovered 32, and title alone recovered eight more.
Overall 194/204 (95.1%) contained the expected code after 253 distinct successful
queries. Five had no results at all. In 39 cases at least one page filled all 50
slots, so there may be unobserved alternatives. The prior pilot used default page
size. Both arms here use the same explicit 50-row limit.

The pilot title, overlapping artist and duration filter retained the expected
code in 193 cases. It left 23 with conflicting codes. Among 171 searches with
one compatible code, 170 agreed (99.4%). Removing all occurrences of the reference
left alternatives for 102 queries. In 23 of those, the same filter would now
produce a single wrong code. This stress test reuses returned pages and excludes
queries with no alternatives. It is separate from ordinary accuracy.

This link-selected sample overrepresents downloads with editorial links and
includes no saved-only songs. The filter allows partial artist overlap, which
cannot establish complete credit or version compatibility. Neither the selected
sample nor the artificial negatives establish 95% production precision. Use
alternative queries for candidate discovery only.

## Reproduction

Keep all inputs and intermediate outputs private. In a new directory per snapshot
under the pilot root named 2159-direct, supply the eight raw MusicBrainz tables
listed in direct_recordings.py, each compressed as <table>.zst. Use Python with
DuckDB, and run the Python tools from that directory. The index belongs to that
dump only. Never reuse it after changing the source tables.

1. From the repo run `node scripts/genre-pilot/measure-direct-reach.ts --targets`.
   This reads the Windows desktop database and silent captures, and writes private
   targets.json. Run scripts/research/direct_recordings.py to generate direct-private.json.
2. Use the existing authorized feature lookup in batches of up to 40 codes. The
   offline tool expects feature-pages.jsonl, one object with asked (ISRC array) and
   rows (returned feature rows) per request. Run the same Node command without
   --targets. No tool in this report automatically contacts the provider.
3. For each directly linked desktop video in track ID order, use the first copy.
   Collect the first 50 ReccoBeats track search results with full title and artist.
   If the existing desktop pilot filter finds no match, try the title without
   featured credits and the lead artist, then that title alone. Skip repeated
   queries and titles under three characters. Apply the original title, shared
   artist and three-second duration checks against unmodified input throughout.
   Use search-pages.jsonl with k (direct_search.page_key) and rows per query.
   Run scripts/research/direct_search.py. Reveal the withheld code only for scoring.
4. Run `node scripts/genre-pilot/measure-profile-reach.ts --candidates` for the
   original pilot. For old misses only, record the extra queries from step 3 in
   gap-check.jsonl with id (old lookup ID), matched (matching row count), and codes
   (distinct observed ISRCs of those rows). Add --retries to include these results.
   One observed code can conceal missing codes or unseen releases. Keep these
   candidates out of verified coverage, DJ and Magic Queue.
