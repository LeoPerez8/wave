# Library Health genre replay (#2567)

The revised chain covered **8 additional files** compared with #2562, a gain
of **0.31 percentage points**. Of the 170 initial gaps, 159 remained. This was
a dry run on 2,584 synchronized rows with live provider capture followed by offline replay. It did not update a file or
measure the success of writing a tag on a phone.

| Strategy              | Covered | Coverage | Gain from start (points) | Gaps | Added |
| --------------------- | ------: | -------: | -----------------------: | ---: | ----: |
| Starting tags         |   2,414 |   93.42% |                        0 |  170 |     0 |
| Deezer alone          |   2,416 |   93.50% |                     0.08 |  168 |     2 |
| Shipped chain (#2562) |   2,417 |   93.54% |                     0.12 |  167 |     3 |
| Revised chain         |   2,425 |   93.85% |                     0.43 |  159 |    11 |

The denominator includes files without a year. The Last.fm index was unchanged
by #2565 and filled zero gaps. The Apple and Deezer overlap was two in both
chains. Apple alone accounted for one additional file before and nine now.
Deezer had zero unique fills in either chain. The revised chain gained seven
from stricter bilingual identity checks on the original results and one from
release evidence resolving conflicting labels. **The extra search terms
added zero fills.** All 170 initial gaps used the same captured first responses for both strategies.

## Review of all eight additions

We checked the full credit and title, including guests and edition, local
album and duration against the selected result for each addition. We also
cross-checked two public metadata collections offline. No private search
terms were submitted for this independent review.

| Revised-only matches | Count | Identity evidence beyond the selected iTunes hit                                                                        |
| -------------------- | ----: | ----------------------------------------------------------------------------------------------------------------------- |
| Bilingual            |     5 | Melon release metadata and Spotify-derived matching credit, title and length                                            |
| Bilingual            |     1 | Melon credit including guest, original title and album                                                                  |
| Bilingual            |     1 | Spotify-derived credit, title and length. No second album confirmation                                                  |
| Conflicting editions |     1 | No external corroboration. Local title, credit, album, track, year and exact duration agreed with a single-disc release |

The seven bilingual matches were within 32 to 84 ms. We checked alternate
results including an instrumental and a remix and found no confirmed wrong
recording among the eight. Seven had outside support for the song identity.
One remains independently unverifiable. Counting only externally supported additions yields seven candidate fills above the shipped chain (0.27 percentage points). Neither a duration match nor an album
match proves an identical audio master.

**Sound classification remains unverified for all eight.** The six matching
Melon entries describe four dance and two rap/hip-hop songs. Apple grouped all
seven bilingual additions as K-Pop. These labels describe different dimensions
and do not establish finer-grained accuracy. The release decision resolved a
store disagreement, with no independent evidence for the precise style.
Regression tests reject a mismatched edition, guest or group and keep a
conflict unresolved in the absence of adequate release evidence.

## Replacements and quality

Of 2,414 existing tags, 1,775 stayed unchanged (including 19 identical
Last.fm labels). Both chains proposed the same **639 replacements** or
**24.73% of the Library**. A replacement is not a measured quality gain.

| Mutually exclusive change                               | Proposed | Reviewed | Outside song matches | Same album too | Deezer in proposed family |
| ------------------------------------------------------- | -------: | -------: | -------------------: | -------------: | ------------------------: |
| Equivalent spelling, translation or taxonomy            |       24 |        8 |                    8 |              5 |                         8 |
| Broad family to more specific label within that family  |      119 |        8 |                    8 |              6 |                         8 |
| Different recognized Wave families                      |      379 |        8 |                    6 |              1 |                         0 |
| Other, including unknown labels and same-family changes |      117 |        8 |                    8 |              4 |                         6 |

The replay ignores case and repeated whitespace for unchanged labels. It then
folds punctuation, the Portuguese alternative label and the combined rap and
hip-hop label. A narrower tag requires the old tag to name its Wave family and
the new one to name a different tag within that family. Family changes include
plausible refinements as well as disagreements. No direction of improvement is
assumed for these.

We reviewed eight rows per stratum, selecting the midpoint of each of eight
equal intervals in snapshot order (zero-based floor of (j + 0.5) times the
stratum size divided by eight). The sample is deliberately balanced and cannot
estimate population accuracy. Of 32 changes, 30 had outside credit, title and
duration support and 16 also matched an album. Two lacked independent song
confirmation. No confirmed identity error was observed. The Last.fm snapshot
has no duration, so the actual edition behind its label remains uncertain.

We joined earlier Deezer results by unique exact artist, title, album and
duration. Of 32 proposals, 22 agreed with the Deezer family, nine disagreed
and one lacked evidence. Seven of eight cross-family proposals had a Deezer
label supporting the previous family, with one unverified. No sampled proposal
had an exact new label confirmed by Deezer. A store can itself be the source of
the old tag. There were no independently adjudicated sound errors and all 32
exact style judgments remain unverifiable. Keep this disagreement visible in
evaluation before expanding automatic replacements.

## Requests and timing

We ran two timed captures on the same 170 initial gaps, one per provider.
Both ran on the desktop host in overlapping wall time. Apple received the
ordinary BR song query first and distinct alternatives only after no results
or a recording identity miss. Request starts were spaced at least 3.4 seconds
apart, below the 18/minute cap. The Deezer pass used one shared lookup client
and the Health search plus its fallback for missing genres, including deeper
requests for album and credit details. Its starts were at least 400 ms apart.
Each pass stopped on refusal. No files on the phone were changed.

| Measured capture | Requests | Elapsed | Refusals | Other failed requests |
| ---------------- | -------: | ------: | -------: | --------------------: |
| Apple BR         |      215 | 732.0 s |        0 |                     0 |
| Deezer           |      387 | 157.8 s |        0 |                     0 |

Each capture ran once. The replay shared the same first iTunes answer for
both chains and reused the same Deezer observations for each recording.
The shipped decision used the original lookup with no track or disc position
and the original matcher. The revised decision used verified bilingual
translations and release position where available. The chains below model
genre-only requests. Other missing fields can still trigger Deezer.

| Strategy     | Apple requests | Deezer requests | Total | Observed refusals | Sum of observed request times | Projected serial elapsed |
| ------------ | -------------: | --------------: | ----: | ----------------: | ----------------------------: | -----------------------: |
| Deezer alone |              0 |             387 |   387 |                 0 |                       102.9 s |                  154.8 s |
| Shipped      |            170 |             379 |   549 |                 0 |                       107.3 s |                  575.3 s |
| Revised      |            215 |             361 |   576 |                 0 |                       104.2 s |                  728.3 s |

For each strategy, select the attempted Apple calls in order and the Deezer
calls only for rows left unresolved. Sum each selected call's measured time
from start to parsed response for active time. To project serial elapsed,
process rows in input order, starting each selected call at the later of the
previous completion and that host's next permitted start, then add its
measured duration. Counts are subsets of the capture. They assume unchanged
cache behavior when skipping rows. The model excludes file I/O, UI work,
background traffic, and other tag lookups. Device and end-to-end timings
remain unmeasured.

The 45 extra Apple calls produced zero additional fills. The observed
gain came from better verification on first responses. Reconsider the cost
of retries independently from the matching changes.

## Reproducing privately

The shared genre decision (#2812) replaced this chain, and the replay went with it (#2805).
Check out 0e14325f9 to run it: the script and the functions named below are there.

Run the following with WAVE_GENRE_PILOT_DIR pointing to a private capture
directory outside Git. The command reads only local files and prints totals.
The tests use synthetic fixtures.

```sh
node --test scripts/genre-pilot/healthCoverage.test.ts
node scripts/genre-pilot/healthCoverage.ts
```

- current.json and positions2564.json are arrays in identical order with
  title, artist, album, durationMs, year and genre. Only the latter adds
  trackNumber and discNumber. The replay checks all six shared fields.
- Each NDJSON record uses the zero-based snapshot index i. run2562.ndjson
  contains local and apple labels or null per file. deezer2562.ndjson
  contains genre or null per initial gap.
- pilot2563-private.ndjson contains n (zero-based distinct attempt) and
  tracks as parsed Apple search tracks including release fields. Capture all
  gaps in snapshot order, using healthAppleSearchQueries and the retry
  predicate in healthAppleGenreDecision's caller. Leave pilot2564-private.ndjson
  empty so that no historical edition capture overrides these results.
  Compute the baseline apple field for each gap with healthAppleGenreDecision
  on the first parsed tracks, using songLookup without position and the
  default matcher. The replay consumed 170 rows with zero missing observations.
  Use the unchanged local decisions from #2562.
- For timing, separately log each HTTP request's row index, host, start time
  and elapsed milliseconds, HTTP status and Deezer error code. Stop on
  HTTP 403 or 429 or Deezer code 4. Record only the genre from each Deezer
  result for the replay. No network requests are made by the replay command.
- For the manual review use the pinned
  [Melon monthly chart metadata](https://github.com/EX3exp/Kpop-lyric-datasets/tree/a7d141f5431fffb61c52c8ec1e48553975fa6350)
  and [Spotify-derived audio feature metadata](https://huggingface.co/datasets/P-Arpan/Mood_Based_Music_Search)
  (Spotify_Audio_features.parquet SHA-256
  72e396fb643d76dd2731f8c4e12b96d2b2e4baf919d218f8cb54fb611ca80b2f).
  Compare full title and credit ignoring case and surrounding whitespace,
  allowing the verified bilingual names on the additions. Require Spotify
  duration within three seconds and count same-name albums separately.
  For Melon compare original-script credit, title and album, including guests.
  Neither collection guarantees independent upstream audio data.
