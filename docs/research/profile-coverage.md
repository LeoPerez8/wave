# Sound coverage and missing recording IDs (#2166)

Keep #2166 open. Neither match rule passed 95%. Neither the phone nor desktop gained
qualified profiles from this experiment. No estimate passed [#2155](2155-desktop-sound-estimates.md).
The #2152 snapshots lack feature caches, so actual coverage and its change are unknown.

## Independent identity check, 2026-12-13

Run `node scripts/genre-pilot/audit-profile-coverage.ts` on the private pilot cache.
The [repeated video check](recording-match-audit.md) cannot tell two releases apart.
Here a real Deezer search result supplies the query. Remove every occurrence of its
track ID and keep all other results from that page, including near matches. Hide
ISRCs from Core on both sides. Score the returned release against the withheld
query ISRC. A different code counts as an error even if the titles and durations
agree. Releases can have different codes for the same audio, so this measures code
agreement. It cannot prove audio identity. No accepted alternative lacked a label.

Use the first occurrence of each valid ISRC in sorted cache file order. Compare
#2154 with a second rule requiring identical title, artist name and duration in
seconds after Core accepts. Neither rule resolves ties. Freeze both before scoring
the second cache. Of 570 nonempty track searches there, 93 share no track ID or
ISRC with development. Discard overlapping pages in full to preserve alternatives.

| Search set and rule              | Correct / accepted | Different code | Abstained | Ties within abstentions |
| -------------------------------- | -----------------: | -------------: | --------: | ----------------------: |
| Development, Core                |            442/741 |            299 |     8,578 |                     374 |
| Development, exact               |            399/519 |            120 |     8,800 |                     374 |
| Verification, Core               |              18/47 |             29 |     1,133 |                      19 |
| Verification, exact              |              15/29 |             14 |     1,151 |                      19 |
| Verification, live, either rule  |                1/1 |              0 |        40 |                       1 |
| Verification, remix, either rule |                1/1 |              0 |        21 |                       0 |
| Verification, edit, either rule  |                0/0 |              0 |         6 |                       0 |

Verification precision was 38.3% (approximate 95% Wilson interval 26–53%) and
51.7% (34–69%). Queries share pages and artists, so intervals are descriptive.
Version subsets overlap and cannot qualify a path. The withheld code had no other
release on the page for 8,557/9,319 development and 1,151/1,180 verification
queries. This stresses false acceptance when the recording is absent. These are
catalogue rows from gap searches, not representative Wave files. Neither the
distribution nor the measured precision transfers to ReccoBeats.

## Interim provisional reach

Run `node scripts/genre-pilot/measure-profile-reach.ts --interim` on the owner's desktop.
This reads the current Library in a read-only transaction. It takes the first
679 completed #2155 rows and 1,502 subsequent research rows to avoid moving totals
as the lookup resumes. File keys use the original manifest path and matching
title, credit and duration. Other keys use the research script's desktop row ID,
which cannot detect an edit or ID reuse. The frozen crosswalk requires one desktop
copy with identical video, title, credit, duration and album. Reuse #2152 grouping
and report mixed origins once. Rerunning after Library changes can change the join.

| Cohort and origin         | Identified | Logged | All three values | Also one candidate, one feature row and one valid code |
| ------------------------- | ---------: | -----: | ---------------: | -----------------------------------------------------: |
| Frozen, unknown origin    |      7,484 |  1,953 |            1,517 |                                                    502 |
| Current desktop, all      |      2,578 |  2,177 |            1,567 |                                                    525 |
| Download only             |      2,309 |  1,953 |            1,518 |                                                    502 |
| Import only               |          9 |      9 |                5 |                                                      2 |
| Saved stream only         |        244 |    202 |               38 |                                                     21 |
| Download and saved stream |         16 |     13 |                6 |                                                      0 |

A separate pre-fix snapshot had 2,576 identified recordings and two unresolved
copies. Joining only unchanged row IDs with the same title, credit, duration,
album and video gave 1,567 provisional triples in 2,177 logged recordings.
Using today's journal for both snapshots, download-only changed from 1,523/2,322
to 1,518/2,309, mixed from 1/3 to 6/16, saved streams from 38/242 to 38/244
and imports remained at 5/9. Changes in membership affect these ratios.
These are projections of the same lookup log onto two inventories.

The conservative denominators include another 10 frozen and two desktop unresolved
copies. Even crediting every provisional triple gives 1,517/7,494 and 1,567/2,580
in these snapshots. The original desktop aggregate had 2,575 identified and two
unresolved copies. No saved per-copy mapping permits a paired change estimate.
No phone snapshot was supplied. Qualified additions are zero for every origin.

In the original 25 reconstructed first batches, 12/225 adjacent pairs had provisional
triples on both sides and 0/225 passed the single-candidate filter on both sides.
All orders were unchanged. The seed edge, unknowns and ineligible pairs remain in
the denominator. These captures establish neither random sampling nor actual use.
No actual-use, randomized real-radio or append sample was available on either
platform. The 80% and 90% targets remain unverified.

A read-only tag scan of all 2,339 manifest files found no ISRC or MusicBrainz identifier.
The logs contain 2,181 distinct lookup keys, zero repeated keys, 1,613 rows with
feature requests and 1,086 with multiple matching candidates. They omit search
alternatives, rejected queries, timing and retry costs. A single returned code
cannot establish the recording. This audit made zero network requests. A future
ReccoBeats evaluation needs independently tagged recordings, full alternative
sets and a disjoint verification sample before untagged results can count.

## Completed lookup log, 2026-12-13

Run `node scripts/genre-pilot/measure-profile-reach.ts` without flags for the
679 earlier rows and all 1,895 subsequent rows. The 2,574 distinct keys include
1,873 matched searches, 1,259 with multiple candidates. The interim flag
reproduces the older log cut on the current inventory. Membership can change.

| Cohort and origin         | Identified | Logged | All three values | One candidate, one feature row and one valid code |
| ------------------------- | ---------: | -----: | ---------------: | ------------------------------------------------: |
| Frozen, unknown origin    |      7,484 |  2,286 |            1,751 |                                               581 |
| Current desktop, all      |      2,578 |  2,567 |            1,820 |                                               611 |
| Download only             |      2,298 |  2,290 |            1,756 |                                               582 |
| Import only               |          9 |      9 |                5 |                                                 2 |
| Saved stream only         |        244 |    241 |               48 |                                                26 |
| Download and saved stream |         27 |     27 |               11 |                                                 1 |

The pre-fix projection has 1,820 triples and 611 singletons on 2,576 identified
recordings. The separate file inventory found 1,453 of 2,339 files with all three
values and one returned ISRC. Multiple candidates can share that code. The table
groups recordings, includes saved streams and allows ambiguous triples in the
fourth column. Neither count establishes correct identity. Even granting every
triple, the desktop reaches only 1,820/2,580 including unresolved copies.
Reconstructed pairs reach 18/225 with both triples and 0/225 with two singletons.
No new actual-use sessions or qualified matches were added.
