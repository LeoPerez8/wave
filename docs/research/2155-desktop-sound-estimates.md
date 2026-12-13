# Desktop sound estimate benchmark (#2155)

## Decision

**Reject all three dimensions for Wave.** On 99 held-out tracks, even the highest observed hit counts were 61 for energy (61.6%), 58 for acousticness (58.6%) and 33 for valence (33.3%). Each field independently needs 90 hits here to reach 90% within absolute error 0.10 on the 0–1 scale. Even perfect predictions for the nine missing outputs would leave all three below target. Keep the fields unknown.

| Calibration method          | Energy hits / 99 | Acousticness hits / 99 | Valence hits / 99 |
| --------------------------- | ---------------: | ---------------------: | ----------------: |
| Calibration mean            |               34 |                     23 |                25 |
| Signal descriptors, ridge   |               57 |                     52 |                32 |
| Signal descriptors, RBF SVR |               55 |                     51 |                33 |
| Discogs embedding, ridge    |               56 |                     51 |                33 |
| Discogs embedding, RBF SVR  |               44 |                     46 |                31 |
| Both, ridge                 |               61 |                     58 |                33 |
| Both, RBF SVR               |               43 |                     51 |                30 |

All six regressors produced 90 estimates per field. One energy label was missing. The constant baseline produced 99 estimates per field. Missing references and predictions count as misses. The next table describes ridge on both inputs. Errors use paired tracks only. Extremes count hits among references at or below 0.10 and at or above 0.90.

| Field        | Paired | Mean absolute error | p95 absolute error |   Low | High |
| ------------ | -----: | ------------------: | -----------------: | ----: | ---: |
| Energy       |     89 |               0.077 |              0.170 |   0/0 | 6/12 |
| Acousticness |     90 |               0.092 |              0.245 | 41/61 |  0/2 |
| Valence      |     90 |               0.161 |              0.404 |   0/3 |  2/8 |

There is no evidence for low energy and little for high acousticness or low valence. Approximate 95% Wilson intervals for the three combined ridge hit rates are 52–71%, 49–68% and 25–43%. These describe track-level sampling uncertainty only. Repeated artists, partial coverage and inspecting multiple models preclude interpreting these as independent confirmation.

## Desktop qualification and incremental cost (#2160)

Keep desktop inference disabled. The combined ridge run reaches the best observed
count in each field. The offline report gives the additional hits required
(`hitsShortOfTarget`) and the remaining deficit if every missing prediction with
a valid reference were perfect (`hitsShortWithPerfectMissingPredictions`).
An absent reference still earns no credit.

| Field        | Hits short of 90 | Still short after nine perfect predictions | Qualified additions / 99 |
| ------------ | ---------------: | -----------------------------------------: | -----------------------: |
| Energy       |               29 |                                         20 |                     0/99 |
| Acousticness |               32 |                                         23 |                     0/99 |
| Valence      |               57 |                                         48 |                     0/99 |

Against the same evidence with inference off, the decision adds **0 complete
profiles on 99 held-out tracks** and **0 on all 2,339 manifest files**. Across
that manifest it adds zero scheduled jobs, decoded seconds, model bytes,
requests and writes. These are exact deltas from shipping no inference path.
The 1,932 seconds below belong to offline research. No app timing was sampled.
There is no estimate to cancel, resume or publish after a file change, online
or offline. Verified values and provenance stay intact. Gaps stay unknown.

Files are not unique recordings. These deltas leave the #2151 targets of 90%
complete Library recordings and 80% complete transition pairs unchanged.
Neither absolute rate can be inferred from this sample.

### Ways to fill gaps

1. Use the [desktop worker](desktop-sound-profiles.md) with trusted ISRCs from
   tagged copies or compatible cached evidence. The original files had no ISRC
   tags. Audit additional version matches independently before expanding lookup.
   Keep ambiguous matches out and measure gains on the frozen Library and queue.
2. For authorized files, repeat the offline benchmark with signal descriptors
   alone and a larger rights-cleared calibration set covering the sparse extremes.
   The current descriptor-only bests are 57, 52 and 33 hits. Use a fresh
   artist-disjoint confirmation set after tuning. Require separate clearance for
   labels, weights and decoder distribution before shipping any passing field.
   Then test idle-only execution, interruption on playback or foreground demand,
   file revision checks on resume and publish, and per-field source and version.

