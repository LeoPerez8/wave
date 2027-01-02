# Smart Crossfade codec fixture test (#2442)

The instrumentation runs the production decoder and beat measurement code on a background thread.
It reads local test files and sends no audio to the speaker. Generate the assets from this directory
with `python fixtures.py` (requires ffmpeg with libmp3lame and libvorbis). With JDK 17, Android SDK 36
and Gradle 8.13, run `gradle assembleDebug`, install `build/outputs/apk/debug/beat-windows-debug.apk`
on the chosen test device and run the instrumentation target `dev.wave.windows/.WindowTest`.

Each 37 s file exercises both a head read and a tail seek. Expect an empty failures list and
instrumentation result code -1. The output reports elapsed milliseconds per window, including
extractor setup and decoder shutdown, excluding asset copy and database work. Record the actual
device profile. This fixture measures decoding in isolation. It cannot establish smooth playback.

The click tracks span 96, 120 and 150 BPM. Checks allow 3 ms for the period and 4 ms for the
beat and trim in player time, including the #2439 MP3 correction. A continuous tone must have
low confidence. `fragmented.m4a` seeks only to a fragment, seconds before the window (#3455).
The tail of `vbr.mp3` may be "not placed", never misplaced.
