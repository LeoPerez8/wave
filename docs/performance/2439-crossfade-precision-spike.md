# Smart Crossfade start precision spike (#2439)

This is a nonshipping spike. Its fixture generator is `scripts/research/crossfade-precision-fixtures.py`; generated files belong in a temporary directory and are not committed. It requires ffmpeg built with libmp3lame, AAC, FLAC and libvorbis.

```sh
python scripts/research/crossfade-precision-fixtures.py <temporary-fixture-directory>
```

It makes CBR MP3, VBR MP3 with and without a Xing index, FLAC, AAC in M4A, and Vorbis in Ogg from one deterministic mono PCM signal: 48 kHz, 8 seconds, 250 ms of leading silence, then 10 ms clicks on a 500 ms grid. Keep the exact generated files with the measurement artifact and record the ffmpeg version; different encoders can change priming and padding.

## Standalone Android instrument

The debug-only project in `scripts/research/precision-android` has its own application ID and no Wave dependency. Build with JDK 17, Gradle 8.13 and Android SDK 36. From the repo root:

```sh
python scripts/research/crossfade-precision-fixtures.py scripts/research/precision-android/fixtures
cd scripts/research/precision-android
javac -d build/timing src/main/java/dev/wave/spike/Timing.java TimingTest.java
java -ea -cp build/timing dev.wave.spike.TimingTest
gradle assembleDebug lintDebug
```

The generated audio and APK stay out of git. The application has no launcher. Use the Android instrumentation runner on an authorized Android 13+ test device with the debug APK installed. It plays audible clicks at 20% player gain. Set a comfortable media volume and select the output before each run. Use the component `dev.wave.spike/.Precision` with string argument `mode=timeline` or `mode=joins`. The latter alternates 20 baseline and 20 adjusted trials by default. Allow about four minutes per route. Set `attempts` higher if timestamp samples are sparse. Keep the process foreground-capable and the screen awake during the experiment.

The result bundle names the report in the application's internal files directory. Collect it with the debug package's run-as access. A canceled result or fewer than 20 valid trials per mode is incomplete. Archive the device fingerprint, actual route ID and type, fixture hashes, build commit, report and listener notes. Reject a run if routing changed or the actual route differs from the intended one. Do not pool routes.

**Reading the report.** The timeline mode logs decoder input/output timestamps and PCM frames. The ExoPlayer tee sees PCM after gapless trimming. Signed delta is ExoPlayer minus decoder time in milliseconds. Add that delta to a decoded cue to express it on the player timeline, only after confirming it on repeated runs. Residuals subtract the first delta. The click threshold is one quarter of full scale, so encoder-dependent attack shape may shift both readings relative to the nominal onset.

In joins mode the intended audible join is A's seventh click (3.25 s). Baseline B starts at 3 s. Adjusted B starts muted at 1 s and gets up to ?2% speed correction every 100 ms until 3 s, then returns to normal speed and unmutes for its fifth click. Each player's PCM frames are mapped to monotonic time using adjacent AudioTrack presentation stamps. Playback speed is applied by the audio output to preserve PCM frame numbering. The controller uses short projections, but the reported error uses interpolation only. A positive error means B was late. Inspect the recorded nudge commands and phase trace for ignored speed changes. Settling time is the first observed click from which every remaining click stays within 20 ms, at 500 ms resolution. Missing brackets, gaps above 200 ms or missing route evidence invalidate measurements. The timestamps do not establish acoustic latency or whether the correction was audible. Record these separately by listening or loopback.

## Timeline agreement run

On the owner's Android phone, for each generated file:

1. Run the same `MediaExtractor` + `MediaCodec` decode path used by `FileLoudness`, recording each click's decoded PCM frame index. Keep `MediaFormat` duration, MIME, sample rate, extractor sample timestamps, codec output timestamps and `BufferInfo` values alongside the result.
2. Play the file through ExoPlayer's normal renderer and record click instants from the actual output path. Use a capture route that retains sample timing or a loopback recording; ExoPlayer's `currentPosition` alone is not an output-timing measurement.
3. Compare each click position in milliseconds against its known source position (`250 + 500n`). Report per-file median, maximum absolute error, and the first-click offset separately. The first-click offset is the candidate correction; do not apply one unless repeated runs confirm it.

Result table (fill only from an Android measurement):

| Format               | Android/API + route | Clicks | First-click offset | Median absolute residual | Worst residual | Correction accepted? |
| -------------------- | ------------------- | -----: | -----------------: | -----------------------: | -------------: | -------------------- |
| MP3 CBR              | pending             |        |                    |                          |                |                      |
| MP3 VBR              | pending             |        |                    |                          |                |                      |
| MP3 VBR without Xing | pending             |        |                    |                          |                |                      |
| FLAC                 | pending             |        |                    |                          |                |                      |
| AAC/M4A              | pending             |        |                    |                          |                |                      |
| Vorbis/Ogg           | pending             |        |                    |                          |                |                      |

## Start precision and phase-nudge run

Run A and B as distinct ExoPlayer instances with the click tracks. Choose a planned B start relative to A's click grid, capture the mixed output, and locate both click grids in the recording. For each route (phone speaker, wired/USB, Bluetooth), collect at least 20 joins. Repeat with plan A's muted early start and phase nudge; record error before/after nudge, settling time, and audibility. Report median and worst-case absolute timing error. The owner's S24+ class phone and weak emulator profile are required by #2439; emulator numbers must remain labelled emulator results.

`currentPosition` or command-time logs cannot establish the acceptance criterion: they omit output latency. Do not claim the ~20 ms target from desktop tests or from a player command timestamp. No measurements are populated in this spike because it was not run against a physical audio output.

## Decision pending

Plan A has not been shown to hold ~20 ms (median and worst case). Plan B has not been evaluated. Keep the later audio tickets blocked until the device runs above establish timeline agreement and start precision, then choose A or B based on the captured results and the stated handoff/session/gain-stage cost.
