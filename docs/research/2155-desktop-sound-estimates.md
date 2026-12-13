# Desktop sound estimate benchmark (#2155)

## Decision

**Inconclusive; no field qualifies.** The authorized local 2144 manifest contains 2,339 audio files (804 distinct tagged artists), but it has no reference values for energy, acousticness, or valence. Its `truth` field is empty for every track. The two private 2144 inference outputs contain style predictions and embeddings, not estimates of these three fields. Therefore no accuracy claim can be made from this collection, and the issue's 90% per-field threshold is unmet for all three dimensions.

The frozen, artist-disjoint split contains 487 evaluation tracks and 1,852 calibration tracks. For each dimension the evaluation denominator remains 487: reference availability 0, estimate availability 0, paired examples 0, within ±0.10 0/487, and qualification **no**. The reported 0% is a conservative coverage score with no evidence; paired accuracy and MAE are undefined. No reference extremes can be assessed.

| Dimension    | Evaluation denominator | References | Estimates | Within ±0.10 of denominator | Qualified |
| ------------ | ---------------------: | ---------: | --------: | --------------------------: | --------- |
| Energy       |                    487 |          0 |         0 |                  0/487 (0%) | No        |
| Acousticness |                    487 |          0 |         0 |                  0/487 (0%) | No        |
| Valence      |                    487 |          0 |         0 |                  0/487 (0%) | No        |

Model time, peak memory and playback interference are unmeasured because no candidate inference ran. Silence, short-file, decode/model failure and interruption behavior are likewise untested. The preceding #2144 style run's timing is not evidence for these features and is not reused here. The audio analysis stayed local; this work did not open, decode, upload or fetch any audio or streams.

## Candidate and rights review

- **Existing Discogs-EffNet #2144 model:** its documented outputs are 400 Discogs style scores and a 1,280-value embedding, so it does not produce any of the three requested fields. The official Essentia model catalogue lists MTG models under CC BY-NC-SA 4.0; that does not clear distribution in Wave. The earlier #2144 report independently records the installed model's non-commercial license and the absence of distribution clearance.
- **Official emoMusic MusicCNN model:** the Essentia catalogue documents valence and arousal regression on a 1–9 scale. Valence could be normalized for a future candidate benchmark, but that output is not a reference label and arousal is not a validated substitute for Wave energy. It does not cover acousticness. The model weights are CC BY-NC-SA 4.0, while Essentia is AGPLv3 for non-commercial use. Model rights, runtime dependency rights, and permission to distribute either with Wave are separate; distribution has not been cleared. No weights or dependency were downloaded or added.
- **Signal descriptors:** RMS/loudness and spectral flatness are measurable DSP quantities, but they are not interchangeable with perceptual energy or acousticness. Without independent reference labels they would create plausible-looking numbers without validating the requested semantics, so they were not relabelled as estimates.
- **References:** no reviewed values, licensed reference dataset, or per-track Spotify-style feature values are present in the authorized manifest or 2144 result files. The evaluation was not expanded with guessed metadata labels or unrelated recordings.

The official descriptions and terms were checked at [Essentia's model catalogue](https://essentia.upf.edu/models.html) and [Essentia licensing page](https://essentia.upf.edu/licensing_information.html). The model licence allows non-commercial use as stated there; Wave's distribution rights remain unresolved.

## Reproduction

`scripts/research/desktop_sound_estimates.py` accepts local JSON with a `tracks` array. Each row has an opaque local `id`, `artist`, and optional 0–1 `references` and `estimates` maps. It fixes the artist split using SHA-256 salt `wave-2155-v1`, evaluates each field independently, counts missing outputs against the full held-out denominator, and emits only aggregate metrics to the requested output. Keep both input and output outside Git. To reproduce this no-candidate decision, make a private input from the authorized manifest with empty reference and estimate maps, then run:

```powershell
python scripts/research/desktop_sound_estimates.py `
  --input "$HOME/.wave/genre-pilot/2144/2155-empty-candidates.json" `
  --output "$HOME/.wave/genre-pilot/2144/2155-aggregate.json"
```

The aggregator tests cover deterministic artist grouping, invalid values, and missing estimates remaining in the denominator. Its output does not claim inference, timing, memory use or playback safety.

## Remaining evidence needed

An authorized, version-correct reference set with independent artist-held-out labels is needed before comparing candidate outputs. Then evaluate estimator and dependency rights separately, run idle desktop inference, and report each dimension's accuracy, extremes, missing values, timing, peak memory and playback interference. Until then, keep all three features unknown and do not use them for ranking.
