# Genre evidence pilot

The offline command for spec #2079. It reads and writes only in the pilot directory,
`WAVE_GENRE_PILOT_DIR` (default `~/.wave/genre-pilot`), never in the repository, and makes no
network call. The private inputs and results stay on that machine.

## Baseline (#2082)

```sh
node scripts/genre-pilot/baseline.ts
```

The first run freezes `library.json` (the authorized Library aggregate, read only) into
`frozen-sample.json`. It keeps each copy's video id, title, credit, album, length and genre
tag. It drops the aggregate's occurrence count, which only chose the sample, and records the
source's SHA-256. Later runs reuse the frozen file. To freeze again, delete it.

Each run writes `baseline-report.md` and `baseline-report.json`. They name the rules version
(`GENRE_PILOT_RULES_VERSION` in Core) and the frozen file's SHA-256, and count separately the
input copies, the distinct identified recordings, the unresolved identities and the identified
recordings missing a genre. The JSON also lists each recording's copies (indexes into the
frozen rows) and genres. The same frozen file always gives the same reports.

The decisions are Core's (`packages/core/src/genrePilot.ts`), and genres are read as the
Library reads a tag. Recordings come from the pilot's strict identity (#2085), whose rules are
in the doc comment of `packages/core/src/strictRecordingIdentity.ts`. The reports also give the
counts under today's identity, the rule that keeps one entry per song in a playlist
(`currentRecordingIdentity`, `todayIdentityTotals` in the JSON), so the strict rule's effect
shows. Only the strict identity feeds the fill step.

Copies the rule can't settle stay unresolved and aren't counted as recordings. The Markdown
report lists each unresolved group with its reasons and copies, which can name titles, so it
stays in the pilot directory. Identified recordings with several genres are counted apart: that
isn't an identity question. Rules `genre-pilot/2` and `/3` read the same frozen file as
`genre-pilot/1`, whose `frozenWith` names the rules it was frozen under.

## Fill (#2086)

```sh
node scripts/genre-pilot/fill.ts
```

Run the baseline first: this step reads `frozen-sample.json` and never freezes. It applies Core's
evidence rules (`decideGenre`) to every identified recording, through `genrePilotFill`
(`packages/core/src/genrePilotFill.ts`), with only the sources `sources.ts` marks `used`. Today
that is the Library label alone.

A recording that has a label keeps it: that is the listener's own choice. For one without, the
labels on other identified recordings are its evidence. A label on the same album title by the
same first artist is an album claim, and a label by that artist on another album is an artist
claim. Every label is traced to one origin (`deezer-album`, per the source review), and an album
title doesn't say which edition, so the claims carry none. Each claim carries the label's rights
from `sources.ts`, its origin's, which is why the label serves only as the baseline and as
provisional evidence. However many recordings repeat a
genre, they count once and stay provisional. Only a confirmed decision would be applied.
Unresolved copies get no decision and lend no evidence.

Each run writes, in the pilot directory:

- `fill-decisions.json`: one decision per identified recording with its copies, its genres
  before and after, the outcome, the reason, the evidence used (source, origin, version, rights and scope) and the
  recordings it came from.
  It names titles, so it stays on this machine.
- `fill-report.md` and `fill-report.json`: among the identified recordings missing a genre at
  baseline, the newly confirmed, provisional only, conflicting and still unknown counts (they
  add up to the baseline count), the confirmed share with its denominator, and the counts by
  reason. It also checks that no labelled recording's genre changed, that no gap got a genre
  without a confirmed decision, and that the frozen sample and `library.json` hash the same
  before and after. The command exits 1 if any check fails.

The same frozen file always gives the same three files.

## Replay (#2102)

```sh
node scripts/genre-pilot/replay.ts
```

Run the baseline and the fill step first. This step replays the recorded Apple and Deezer answers
for the gaps (`apple-check/results.json`, `deezer-check/results.json`, written by the private
checks) through Core's name mapping (`sourceGenreLabels` in
`packages/core/src/genreSourceNames.ts`) and `decideGenre`, with no network call. Apple's matched
track genre is a reliable recording claim, built by the app's own `appleGenreClaims`. Deezer's
album genres, Apple's genre and the Library labels the fill step lent are one origin
(`DISTRIBUTOR_GENRE_ORIGIN`), so they never add up; only Apple's confirms. A funk name's Brazilian funk signals are the
credit, the artist's other recordings in the sample and the other source's names.