## Sample and safeguards

- Freeze the earlier authorized 2,339-file manifest, the 679 existing private reference rows and the first 703 completed analyses. The checkpoints overlap only partially. This is a convenience sample. A later partial resume is excluded.
- The cached ReccoBeats search had 617 matches and 616 rows with at least one label. Matching used normalized title retaining version, shared artist and duration within three seconds. Use the median for each field unless its spread exceeds 0.20. Exclude matches with multiple ISRCs (157 among all searches). This leaves 460 labeled tracks. A tag match can still be wrong and provider labels are proxies for perceived sound.
- Hash the trimmed, case-folded artist credit with SHA-256 using the prefix `wave-2155-v1\0` (NUL delimiter). The first four bytes as an unsigned big-endian integer modulo five select evaluation at zero. Keep those credits fixed. Remove 20 calibration tracks sharing parsed artist names with evaluation. Aliases and incomplete tags remain possible. The resulting 440 tracks include 341 calibration tracks (154 credits) and 99 evaluation tracks (38 credits). Energy has 436 labels, the other fields 440 each. Fit each field only on available calibration pairs.
- Decode up to the middle 120 seconds of authorized local files as 16 kHz mono in memory. Withhold silence, clips under five seconds and failed analyses. Standardize on calibration data and fit ridge with internal cross-validation or RBF support vector regression (C 1, epsilon 0.05). Clip predictions to the unit interval. No holdout tuning.
- Across 703 extractions there were zero recorded abstentions, 1,932 seconds total, median 2.215 s, p95 4.542 s and maximum 27.376 s per file. Peak Python working set was 1,180,712,960 bytes. These exclude separate decoder memory and offline regressor fitting.
- One silent 20-second round per condition measured 2,000 synthetic 10 ms periods each. Wakeups over the 20 ms buffer numbered 97 alone (p99 delay 33.967 ms) and 54 beside below-normal-priority extraction on two threads (p99 27.728 ms). Four files completed including warmup and shutdown. Both runs missed deadlines under variable machine load. This cannot establish a benefit, actual audible dropouts or safe background playback.

## Rights and scope

The [Discogs-EffNet model metadata](https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bsdynamic-1.json) and [#2144 review](2144-local-audio-similarity.md) record CC BY-NC-SA 4.0. Use the existing weights for local noncommercial research only. The model supplies a 1,280-value embedding. No Essentia runtime is linked.

Dependency review is separate. The isolated Python environment uses NumPy 2.2.6 and scikit-learn 1.7.2 (BSD), librosa 0.11.0 (ISC) and ONNX Runtime 1.23.2 (MIT). FFmpeg is an external local executable whose redistribution terms depend on the build. No redistribution clearance is assumed for binaries, transitive dependencies, provider data, weights or fitted models. Nothing ships in Wave.

## Offline reproduction

Keep all inputs, checkpoints and models outside Git. Use the #2144 environment with scikit-learn, soundfile for tests and FFmpeg on PATH. The private reference JSONL has one row per local `id` with `matchedRows`, `isrcs` and a `references` object keyed by dimension. The runner uses existing references only. It has no provider requests or stream retrieval. Never publish private rows or decoded audio.

```sh
python -B -m unittest discover -s scripts/research -p 'test_desktop_sound_estimates.py'
python scripts/research/desktop_sound_estimates.py evaluate --manifest "$MANIFEST" --references "$REFERENCES" --estimates "$FROZEN_703" --output "$REPORT"
python scripts/research/desktop_sound_estimates.py estimate --manifest "$MANIFEST" --model "$MODEL" --references "$REFERENCES" --output "$NEW_CHECKPOINT" --threads 2
python scripts/research/desktop_sound_estimates.py interference --manifest "$MANIFEST" --model "$MODEL" --scratch "$UNUSED_PATH" --seconds 20 --rounds 1 --output "$PROBE"
```

The second command reproduces the table. The third starts a fresh analysis with potentially different coverage. Resume with the same inputs and checkpoint. Use a separate checkpoint for each model. The interference command mixes synthetic blocks in memory without an audio device. Tests cover silence, short clips, decoder failure, nonfinite model output, interruption and resume, missing estimates and overlapping artist credits.
