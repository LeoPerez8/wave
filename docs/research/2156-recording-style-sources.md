# Recording-level style source audit (#2156)

Reviewed 2026-12-13. This audit distinguishes a label on one recording from a hint about its
album or artist. No new provider requests or importer were run. The private owner sample and its
answer key are under `~/.wave/genre-pilot/2156/`; neither contains data in the repository.

## Result

No reviewed, permitted external source currently supplies reusable, recording-level specific
styles for Wave's shared profile. Existing local genre tags can name specific styles directly,
but their author, edition, and upstream source are usually unknown. Apple can support a coarse
track-level family after strict identity matching, not substyles. Model outputs are useful audit
candidates, not independent labels or an approved product source.

The Core seam `decideStyleEvidence` now accepts claims with source, origin, version, rights,
scope, original label, and confidence. Only supported exact-recording claims rank; album and artist
claims stay visible as hints. Alias labels for one Wave style are retained together. Equal top
confidence for distinct styles has no primary. A listener choice wins; an explicit clear blocks
catalog claims. Unsupported broad labels remain preserved as hints and never create a specific
style.

## Sources evaluated

| Source                           | What it can establish                                                                                                                   | Rights and disposition                                                                                                                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local file genre tags            | A specific label directly attached to the local file; exact audio scope is plausible, but tagger and provenance are unknown.            | Owner-authorized local audit only. Existing synced genre values lose all but the first tag and do not record who wrote them. Not independent evidence for another listener.                                |
| Apple iTunes Search              | One `primaryGenreName` on a strictly matched song result, generally a broad family.                                                     | Existing Wave conditions permit only device-local cached metadata; no evidence of multi-style coverage. Not a substyle source.                                                                             |
| Deezer                           | Broad genre attached to a matched album; artist endpoints are artist-level.                                                             | Terms prohibit making a separate database and limit use to non-commercial purposes. Excluded from reusable style evidence.                                                                                 |
| MusicBrainz core                 | CC0 recording/release identity and release tracklists; core data does not carry style assignments.                                      | Cleared for identity only; no style evidence.                                                                                                                                                              |
| MusicBrainz tags                 | Community tags may be attached to recordings or releases, depending on the tagged entity.                                               | Supplementary data is CC BY-NC-SA 3.0, so commercial redistribution is not cleared. Excluded.                                                                                                              |
| Discogs                          | Community Genre/Style fields describe a release edition; they do not establish that each track on it has that style.                    | API mixes CC0 and Restricted Data; Restricted Data cannot be transferred or used commercially, and stored content is time-limited. A per-field rights-safe workflow is not established. Excluded.          |
| Beatport                         | Its catalog contains track-oriented genre metadata for its dance-music domain; no coverage is measured here.                            | API access requires approval; API content cannot be used in a product or commercially without express permission, and terms prohibit metadata text/data mining for AI. Excluded pending written clearance. |
| Last.fm                          | Community tags can be attached to tracks but are user-generated folksonomy, not an editorial style verdict.                             | API terms require contact before commercial or research use; no redistribution clearance was found. Excluded.                                                                                              |
| Spotify                          | The reviewed developer API does not offer reliable per-track style claims; artist genres are artist hints.                              | Developer terms restrict scraping, AI use, and transfer of Spotify content. Excluded.                                                                                                                      |
| Discogs-EffNet model             | Predicts a named style from local audio; model output is an estimate for that file, not an external source claim or human ground truth. | Model is CC BY-NC-SA 4.0; distribution/use in Wave is not cleared. Local research only. No audio was uploaded.                                                                                             |
| Similarity, co-listening, radios | Reports resemblance or listening association, not a style assignment.                                                                   | Cannot confirm style by itself. Excluded as direct evidence.                                                                                                                                               |

Terms reviewed: [Discogs API Terms](https://support.discogs.com/hc/en-us/articles/360009334593-API-Terms-of-Use),
[Discogs style guidelines](https://support.discogs.com/hc/en-us/articles/360005055213-Database-Guidelines-9-Genres-Styles),
[Beatport API Terms](https://support.beatport.com/hc/en-us/articles/4414997837716-Terms-and-Conditions),
[MusicBrainz Data License](https://musicbrainz.org/doc/About/Data_License),
[Apple Search API](https://performance-partners.apple.com/search-api),
[Last.fm API](https://www.last.fm/api), and [Essentia licensing](https://essentia.upf.edu/licensing_information.html).
Reviewed 2026-12-13; terms and API access can change.

## Coverage observed

The frozen Wave Library aggregate has 7,895 copies, 7,484 identified recordings, and 6,900
eligible for the existing specific-style comparison. Existing labels support a specific style on 46 recordings using the first tag and
on 76 recordings using all tags (30 more recordings); no recording has multiple distinct
supported styles in this frozen sample. These are coverage of existing tag labels, not validated
accuracy or independent source coverage. Origin and explicit-clear state are missing in the
aggregate, so exact listener edits and cleared values cannot be counted.

The local audio pilot analyzed 120 of 2,339 authorized files, with 24 artist-held-out evaluation
recordings. No tag provided an unambiguous reference for model accuracy.
Human reference judgments remain unavailable. The local audition sample covers those 24 held-out recordings across the model's
predicted style strata, with the local audio paths in its private key. The blinded sheet and key
were frozen locally; no agent listened and no votes were collected.

## Limits and next source gap

The 76 existing specific-style labels are the only observed Library style coverage; no reviewed
external provider increased that number with rights-cleared direct claims. A future source must
identify a specific recording/version, expose styles at that scope, preserve a data version and
provenance, and permit the intended commercial use and retention. Any broad genre family remains
a family, never an inferred substyle. No private recording names, paths, labels, or model output
are published in this report.

## Private listening on Windows

Run `python -B scripts/research/style_audit.py` in an interactive terminal with FFmpeg on PATH.
The tool checks the compact JSON fingerprint and the held-out identities in the private folder.
It plays 30 seconds starting at second 15 in memory. Press **p** to hear the excerpt before
seeing candidate styles in shuffled order. Select every defensible style by number, separated
by commas. Use **none** for no correct label, **skip** for uncertainty, or **q** to pause.
The private SQLite file saves completed judgments. Resume with the same command.

Only the complete ballot shows primary and extra results, abstentions and the proportion with
any defensible label, with descriptive Wilson intervals by source and primary style. Skips stay
in the denominator. The listener sees candidate labels after hearing the excerpt but does not
see scores, model rank or track paths. This single-source pilot cannot qualify unrelated
catalog labels, demonstrate Library coverage or grant distribution rights. No agent plays
audio or votes. Run `python -B scripts/research/test_style_audit.py` for silent fixtures.