Each run writes, in the pilot directory, `replay-decisions.json` (one decision per gap with the
names each source gave; it names songs, so it stays there), `replay-report.json` and
`replay-report.md`: the confirmed, provisional, conflicting and unknown counts, how many are in a
Wave family (`GENRE_FAMILIES`), and the families. The command exits 1 if an input changed during
the run.

It then adds the genre hints (#2108, `packages/core/src/genreHints.ts`): the artists' genres
recorded in `more-sources/analysis.json` (when present) and derived works' original songs, both
provisional. The reports count the outcomes with and without them and how many gaps gain a hint,
and `hints-check.md` lists 20 artist hints for a hand check. The recorded artist answers hold no
catalogue titles, so the homonym guard isn't replayed.

## Results (#2087)

The owner's report on this run, with the inspection findings and the recommendation, is
`docs/research/genre-pilot-report.md`. The inspection notes that name recordings stay in the pilot
directory as `inspection.md`.

## Usable evidence in radio queues (#2143)

```sh
node scripts/genre-pilot/measure-usable-evidence.ts
```

This reads the frozen sample, baseline, fill and replay outputs. It reports the processed copy and
recording inventory; confirmed, provisional, conflicting and unknown replay outcomes; family and
distinct-style coverage by evidence origin; provisional hints; and cached sound features by origin.
Pending and cleared states are reported as unavailable when the frozen inputs do not record them.
The style comparison follows #2142: only direct or confirmed rows are eligible, and a recording is
distinct when its first Core style key is not a standard family key.

An authorized real radio sample is optional. Supply a separate file as `radio-batches.json` in this
private directory, or set `WAVE_RADIO_SAMPLE` to its path. The input must declare
`{"kind":"recorded-radio-sample","authorized":true,"synthetic":false}` and contain
`sessions`, each with ordered `batches`, each with ordered `songs`. A song has a local-only
`recording` key, evidence entries (`origin`, optional `family`, `style`, and `provisional`), and
optional sound `features` keyed by origin. Session boundaries do not produce a pair; adjacent songs
across batches in the same session do. Reports contain aggregates; the optional
`radio-baseline-orders.json` keeps recording keys local beside the other private pilot data.

The existing `queue.json` is a synthetic simulation summary and is deliberately not read as a real
radio sample. With no authorized radio sample, pair coverage and baseline orders are reported as
unavailable. The report and all inputs remain outside the repository. Repeated runs check that the
same frozen inputs reproduce the same totals and orders.

### Replaying the frozen radio pages

Set `WAVE_REPLAY_CAPTURE=1` instead of supplying a sessions file to replay the private catalog
study's first pages. Under `open-check/queue-eval`, each `poolNNN.json` named by
`frozen-inputs.json` must match its SHA-256. Each page has a seed and an ordered page of tracks.
Join video IDs only to identified frozen recordings. An unmatched video keeps its own key with
unknown evidence. Optional `dj-features.json` holds a `features` list keyed by numeric recording
index and origin, with energy, valence, acousticness and mode.

Rebuild each first batch twice using Core's streamed ranking and batch completion at step 3 for
faithfulness and popularity, excluding the seed and videos. Each seed starts an independent
session. No personal taste, prior signals or inferred continuations are added. Family and style
comparisons use the common Wave taxonomy across sources. Sound features require a shared origin.
The evidence describes what the frozen inventory could supply, including styles a streamed
candidate may lose during ranking.

On 13 December 2026, 25 hash-verified pages (1,250 candidate positions) gave 25 seeds and 225
recommendations. Of 225 adjacent pairs including the seed transitions, 50 had a recognized family
on both sides and none had distinct styles on both sides. No pair had provisional hints on both
sides. These are reconstructed batches, not observed listening sessions. Repeated baseline replay
produced identical orders.
The capture contains no append boundaries or DJ feature cache, so those measurements remain
unavailable. The synthetic tests cover append boundaries independently.

The measurement also compares the Core-ranked baseline with Core's `magicQueueTransitionOrder`
using distinct styles only, cached DJ features only, and both. All variants use identical held-out
sessions and candidate membership. The score gap and minimum improvement are frozen at 0.05.
Aggregate reports include changed share, displacement, comparable-edge jumps, artist repeats,
constraint violations and measured ordering time. Artist groups remain together in the held-out
sample; calibration is reported unavailable when no calibration sessions exist. Synthetic tests
cover randomized blind A/B order, preference and seed-fit scoring, ties, abstentions and the
40-comparison gate. The run records no listening votes. Fewer than 40 changed transitions keeps
rollout off; reports and any blind plan stay in the private pilot directory.

### Frozen transition comparison (#2147)

The 25 first pages above all went to evaluation. No separate development sessions were available,
so the thresholds were fixed before replay, without fitting on those pages. Neither adjacent styles
nor cached DJ features were available in pairs. All four orders matched on all 225 edges. Each
had 26 adjacent artist repetitions, zero displacement and zero invariant violations. No eligible
A/B comparison could be heard. The result is inconclusive. Keep the experiment disabled.

The timer covers only ordering the already selected recommendations. Device first-play latency
and the cost of a batch append cannot be inferred from first pages. The report counts a changed
edge if either endpoint differs. An origin called `joint-support` means the stored decision lacks
per-label attribution across its contributors.

Keep the administrator's `transition-listening-plan.json` separate from `transition-ballot.json`.
Freeze both before listening and save responses separately from generated files. A ballot's A
means the first option heard and B the second. Join responses by comparison ID to the private key
for scoring. Count incomplete responses as abstentions. Require 40 complete comparisons, at least
26 smoothness wins, no more seed-fit losses than wins, and no invariant violations.

The private `ambiente-audit.json` holds indices for a separate review of Ambiente, sampled evenly
through each group of standalone and combined labels, up to 20 per group. Compare musical ambient,
environmental recordings and borderline cases by ear before considering any mapping. No listening
judgments were collected in this run.

## Whole-Library profile baseline (#2152)

```sh
node scripts/genre-pilot/measure-library-baseline.ts
```

Run it before new feature or style lookups, so later runs have a baseline to compare with. It reads
two kinds of input, read only, and writes `library-profile-baseline.json` and `.md` in the pilot
directory. Both hold aggregates only: no title, path or recording key.

- The frozen cohort: `frozen-sample.json`, with the confirmed styles in `replay-decisions.json`
  and an optional `dj-features.json`. The command measures it twice and exits 1 unless both runs
  give the same baseline, or if an input changed during the run.
- Each device's Library now: the Desktop database (`%APPDATA%/Wave/wave.db`, or
  `WAVE_DESKTOP_DB`) and its download journal (`kotlin/download-jobs-v1` beside it, or
  `WAVE_DESKTOP_JOURNAL`), and a copy of a phone's database the owner supplies as `WAVE_PHONE_DB`
  (`WAVE_PHONE_JOURNAL` for its journal). The database is read in one transaction. A device
  without a database is reported unavailable, and each device is compared with the frozen
  cohort: recordings in both, new, gone and unresolved.

