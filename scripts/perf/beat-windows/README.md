# Smart Crossfade codec fixture test (#2442)

The instrumentation runs the production decoder and beat measurement code on a background thread.
It reads local test files and sends no audio to the speaker. Generate the assets from this directory
with `python fixtures.py` (requires ffmpeg with libmp3lame and libvorbis). With JDK 17, Android SDK 36
and Gradle 8.13, run `gradle assembleDebug`, install `build/outputs/apk/debug/beat-windows-debug.apk`
on the chosen test device and run the instrumentation target `dev.wave.windows/.WindowTest`.

Each file exercises a head read and a tail seek, then both ends from a decode of the whole file, as the
charging job does. Expect an empty failures list and
instrumentation result code -1. The output reports elapsed milliseconds per window, including
extractor setup and decoder shutdown, excluding asset copy and database work. Record the actual
device profile. This fixture measures decoding in isolation. It cannot establish smooth playback.

`dev.wave.windows/.PlayerTest` checks the other side: where ExoPlayer, at the version Wave uses, puts
the first click in its own time, from the start, opened in the middle and after a seek while it plays.
It catches the PCM before the speaker and trims the priming as Media3's sink does. A beat is only right when both agree.

Each run makes a decoder and lets it go at the start, before each file and at the end, and stops the first
time it can't (`STOPPED` in the output). Don't start the next run then, nor after `Process crashed`.

The click tracks span 96, 120 and 150 BPM. Checks allow 3 ms for the period and 4 ms for the
beat and trim in player time, including the #2439 MP3 correction. A continuous tone must have
low confidence. `fragmented.m4a` seeks only to a fragment, seconds before the window (#3455).
`download-*.m4a` are fragmented with an edit list, as Wave's downloads are: the extractor gives the
encoder's first samples a negative time (after a seek past the first fragment it leaves them out
twice, which `TrackClock` puts back), the decoder keeps them and the player drops them. Their headers
are a real download's: an edit as long as the song that leaves out 1,600 samples, which meets the
condition Media3 has for following it (`isEdtsListDurationForEntireMediaTimeline`).
The tail of `vbr.mp3` may be "not placed", never misplaced.

## Open: slow MP3 reads

On a Redmi Note 11 Pro an MP3 end usually takes 2.3 to 2.6 s, but single reads took 7.5 to 27.6 s, never
the same one twice. AAC ends stayed at 2.7 to 3.1 s. The cause is unknown. To find it, log per read:
the decoder's name; the time to create and start it, to the first input and to the first output; the
number and total time of empty `dequeueInputBuffer` and `dequeueOutputBuffer` waits; frames decoded
per second; and the thermal status and CPU frequency at the start and the end.
