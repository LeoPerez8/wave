# Recording resolver audit (#2154)

The Core resolver is deliberately conservative and is not enabled as a lookup path. It accepts a
unique candidate only when title, artist, duration and edition agree. A valid shared ISRC or
MusicBrainz recording ID records the evidence basis, but cannot override conflicting metadata.
Video IDs are never treated as recording IDs. Ties and incompatible candidates remain unknown.

## Held-out local check

On 2026-12-13, the resolver was exercised against the authorized local frozen genre-pilot sample
(`~/.wave/genre-pilot/frozen-sample.json`, 7,895 rows). Video ID was held out from matching and
used only as the comparison label: rows sharing a video ID were treated as positive pairs. The
candidate catalogue contained one representative per distinct video ID, including hard competing
titles and credits. The query copies were not inserted as candidates.

| Measure                                  |                 Result |
| ---------------------------------------- | ---------------------: |
| Frozen sample rows                       |                  7,895 |
| Distinct video IDs                       |                  7,558 |
| Held-out copies with a repeated video ID |                    337 |
| Correct accepted matches                 |                    330 |
| Accepted matches to a different video ID |                      0 |
| Abstentions                              | 7 (all candidate ties) |
| Precision among accepted held-out pairs  |         100% (330/330) |
| Recall among these repeated-ID copies    |        97.9% (330/337) |

This supports the resolver on this narrow repeated-video cohort only. It does not establish
precision on recordings without a video ID, provider search results, single-copy songs, or any
whole-Library estimate. A video ID can also describe a particular upload, so this check is not
independent human verification of audio. The 95% delivery bar is not claimed for the general
metadata path, and that path remains disabled pending an independent, representative audit.

## Behavioral checks

Core tests also exercise version conflicts, duration tolerance, ties, invalid candidate sets,
ISRC and MusicBrainz evidence, conflicting IDs, and the rule that a video ID is not an ISRC.
Those synthetic tests are not part of the real-data precision result above.