Copies are grouped by Core's strict identity (`strictRecordingIdentity`), so one recording
counts once however many copies it has, and a live, remix or edit title stays a recording of its
own (`library-baseline.ts`). A file the download journal names is a download, a file it doesn't
name an import, and a Track without a file on the device a saved stream. Without a journal a
file's source is `file`, and the frozen aggregate keeps no source at all (`unknown`). Each source
gives its copies, recordings and unresolved groups, and the overlaps give recordings by the exact
set of sources they come from.

The complete profile is energy, acousticness and valence together. Its lower bound counts every
unresolved copy as a recording without one; its upper bound counts each unresolved copy, and
each recording the cache could still fill, as one with one. All ten fields are counted by state:
available, miss (a cached lookup without the field), pending and cleared (explicit states only),
unknown (the cache holds nothing about the recording) and unavailable (the device has no feature
cache). The phone uses `dj_library_mood_features` for the current file ISRC and `dj_mood_features`
for the current video ID. A video hit takes precedence over a file hit. Styles are specific styles
(Core's `songStyles`, families aside) from the recording's own tag or a confirmed recording-level
decision, counted by origin; never from the artist or album.

On 13 December 2026 the frozen cohort (7,895 copies, 7,484 identified recordings, 5 unresolved
groups of 10 copies) reproduced on the second run. It had no feature cache, so all ten fields were
unavailable: complete profiles 0, bounds 0.0% to 100.0%. 76 recordings (1.0%) had a supported
specific style, 51 from `deezer-album` decisions and 25 from tags. The Desktop Library had 2,583
copies: 2,575 identified recordings and 1 unresolved group of 2 copies. Of those, 2,329 copies were
downloads (2,325 recordings), 10 imports (9) and 244 saved streams (244); 3 recordings were both a
download and a saved stream. It has no feature cache either, and 3 recordings (0.1%) had a
specific style from their tag. 2,333 of its recordings were in the frozen cohort, 239 were new and
5,151 of the cohort's were not on this computer. No phone database was supplied.

### Comparing frozen starts with the wider selection (#2164)

This desktop-only experiment reuses the 50 signed-out development starts and the private
evidence from #2219. No ordinary use, evaluation starts, simulated data, app changes or ballot.
Keep a byte-for-byte copy of the original `%APPDATA%/Wave/queue-captures/development.jsonl`
as `~/.wave/genre-pilot/2159-direct/frozen-50.jsonl` before collecting evidence. Never replace
it with a different sample to make replay pass. The development file must still equal that copy.

From the repository root, with the original private research files and desktop database available,
run the following. Only the second command makes network requests. It sends candidate track
metadata and recording codes to ReccoBeats. Use it only with authorization. Resume with the same
command if the request budget runs out and wait for collection to complete before comparing.

```sh
node scripts/genre-pilot/measure-profile-reach.ts --radio
python -B scripts/research/stream_search.py --online --all-candidates --max-requests 1000
python -B scripts/research/stable_local.py
node scripts/genre-pilot/measure-profile-reach.ts --compare-radio
```

The first command replays the prior evidence. The collector pins the SHA-256 of the parsed
starts (Python JSON with sorted keys) in `2159-direct/all-candidates/development.sha256`.
It expands a copy of the earlier lookup files, keeping those earlier inputs intact.
The last command prints aggregates and writes private `2159-direct/comparison.json` with
orders and per-position results. The strict study requires the capture to identify each video.
The separate exploratory run also accepts Library file IDs whose video binding, metadata and
file attributes agree in the pre-capture snapshot and current database. These observations cannot
prove that a recording was unchanged between the two reads. All estimated matches are provisional.

Each study uses one set of profiles for the original accepted batch, the adjacent-swap control
and the wider selector. The selector can keep the adjacent order in its search. Every original
order must reproduce. A transition contributes to the jump comparison only where all three
orders have the same two or more sound fields in common across both endpoints. We use Core's
energy, valence and acousticness distance, including the seed-to-first edge. Seed drift uses the
same matching rule from the seed to each position, weighted by reciprocal position. Additional
coverage is counted separately. Output includes both consecutive groups of 25.

The frozen ranking has no separate taste field. Its residual over the radio position score is consistent
with compatibility penalties alone. Both comparisons leave the taste term out. With permission
to use local history, add `--with-history` to the last command for a separate exploratory run.
It freezes Core's song-only taste profile once before the first capture from completed plays,
early skips and active favorites in the earlier snapshot. It joins on video ID, ignores artist
and genre effects, and supplies no downloads or dislikes. Unknown songs get neutral weight
(0.5 on the normalized log scale). Selected coverage and scores include all nine positions per
start. No play events or individual preference scores are written to the report.

Availability is assumed for ranked candidates. Distinct artist counts measure variety.
Times cover the adjacent replay, the additional selection and their sum in memory. No first-play or append performance, listening preference or held-out improvement
can be inferred from these starts.

## Genre coverage and accuracy replay (#2806)

```sh
node scripts/genre-pilot/measure-genre-replay.ts
```

This runs the working tree's own classifier (`createGenreClassifier` with `deviceGenreSources`, every
source the apps ask) over a frozen private sample, each Library in an in-memory store of its own. The
network is replaced by recorded answers. It prints totals only, for the sample's genres ("today") and
the classifier's ("branch"), and writes them to `report.json`. An error names its kind, never a row or
a path.

