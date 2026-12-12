# Genre evidence pilot: results and next step (#2087)

The owner's report for spec #2079, from the run on 2026-12-11. It holds aggregate counts only.
The decisions and the inspection notes that name recordings stay in the pilot directory on the
machine that ran it (`fill-decisions.json`, `inspection.md`).

## The run

Rules `genre-pilot/3`, evidence rules `1`. Frozen sample SHA-256 prefix `6f81db49`, frozen from
the Library aggregate `c15a7f7a`; both hashed the same before and after. The one source used is
the Library label (`docs/research/genre-sources.md`), which nearly always traces back to one
origin, Deezer's album genre. Its rights are that origin's, unclear for a shared catalogue, so it
is used only as the kept baseline and as provisional evidence, and every decision records them.

The sample has 7,895 input copies. Today's identity is the rule Wave uses now to keep one entry
per song; the strict identity (#2085) is the one the fill step uses.

|                                       | Today's identity | Strict identity |
| ------------------------------------- | ---------------: | --------------: |
| Identified recordings                 |            7,489 |           7,484 |
| Unresolved identities                 |                0 |   5 (10 copies) |
| Identified recordings with a genre    |            5,740 |           5,736 |
| Identified recordings missing a genre |            1,749 |           1,748 |

Both rules group the copies the same way. The strict rule's only effect on this sample is to
leave 5 of those groups unresolved instead of calling each one recording: 4 hold copies of one
video ID whose titles disagree, and 1 has credits that don't settle the artist. One of the five has
no genre, so the strict rule has one gap fewer.

Among the 1,748 missing a genre:

| Outcome          |                                             Recordings |
| ---------------- | -----------------------------------------------------: |
| Newly confirmed  |                                                      0 |
| Provisional only |      602 (93 from the same album, 509 from the artist) |
| Conflicting      |                                                      0 |
| Still unknown    | 1,146 (no labelled recording by the same first artist) |

Newly confirmed share: 0 of 1,748. Nothing was applied, and no listener's label changed. Besides
the fill step's own check, all 5,736 labelled recordings were checked against their decisions by
hand.

## What was inspected

With no confirmed gains to inspect, the review looked at what the rules would suggest and where
they abstained. Every verdict is the reviewer's judgement, made offline and not a source: from
title, credit, album, length and version notes, plus knowledge of well-known recordings. The run was offline: no outside source
was consulted, and agreement with an existing tag isn't counted as accuracy.

| Sample                               | Size | Judged | Finding                                                                  |
| ------------------------------------ | ---: | -----: | ------------------------------------------------------------------------ |
| Provisional from the album           |   15 |     15 | 0 wrong, 2 doubtful (an album's broad label on a track of another style) |
| Provisional from the artist          |   20 |     14 | 6 wrong, all the same family problem                                     |
| Still unknown                        |   20 |     11 | all 20 abstentions right under the rules                                 |
| Merges across video ids              |   68 |     68 | 1 wrong merge                                                            |
| Same-id merges with differing titles |   16 |     16 | 0 wrong                                                                  |
| Recordings with several genres       |   14 |     14 | identity right in all                                                    |
| Unresolved identity groups           |    5 |      5 | all 5 are one recording each                                             |

### Identity errors

- **1 wrong merge.** A featured-artist version of a song, released as its own track on the same
  album, was merged with the plain version. The rule reads a "(feat. …)" note as credit, which was
  right in every other case checked. Both copies had the same label, so no genre and no gap
  changed.
- **6 recordings kept apart that are one.** The 5 unresolved groups: one copy's title adds a
  "Live" or a "From the soundtrack" note the other lacks, or a record label appears as a credited
  artist. And one gap outside them: a video upload whose title adds the artist's name and
  "(Official Audio)" is a labelled album track, so a labelled recording counts as a gap. A looser
  search found no other gap like it.
- **Not settled:** 3 pairs where a music-video upload runs 4 to 23 seconds longer than the album
  track (both sides labelled), and 1 featured-artist upload 2.4 seconds longer.

### Unacceptable genre labels

- **A family problem, 93 of 602 provisional suggestions.** Deezer files Brazilian funk under
  "Soul & Funk", and Core's family table reads "Soul & Funk" as R&B. Every provisional suggestion
  of "Soul & Funk" in the run is on a Brazilian funk or trap credit. The labelled recordings carry
  the same tags, so the Library already reads them this way; the pilot only repeats it.
- **Padded ties, 98 suggestions.** All labels share one origin, so every genre seen counts once and
  ties with the rest. 189 suggestions have more than one genre, and 98 of them include one backed by
  under a fifth of their source labels.

Nothing provisional is applied, so neither reached a listener.

### Abstentions

The 1,146 unknowns have no labelled recording by the same first artist in the sample. Two thirds
are singles (album title equal to the track title), about one in six are noise, sleep or focus
tracks, and many are lo-fi releases by small artists. Of the 20 sampled, the reviewer knew the genre of 5;
for each, the sample held no labelled recording by that artist, so abstaining was right.

## What could not be checked

- Any recording against an outside source: the run is offline, and the verdicts are the
  reviewer's.
- 6 of 35 provisional suggestions and 9 of 20 unknowns: artists the reviewer doesn't know.
- Which album edition a label came from: an album title doesn't say.
- Whether a label was typed by a listener or written by Fix Song: the rows don't record it.
- The 292 same-id merges whose titles agree: assumed to be the same audio, not inspected one by one.
- Whether a longer music-video upload is the album recording or another edit.
- The rule for copies without a video ID: the frozen sample has none, so only Core's tests cover
  it.
- Whether a label lent as evidence from another recording is a Deezer copy or another listener's
  hand-typed choice. Wave can't tell them apart, and the spec says a listener's own choice is
  never proof for anyone else. It does no harm in this run, since nothing confirms, but it will
  matter once a source that can confirm is added.

## Recommendation

The cleared sources can't confirm new genres, and the main remaining gap is evidence. Every label
traces to one album-level origin, so no amount of better matching or a larger sample turns a
suggestion into a confirmation: matching fixes would recover about 7 recordings and 1 gap, and a
larger sample adds more of the same single-origin claims. The next step is a source that states a
genre for an exact recording or edition, independent of Deezer, with rights that allow a shared
catalogue. None is cleared today, so the pilot should stop here until one is.

Before any provisional suggestion is shown to anyone, two fixes come first: read Deezer's "Soul &
Funk" on Brazilian funk credits as Brazilian funk, and when all labels share one origin, drop a
genre that only a small share of them carry instead of keeping every genre seen.
