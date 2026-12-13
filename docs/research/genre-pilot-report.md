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

## Replay with source names mapped (#2102)

`node scripts/genre-pilot/replay.ts` replays the recorded Apple (iTunes Search, Brazilian
storefront) and Deezer answers for the 1,748 gaps, offline, through Core's name mapping
(`sourceGenreLabels`) and `decideGenre`. Apple's matched track genre is a reliable recording claim;
Deezer's album genres and the Library labels lent as evidence share one origin and stay
provisional. When Apple matched several tracks, it claims only if their names share one family.
MusicBrainz, Discogs and the other open sources are left out, as the spec decided.

| Outcome     |  Gaps | In a Wave family |
| ----------- | ----: | ---------------: |
| Confirmed   | 1,164 |            1,164 |
| Provisional |   284 |              281 |
| Conflicting |     0 |                  |
| Unknown     |   300 |                  |

1,164 of the 1,748 gaps (66.6%) are confirmed in a Wave family, against 0 at the pilot's fill
step. Every confirmation comes from Apple, so no two confirming sources can disagree, and none
conflict.

Confirmed by family: Electronic 850, Rock 84, Pop 70, Hip-Hop 61, Brazilian Funk 17, Latin 13,
R&B 13, Soundtrack 13, Country 8, Samba & Pagode 8, Reggae 7, Sertanejo 6, Forró & Axé 4, Punk 4,
MPB 3, Folk 1, two families 2.

Provisional by family: Brazilian Funk 73, Pop 48, Hip-Hop 40, Rock 18, Pop and Rock 18,
Electronic 9, R&B 8, Reggae 6, other families and mixes of families 61, outside any family 3.

Brazilian funk: a name that is Brazilian funk outright ("Baile Funk", "Funk Carioca", "Funk
Mandelão") maps to it like any other name, so a strict Apple match with one confirms it. The
ambiguous names, Deezer "Soul & Funk" and Apple "Funk", are Brazilian funk only with a second
signal: the artist's lean in the Library (its genres or another of its songs), or another source
naming Brazilian funk outright. With only an MC or DJ credit they are a provisional hint, and with
neither they stay R&B. The counts above came from an earlier version of this rule; the current
counts are in "Brazilian funk names (review of #2100)" below.

Names that claim nothing (Brasileira, Música do mundo, Música asiática, Ligeira, Natal, New Age,
Relaxamento, Infantil) are dropped before deciding. Of the 300 unknowns, 221 have no Apple match
and 72 only a dropped Apple name (Brasileira 29, Ligeira 29, New Age 12, Relaxamento 2).

## Apple in the app (#2106)

The app now asks Apple itself, on each device: title and credit, then the title and first artist,
at most 18 requests a minute, pausing at once on a 403 or 429. The replay builds Apple's claims
with the same Core function the app uses (`appleGenreClaims`), and Apple and Deezer now share one
origin, so they never count as two votes. Rerun on 2026-12-12, the aggregate is unchanged: 1,164
confirmed, 284 provisional, 0 conflicting and 300 unknown of the 1,748 gaps, by the same families
as above. Apple was already the only confirming source, so sharing an origin with Deezer moved no
decision.

## Genre hints (#2108)

The replay then adds the genre hints, which stay provisional: the artist's genre (Apple's artist
primary genre and the majority genre of the Deezer artist's albums, recorded for 487 of the gaps
in the private source checks) and, for a cover, karaoke, mashup, piano or instrumental version,
the genre of the known song its title names with its artist. A known song is one with a Library
label or a confirmed replay decision.

| Outcome     | With hints | Without |
| ----------- | ---------: | ------: |
| Confirmed   |      1,164 |   1,164 |
| Provisional |        506 |     284 |
| Conflicting |          0 |       0 |
| Unknown     |         78 |     300 |

222 of the 300 gaps no source knew gain a hint: 206 from the artist and 16 from a derived work's
original. 31 of the gaps with a recorded artist genre are credited to an uploader or a channel, and
the guard gives them none. The recorded artist answers hold no catalogue titles, so the homonym
guard (the artist's catalogue must hold one of the listener's songs by that credit) runs only in
the app; the replay's artist hints are counted before it.

A hand check of 20 artist hints, spread over the decisions that rest on one: 17 right, 1 partly
right (an ambient noise track hinted Ambient and Pop) and 2 wrong (a noise track hinted Pop, and a
Brazilian funk and trap song hinted Latin). The first wrong one looks like a homonym the app's guard
is meant to catch. The 78 still unknown are mostly noise tracks whose artists no source knows, and
fan uploads whose credit is the uploader's.

## Matcher hand check (#2103)

A hand check of 40 matches from Core's recording matcher on the private sample: 25 sampled from
all matches and 15 from those the refined matcher newly makes. None is the wrong song. The old and
new matchers disagreed on 9 recordings, and the new one was right on all 9.

## Brazilian funk names (review of #2100)

The Brazilian funk rule is now the one in the #2102 section above. Compared with the rule the
replay first ran with: a name that is Brazilian funk outright confirms on a strict Apple match
without anything else; an MC or DJ credit is no longer a second signal, so with an ambiguous name
alone it gives only a hint; and "Brasileira" is no longer a funk name, so it claims nothing. In
the app, another source's answer for the same recording now counts as a second signal, as it
already did in the replay.

Rerun on 2026-12-12, of the 1,748 gaps:

| Outcome     | With hints | Without | First rule, with hints |
| ----------- | ---------: | ------: | ---------------------: |
| Confirmed   |      1,160 |   1,160 |                  1,164 |
| Provisional |        510 |     276 |                    506 |
| Conflicting |          0 |       0 |                      0 |
| Unknown     |         78 |     312 |                     78 |

1,160 of the 1,748 gaps (66.4%) are confirmed in a Wave family. Brazilian funk has 13 confirmed
and 127 provisional (17 and 144 under the first rule). The 4 confirmations lost rested on an MC
credit with Apple's "Brasileira", and stay provisional. 12 gaps whose only evidence was an MC
credit with "Brasileira" are unknown without the artist hints; with them, all 12 still get a hint.

Confirmed by family: Electronic 850, Rock 84, Pop 70, Hip-Hop 62, Brazilian Funk 13, Latin 13,
R&B 13, Soundtrack 13, Country 8, Samba & Pagode 8, Reggae 7, Sertanejo 7, Forró & Axé 4, Punk 4,
MPB 3, Folk 1.

Provisional by family: Pop 91, Brazilian Funk 89, Hip-Hop 68, Rock 44, Electronic 32, Hip-Hop and
Rock 22, Pop and Rock 19, Hip-Hop and Pop 16, Brazilian Funk and Hip-Hop 13, other families and
mixes of families 107, outside any family 9.