One command measures both variants: with Deezer's genres, and with Deezer telling only who the artist
is. Each runs in a process of its own (`genre-replay-variant.ts`, about 1.3 GB), side by side when the
machine has 5 GB free and in turn otherwise. On 10,890 songs a variant takes one to two minutes,
depending on what else the machine does.

A song's genres are its own and the one stored beside them, confirmed or probable.

A request with no recorded answer fails its lookup, so the song counts as undecided and never as a
miss. The run prints those requests by host and lists both variants' in `missing-requests.json`. An artist
lookup is asked only after a track lookup answers, so recording takes a few rounds: answer the list,
run again, and stop when it is empty. Read "Any genre" as a lower bound until then.

### Figures

- **Any genre:** confirmed and probable ones, out of every copy.
- **Specific, supported (plain):** a specific genre is any but the broad ones listed in
  `genre-accuracy.ts`. It is supported when it is exact or related to the genre Wikidata states for
  the song, when Wikidata's artist genres hold it or its family, or when at least two other songs by
  the artist in the Last.fm index carry it and they are at least 20% of those songs. A genre taken
  from Wikidata's artist genres can't be supported by them: it needs Last.fm (those songs, or 30% of
  them in its family) or the family of the song's own tag.
- **Specific, another source supports it:** the plain figure less the songs whose genre is backed
  only by the source that gave it, which three rows count apart. The genre's stored origin, or the
  decision's evidence, says who gave it. A genre from Wikidata, the song's or the artist's, needs
  Last.fm or the tag, as above; one from Last.fm needs Wikidata. When a decision used two sources,
  neither backs it, since it doesn't say which gave the genre.
