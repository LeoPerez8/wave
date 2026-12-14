# Magic Queue capture and replay (#2153)

Capture is off by default. Desktop opt-in: start Wave with `WAVE_QUEUE_CAPTURE=1`. Rows go to
`<Electron userData>/queue-captures/sessions.jsonl`. Mobile opt-in: build with
`EXPO_PUBLIC_WAVE_QUEUE_CAPTURE=1`; rows stay in a dedicated private SQLite database
(`files/SQLite/WaveQueueCaptures`), the last 500 kept. With Wave stopped, remove that database
to clear captures without removing preferences. On desktop delete the capture file. Captures contain song identities and
queue state; do not commit or share them.

## Sampled Library seeds

Ordinary use is captured as `kind: "ordinary"`. For the separately reported sample, start the
desktop with `WAVE_QUEUE_CAPTURE=1` and `WAVE_QUEUE_CAPTURE_SAMPLE=evaluation` (or
`development` while tuning), optionally `:<count>` (`evaluation:20`). Once the Library is scanned
and YT Music is online, Wave plays that many Magic Queues one after another, each from a Library
song drawn uniformly among those never sampled before, with real radio. Their captures are
`kind: "sampled-library-seed"` with the `cohort`. The replay reports ordinary, development and
evaluation sessions apart and leaves out an evaluation session whose seed a development session
used.

### Silent development on Windows (#2164)

Run `node apps/desktop/scripts/sampleRadio.ts --development 25` from the repository root.
The count is a request budget from 1 to 25. Run one collector at a time. It opens the
desktop Library read-only, checks the desktop YouTube Music switch and a network interface
before requesting each radio, and sends only the seed video ID and public client parameters
to YouTube Music. It requests one signed-out metadata page per seed, waits at least 750 ms
between requests and stops on the first network or parser failure (12 s timeout). An empty
or seed-only page cannot qualify a Library fallback. No search or continuation runs.

Desktop's Magic Queue selects the first batch in memory with the stored sliders, file
metadata and radio songs. The research adapter omits the artist graph, genre hints,
stream genre lookups and sound profiles. It never launches the player, opens audio,
restores an account or requests streams. It drops first-play events and elapsed times.
Only sampled development starts with `settings.silent` go to
`%APPDATA%/Wave/queue-captures/development.jsonl`. Both desktop samplers skip previously
captured sampled track IDs and video IDs in either file. Replay excludes evaluation seeds
sharing either ID with development. Keep both files private and together through
evaluation. Check alternate uploads of the same recording separately before freezing.
Replay that file explicitly, alongside `sessions.jsonl` when present.

## Replay

```sh
node scripts/queue-capture/replay.ts [capture files...]
```

With no file named, it reads every capture in `WAVE_QUEUE_CAPTURE_DIR` (default
`~/.wave/queue-captures`): the desktop's `*.jsonl`, the phone's `WaveQueueCaptures` (copy only this database from a stopped debug build),
or a `*.json` array. Older exports of `research.queueCaptures.v1` are also readable. Rows that aren't a version 1 capture, synthetic
fixtures among them, are refused and counted.

The replay (`queueCaptureReport` in `packages/client/src/queueCapture.ts`) runs Core's batch
selector again on each batch's frozen session and ranked rows and checks it against the accepted
order. A repeated row counts once; when a batch was captured twice, the later capture wins (the
earlier one was stale and never appended). Every recommended edge counts once: the playable tail
into a batch's first recommendation (the seed's first transition, or a batch seam) and each pair
inside a batch. Edges are reported complete (energy, acousticness and valence on both sides),
partial, missing, eligible (two dimensions in common), changed and played (observed changes of current song, excluding songs jumped over).
Sessions and batches that changed nothing stay counted. First-play, first-batch and append
timings are reported per cohort. It writes only `replay-report.json` next to its input, and exits
1 when a batch doesn't reproduce.

## Provisional calibration and listening yield (#2164)

The replay command keeps the original tail-only report and adds two independent audits.
`calibration.metrics` compares the baseline with seed-aware v2. `calibration.tailOnly`
compares the baseline with the #2163 control. Only seed-aware changes can enter the
private shortlist. Both require a sound improvement above 0.05. The maximum rank gap is 20% of the higher
score, bounded between 0.05 and 1.5. The radio score starts at 10 / (1 + position / 10).
A fixed 0.05 gap excluded even consecutive recommendations in all 25 initial radios.
The 1.5-point ceiling is below the smallest incompatibility penalty of two points.
The Core selector and the replay audit share this limit. An unrelated missing profile
does not block a swap elsewhere in the batch.
The seed-aware order requires at least two continuous dimensions shared by the original
song, playable predecessor, both candidates and any successor. It only advances a song
if it is at least as close to the seed and the outside edges improve. Each client freezes
the seed evidence at batch selection. For older captures only an observed start on the
seed itself can supply that evidence. A missing comparison cannot certify drift. The
control can measure a jump without a seed, with zero drift pairs meaning unknown.
The client breakdown groups reproduced batches by platform and seed availability at
selection. Warm means at least two usable seed dimensions, cold means a recorded profile
with fewer, and unknown means no evidence was captured. Library and stream coverage count
ranked candidate occurrences. Elapsed time and process-wide profile request attempts during
each pick include an observation count. An older capture without a counter contributes no
request observation. Requests outside the pick window are excluded, and concurrent background
attempts are included. These counts cannot attribute network activity to a single session.

