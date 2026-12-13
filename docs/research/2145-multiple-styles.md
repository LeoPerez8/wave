# Multiple styles from Library to radio (#2145)

This replay uses the frozen inputs for #2143 and the Core taxonomy in this branch. It is an
offline coverage comparison, not an accuracy estimate or a listening study. Per-recording inputs
and decisions remain in the private pilot directory; no song identifiers or details are stored
here.

## Coverage

| Measure                                               |        Result |
| ----------------------------------------------------- | ------------: |
| Input copies                                          |         7,895 |
| Identified recordings                                 |         7,484 |
| Unresolved groups                                     | 5 (10 copies) |
| Recordings eligible for style comparison              |         6,900 |
| #2143 first-style baseline, distinct from family      |            46 |
| All supported styles, distinct from family            |            74 |
| Increment over first-style baseline                   |            28 |
| Eligible recordings with more than one distinct style |             0 |

The approved estimate for preserving ten additional explicit labels was 76 recordings. This replay
measures 74, two fewer. Although 14 recordings have multiple genre labels, none has more than one
distinct supported style in this frozen sample. Multi-style retention is covered by synthetic
Core and client regression cases, not demonstrated by this sample.

The classification replay totals are 1,164 confirmed, 506 provisional, 0 conflicting and 78
unknown among 1,748 baseline gaps. The 5 unresolved identity groups have no replay decision.
Pending and cleared fields are not recorded by these frozen inputs. Totals reproduced identically.

There is no separately authorized recorded radio sample, so real radio pair coverage, transition
comparisons and replayed ordering remain unavailable. The first-page reconstruction from #2143
contains 225 recommendations and 225 transitions, with family coverage on 50 transitions and no
distinct styles on both sides of any transition. It is a catalog reconstruction, not an observed
listening session. No blind listener judgments were collected.

## Scope and limits

House, Pagode and Forró retain explicit styles. Broad labels stay at family level, and combined
labels such as Samba/Pagode and Axé/Forró are not split into separate style claims. Ambiente stays
at family level pending the separate listening audit, including borderline examples. No listener
judgment was inferred. The style profile is derived locally from existing genres, shared by a
recording's Library and stream copies, and is not written to audio files, surfaced as a label, or
used for Stats or queue ordering.

## Core API for #2147

`songStyles({ genre, genres })` returns every supported explicit style key in tag order, with
duplicates removed. `MagicSong.styles` carries those keys for Library and streamed candidates;
the existing scalar `MagicSong.style` keeps its prior mapping. This ticket does not consume
`styles` to reorder recommendations.
