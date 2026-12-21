# Smart Crossfade start precision spike (#2439)

This is a nonshipping spike. Its fixture generator is `scripts/research/crossfade-precision-fixtures.py`; generated files belong in a temporary directory and are not committed. It requires ffmpeg built with libmp3lame, AAC, FLAC and libvorbis.

```sh
python scripts/research/crossfade-precision-fixtures.py <temporary-fixture-directory>
```

It makes CBR MP3, VBR MP3, FLAC, AAC in M4A, and Vorbis in Ogg from one deterministic mono PCM signal: 48 kHz, 8 seconds, 250 ms of leading silence, then 10 ms clicks on a 500 ms grid. Keep the exact generated files with the measurement artifact and record the ffmpeg version; different encoders can change priming and padding.

## Timeline agreement run

On the owner's Android phone, for each generated file:

1. Run the same `MediaExtractor` + `MediaCodec` decode path used by `FileLoudness`, recording each click's decoded PCM frame index. Keep `MediaFormat` duration, MIME, sample rate, extractor sample timestamps, codec output timestamps and `BufferInfo` values alongside the result.
2. Play the file through ExoPlayer's normal renderer and record click instants from the actual output path. Use a capture route that retains sample timing or a loopback recording; ExoPlayer's `currentPosition` alone is not an output-timing measurement.
3. Compare each click position in milliseconds against its known source position (`250 + 500n`). Report per-file median, maximum absolute error, and the first-click offset separately. The first-click offset is the candidate correction; do not apply one unless repeated runs confirm it.

Result table (fill only from an Android measurement):

| Format     | Android/API + route | Clicks | First-click offset | Median absolute residual | Worst residual | Correction accepted? |
| ---------- | ------------------- | -----: | -----------------: | -----------------------: | -------------: | -------------------- |
| MP3 CBR    | pending             |        |                    |                          |                |                      |
| MP3 VBR    | pending             |        |                    |                          |                |                      |
| FLAC       | pending             |        |                    |                          |                |                      |
| AAC/M4A    | pending             |        |                    |                          |                |                      |
| Vorbis/Ogg | pending             |        |                    |                          |                |                      |

## Start precision and phase-nudge run

Run A and B as distinct ExoPlayer instances with the click tracks. Choose a planned B start relative to A's click grid, capture the mixed output, and locate both click grids in the recording. For each route (phone speaker, wired/USB, Bluetooth), collect at least 20 joins. Repeat with plan A's muted early start and phase nudge; record error before/after nudge, settling time, and audibility. Report median and worst-case absolute timing error. The owner's S24+ class phone and weak emulator profile are required by #2439; emulator numbers must remain labelled emulator results.

`currentPosition` or command-time logs cannot establish the acceptance criterion: they omit output latency. Do not claim the ~20 ms target from desktop tests or from a player command timestamp. No measurements are populated in this spike because it was not run against a physical audio output.

## Decision pending

Plan A has not been shown to hold ~20 ms (median and worst case). Plan B has not been evaluated. Keep the later audio tickets blocked until the device runs above establish timeline agreement and start precision, then choose A or B based on the captured results and the stated handoff/session/gain-stage cost.