Neither variant changes playback by default. No styles or listening results are inferred.

- Use development captures alone for tuning. Record the exact Core revision, feature versions,
  tolerances and sampling policy before running held-out evaluation. Keep input files immutable.
- Each source has start and append metrics for reproduced batches. Coverage counts the original
  edges. Changed share divides removed directed edges by all original edges, including unknown
  tails and unchanged sessions. The cohort section also counts observed edges, mismatches,
  superseded rows and timings from the client. Offline replay milliseconds include selection
  and validation and cannot estimate a change in device latency.
- Jump and seed drift are paired distance sums over the same shared dimensions per comparison.
  Divide each sum by its pair count. Drift weights distance by reciprocal position within
  each batch so moving a poor match earlier costs more. These are proxies for tuning only.
  A changed batch must lower total jump without increasing measured seed drift, preserve the
  selected set, source and tier, move each song at most one place and introduce no artist repeat.
  A failed audit keeps baseline and disqualifies the session. Core remains responsible for
  session eligibility and the immutable boundary around published, manual and first-play items.
- To estimate playable yield, set `WAVE_AUTHORIZED_CLIPS` to a private JSON object file
  outside the input directory mapping recording or track IDs to opaque clip tokens. Give all
  aliases of one recording the same token. Omit anything without authorized local playback.
  Without this map the shortlist is empty. No clips are read or played.
- The provisional ledger keeps the original zero-based batch and transition index. It takes
  isolated swaps with unchanged context on both sides where present. SHA-256 orders the
  windows deterministically. Reserve a seam, partial evidence and both sources where possible,
  then fill in hash order up to 100, skipping repeated sessions and either orientation of a
  repeated excerpt. Development sessions, their seeds and their eligible windows are excluded.
  A trial has the #2157 manifest shape. The ledger is private and **never** a frozen study.
  Verify clips with the listening tool only after the seed-aware replay, safety review and
  sample freeze. Never publish the report, map or votes.

### Before silent sampling, 2026-12-13

No v1 files were present in the default private replay or desktop capture directories.
The earlier pilot contained 25 reconstructed sessions, 25 first batches and 225 adjacencies.
The #2153 parser rejected all 25 records. They lack the frozen ranked candidates and playable
tail evidence required here. None can count as a new listening session.

| Source              | Valid sessions | Unchanged | Usable trials |
| ------------------- | -------------: | --------: | ------------: |
| Ordinary use        |              0 |         0 |             0 |
| Sampled development |              0 |         0 |             0 |
| Sampled evaluation  |              0 |         0 |             0 |

### Silent development yield, 2026-12-13

From 2,339 Library files, 2,336 distinct valid video IDs were available. Draw uniformly
without replacement using the first file for each ID. One initial request and 24 more
returned 25 usable radios. All 25 first batches reproduced, with zero mismatches. These
are new real-radio captures, independent of the reconstructed pilot above.

| Source             | Sessions | Unchanged | Eligible edges / total | Trials |
| ------------------ | -------: | --------: | ---------------------: | -----: |
| Silent development |       25 |        25 |                  0/225 |      0 |
| Ordinary use       |        0 |         0 |                      — |      0 |
| Sampled evaluation |        0 |         0 |                      — |      0 |

The desktop database lacked sound feature tables. No provisional lookup entered replay.
All 874 Library and 226 stream candidate occurrences lacked usable evidence. All 25 seed
edges and 200 within-batch edges were missing profiles, with zero complete, partial,
changed or heard edges. Both orders stayed at baseline (zero displacement, 28 artist
repeats before and after). No comparison measured jumps or seed drift. The observed
0/25 changed sessions describes this cold setup only. Without qualified inputs, more
requests cannot estimate the change rate with profiles or test swap safety.

Yield remains 0 of 100. First play, appends, seams, listening preference and the effect
of styles remain unmeasured. Connect qualified resident profiles and repeat development
before freezing tolerances, feature versions or sampling. Reserve fresh ordinary and
randomized evaluation sessions for later. No ballot or votes were created.

### Development replay with provisional streaming evidence (#2164)

Run `python -B scripts/research/stream_search.py --online --max-requests 300`
with online correction enabled, then `node scripts/genre-pilot/measure-profile-reach.ts --radio`
on the same private pilot workspace. Keep responses and per-song orders local.

The first 25 signed-out radios had zero qualified transitions at selection.
Retrospective links and observed Library codes covered 24/225 transitions.
Adding streaming search and provisional profiles brought this to 116/225.
We tuned the relevance window on these radios, then kept it fixed for
25 more development radios. The latter had 101/225 measurable transitions.

Across both groups, 161/250 stream slots, 141/200 Library slots and 39/50
seeds had usable study profiles. Of 72 comparable neighboring pairs, 16
had sufficient sound evidence. Seed-aware replay changed two queues in
the first group and one in the second. Across 217 measurable transitions
the sum of weighted jumps fell from 36.15785 to 35.78840. Tail-only replay
reached 35.37140 but increased aggregate seed drift from 10.68456 to
10.69553. Seed-aware replay reduced drift to 10.65413.

These are retrospective proxies using unverified recording matches.
Missing edges stay in coverage denominators. Neither group qualifies for
blind voting or production coverage. The experiment stays off by default.
