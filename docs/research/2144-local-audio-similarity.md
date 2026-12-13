# Local audio similarity pilot (#2144)

## Decision

**Stop before product integration.** The model and its weights are licensed CC BY-NC-SA 4.0 for non-commercial use. Essentia itself is AGPLv3 for non-commercial use, but this pilot does not link Essentia; it uses ONNX Runtime. Wave has not cleared rights to distribute the model with the app. Use the pilot for local research only until model distribution terms are resolved. This run also has no blind listener judgments, and the model's named-style precision cannot be established from genre tags alone.

## Terms and model

Checked 2026-12-13 against the [official model metadata](https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bsdynamic-1.json) and [Essentia licensing page](https://essentia.upf.edu/licensing_information.html). The metadata describes 400 Discogs styles, an input of 128 time frames × 96 mel bands, a 400-value style output and a 1,280-value embedding output, sampled at 16 kHz. It lists TensorFlow and ONNX model types. This pilot uses the official dynamic-batch ONNX weights, so it does not link Essentia at runtime. The model license still applies.

The ONNX frontend uses a 512-sample FFT, 256-sample hop, 96 power-mel bands and `log10(10000*x + 1)`, following the model authors' [Essentia frontend comparison](https://github.com/MTG/essentia/issues/1471). Each 128-frame patch advances by 62 frames. Outputs are averaged across patches. The decoder and model run offline. Decoded samples stay in memory and are discarded per file; only the local results file stores embeddings.

## Reproduce locally

Keep the environment, metadata, weights, manifest, results and logs outside the checkout. In PowerShell, from the repository root:

```powershell
$pilot = Join-Path $env:USERPROFILE '.wave/genre-pilot/2144'
$envRoot = Join-Path $env:USERPROFILE '.wave/genre-pilot'
New-Item -ItemType Directory -Force $pilot | Out-Null
python -m venv (Join-Path $envRoot '.venv-2144')
& (Join-Path $envRoot '.venv-2144/Scripts/python.exe') -m pip install numpy==2.2.6 librosa==0.11.0 onnxruntime==1.23.2
Invoke-WebRequest 'https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bsdynamic-1.json' -OutFile (Join-Path $pilot 'model.json')
Invoke-WebRequest 'https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bsdynamic-1.onnx' -OutFile (Join-Path $pilot 'model.onnx')
```

The machine must have `ffprobe` and `ffmpeg` on `PATH`. Generate a private manifest from files the owner has authorized:

```powershell
$python = Join-Path $envRoot '.venv-2144/Scripts/python.exe'
& $python scripts/research/local_audio_similarity.py manifest `
  --music-root (Join-Path $env:USERPROFILE 'Music') `
  --metadata (Join-Path $pilot 'model.json') `
  --output (Join-Path $pilot 'manifest.json')
```

Review and edit `manifest.json` locally. Set `truth` only to a human-reviewed style label, preserve the artist string so all tracks by that artist stay in one deterministic split, and add `pairs` only from a frozen set of candidate transitions. Do not construct transitions from filesystem order. The default split is stable by artist (80% calibration / 20% evaluation); do not move artists between sets after inspecting results. Run:

```powershell
& $python scripts/research/local_audio_similarity.py run `
  --manifest (Join-Path $pilot 'manifest.json') `
  --model (Join-Path $pilot 'model.onnx') `
  --max-tracks 120 `
  --output (Join-Path $pilot 'results-private.json')
```

The program prints only aggregate JSON. `--max-tracks` takes a deterministic genre-stratified sample, preferring one recording per artist; omit it to run every manifest entry. The requested result file is private and contains file-level embeddings and labels; keep it outside git. It does not upload audio or identifiers. Inventory and inference subprocesses run hidden, without a player or audio output. Files shorter than 30 seconds abstain because three non-overlapping 10-second excerpts cannot be taken. Decode or inference failures and unreadable paths are counted as abstentions. The run records wall time, median per-track time and p95 per-track time on the desktop CPU.

## Measures and blind protocol

- **Style precision:** model top-1 against human `truth`, with the confidence cutoff selected on calibration artists to achieve at least 85% precision. Evaluation artists remain held out. If calibration cannot achieve that target, named styles abstain. Metadata tag agreement is a separate weak-reference measure; it is not ground truth.
- **Pair coverage:** successful evaluation pairs divided by all eligible cross-artist pairs. If `pairs` contains frozen candidate transitions, those directed edges are used. Otherwise the tool uses all unordered pairs among held-out artists; its boundary cosine is averaged in both directions and is descriptive only, not a queue-transition result. Whole-track cosine uses the mean full-track embeddings. Boundary cosine compares the ending excerpt of one recording with the beginning excerpt of another. Scores are reported separately.
- **Metadata agreement:** exact top-1 agreement with a single model-style genre tag, reported separately from precision. Broad, joined or unmapped tags are not treated as comparable.
- **Named-style abstentions:** held-out human-labeled recordings below the calibrated confidence threshold or without usable inference.
- **Blind preference:** remains unavailable until a listener reviews randomized transition pairs without metadata, model scores or source ordering, rating smoothness and seed fit independently and allowing ties. Keep the answer key locally; do not add track names or identifiers to the report.

Include Brazilian Funk, MPB, Samba/Pagode, Sertanejo, Forró/Axé, and alternate versions (live, remix, acoustic, remaster) in the frozen, artist-disjoint sample. Compare the current metadata order, style scores, whole-track embeddings and boundary embeddings separately. Streams without local audio remain unavailable to this model and must keep their existing metadata behavior.

## Observed inventory and result

The owner authorized all 2,339 `.m4a` paths under `Music` for this local analysis. The Wave database has 230 local-track rows, none currently resolves to a readable file, so all 2,339 authorized Music paths were inventoried independently and the index intersection was not used as a gate. `ffprobe` read all 2,339 files. One was shorter than 30 seconds, none lacked an artist tag, and none had a ReplayGain tag. There are 799 distinct tagged artists and 1,900 tracks with a genre tag. The 120-track deterministic sample used 120 artists: 96 calibration and 24 evaluation. It included MPB (6), Samba/Pagode (6), Sertanejo (2), Axé/Forró (2), and four title-keyword candidates for alternate versions. Five sample files were tagged “Soul & Funk”; no sample tag identified those as Brazilian Funk.

Inference completed for 120/120 sampled tracks with no decode or model abstentions. It took 188.414 seconds total on a Windows 10 desktop with an AMD Ryzen 7 5700X and 16 logical processors (1.341 s median and 2.998 s p95 per track). The run used Python 3.10.6, librosa 0.11.0, ONNX Runtime 1.23.2 and FFmpeg 9.0.2. Extrapolating the sample average to all 2,339 readable files gives about 61 minutes of desktop inference; this is an estimate, not a full-library measurement. The sample's 24 held-out recordings yielded 276/276 complete cross-artist pair comparisons. Mean whole-track cosine was 0.4663; the bidirectional end-to-start cosine was 0.4158. These are unordered descriptive pairs, not real queue transitions. Of 24 held-out tracks, 21 had a tag. None supplied an unambiguous specific style in the model vocabulary. The initial 0/21 comparison counted broad, joined and unmapped labels. That denominator was invalid. Electro occurs under both Electronic and Hip Hop, and Reggae is itself a family. Exact top-1 agreement is unavailable. Human-label precision and blind preference remain unavailable.

## Captured radio replay

After running the [first-page replay](../../scripts/genre-pilot/README.md) with `WAVE_REPLAY_CAPTURE=1`, repeat the inference command above with `--replay-root $envRoot` in place of `--max-tracks 120` and use a separate output such as `queue-results.json`. The tool keeps only unique local matches by case-folded, trimmed title, artist and album with duration within two seconds. Identified recordings use their frozen copies. Other videos use the captured page metadata. This conservative join may miss alternate credits or editions. Missing tracks never create new edges.

Of 225 transitions reconstructed by Core from 25 captured radio pages, 27 (12%) matched local audio on both sides. Those edges required 41 distinct files, all successfully analyzed in 46.754 seconds. Of 27 edges, 22 crossed tagged artists. Only one of those had both artists in the fixed evaluation split. The model returned both similarities on that one edge. Its whole-track cosine was 0.5945 and its end-to-start cosine was 0.3491. These are different comparisons, not a before-and-after improvement. Coverage among eligible edges (1/1) must be read alongside the original denominator (1/225). No live playback history or listener verdict was recorded.

**Recommendation.** Keep the experiment offline. There is too little held-out evidence for a ranking decision and no human reference for style precision. Preserve the split, capture more independent sessions and obtain blind judgments before making a product decision. Distribution rights remain unresolved.
