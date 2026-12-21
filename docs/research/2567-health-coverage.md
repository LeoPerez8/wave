# Library Health genre replay (#2567)

The revised chain covered **8 additional files** compared with #2562, a gain
of **0.31 percentage points**. Of the 170 initial gaps, 159 remained. This was
an offline dry run on 2,584 synchronized rows. It did not update a file or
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
added zero fills.** A re-query can change the catalogue results, so this is
a comparison of recorded outcomes rather than a controlled live A/B test.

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
One remains independently unverifiable. Neither a duration match nor an album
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

The baseline made 170 Apple requests with zero reported errors. Capturing
the bilingual experiment made 112 successful Apple requests for 59 rows in
379.9 seconds with no refusals. One separate release query succeeded. Of the
112 responses the revised policy consumed 104 including 59 first attempts.
The remaining eight were unnecessary after a terminal decision.
With one original attempt per gap this projects **215 Apple requests**, up
45 (26.47%). At 18 per minute, the 45 extra slots cost about 150 seconds
when rate-limited. This incremental cost produced no recovered songs in this
sample. Consider retaining the matching improvements independently of retries.

The standalone Deezer capture logged 393 requests for 170 gaps and no failed
jobs. Its client retried some HTTP failures internally without preserving
refusal counts. The unchanged fallback would receive 167 songs before and
159 now for genre alone. Per-song request timings and full-chain elapsed
times were not recorded, so a net wall-clock change is unknown. Other missing
fields may independently require Deezer.

## Reproducing privately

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
  tracks as parsed Apple search tracks. pilot2564-private.ndjson contains
  tracks as minimized raw iTunes rows including release fields. The latter
  takes priority for the first query. Only 60 gaps had replayable results.
  The other 110 kept their recorded baseline outcome. Uncaptured results
  might match different aliases or editions. The source index did not
  change, so the dry run reuses recorded local decisions.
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