- **Against the song's genre on Wikidata (plain):** the first specific genre, or the broad one without
  any. It is exact, related (one Core family, or one wide kind of music) or contradicts. Remixes, live
  takes and other versions are left out, and a video in several Libraries counts once.
- **The same, that genre hidden from Wave:** a song that takes its genre from Wikidata's statement
  always agrees with it. Here each of those songs is classified again with its own statement hidden;
  the artist's genres and other songs stay, and the sources then asked answer as recorded.

Songs that share an artist, directly or through other songs, are placed in the same half, the largest
groups first. Tune on the tuning half with `--tuning`, which neither prints nor saves the other, and
report the held-out one. The halves hold different artists,
so compare "branch" with "today" inside one half, not one half with the other.

### Private input

Everything is in `genre-replay` inside the pilot directory:

- `sample.json`: a list of `{ library, videoId, title, credit, album, durationMs, year, genre,
artistId }`. `library` is a number that names no account, and `artistId` the first artist's proven
  Deezer id. Unknown values are null.
- `reference.json`: what the figures compare with, by Deezer artist id:
  `{ name, genres, songs: [{ titles, genres }] }`, with Wikidata's names. The classifier never reads
  it.
- `answers*.jsonl`: one answer a line, `{ "request": "GET https://…", "status": 200, "body": … }`.
  `request` is the method, the whole URL and, for a request with a body, a space and that body, as
  `missing-requests.json` lists it. `body` is the JSON answer, and may keep only the fields Wave
  reads. The files are read in name order and a later answer replaces an earlier one, so a recording
  run appends to a file of its own, such as `answers-recorded.jsonl`. Record a refusal (403, 429) or a
  timeout as nothing: ask again.

```sh
node scripts/genre-pilot/import-genre-replay.ts <directory>
```

This fills those files from the answers the #2805 research saved, and refuses to replace a frozen
sample. They hold extracted fields, not whole responses. One Apple search was saved per song, so both
of the app's searches take it. A Deezer match is rebuilt from its outcome and album genres, with
negative numbers in place of its track and album ids. Deezer's answers for songs that had a tag, its
artist lookups and Wikidata's requests weren't saved in a form the app asks for, so they stay
unanswered until they are recorded.
