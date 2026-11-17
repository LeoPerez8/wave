# Desktop audio engine: what can play Wave's audio on Windows and Linux

Research for the planned desktop version (Windows and Linux, a full player for the files on the
user's computer). The stack is not chosen: Electron, Tauri 2 and React Native desktop are the
candidates. This file answers one question, what can play the audio under each, and leaves the
choice to a later session.

Checked on 2026-11-17. Every external claim has its source next to it. Where I could not confirm
something from a primary source it says "unverified". Version numbers come from the projects'
release pages and crates.io on that date.

## What the phone does today

Sources: `docs/spec.md` (Playback stories 21 to 34, "Normalize Volume", Modules › Native player)
and `apps/mobile/modules/wave-native/android/src/main/java/expo/modules/wavenative/player` and
`.../normalize`. The local branch `research/android-audio-engine` holds no engine notes: it has one
commit with only `.gitignore` and `README.md`, so the spec and the Kotlin code are the reference.

The phone's engine is Media3 ExoPlayer 1.11.1 inside a `MediaSessionService`
(`apps/mobile/modules/wave-native/android/build.gradle`). The parts a desktop engine has to match:

- **Who decides.** Core's queue engine in JS owns the order and pushes an ordered list (a window of
  at most 100 songs) to the native player. The player plays it and reports state, item transitions
  with a reason, errors and position. Native shuffle is unused. A desktop engine needs the same
  small contract: hold a short list, play it, report.
- **Gapless** (story 22). ExoPlayer plays consecutive items of one playlist without a gap. This is
  the default, with Crossfade at 0.
- **Crossfade** (story 22a). 0 to 15 s in 0.5 s steps. The next song opens on a second ExoPlayer
  about 30 s ahead, paused and silent. At the handoff it starts and becomes the session's player
  while the old player fades the outgoing song and is released. Nothing seeks at the handoff. So
  the engine must run two decoders at once, each with its own volume, and mix them.
- **Normalize Volume** (story 22c and its section). Core computes one gain in dB per song, aiming
  at -14 LUFS, from ReplayGain or R128 tags, from Wave's own BS.1770 measurement, from YouTube's
  `loudnessDb`, or from the Library's typical gain. The gain is capped by the sample peak and there
  is no limiter. It can be above 0 dB. `GainStage.kt` is an audio processor in each player's sink.
  It scales the 16-bit samples, switches gain at the first sample of the next song in gapless
  playback, and ramps over 20 ms when the switch is turned. Album gain or track gain is Core's
  choice (`entryGain`), not the player's. The consequence for desktop: Wave does not need an engine
  that reads ReplayGain tags. It needs an engine that takes "this item plays at X dB", applies it
  from that item's first sample, allows a boost, and keeps it separate from the crossfade volume.
- **Measuring loudness.** `FileLoudness.kt` decodes a whole file with the platform decoders and
  runs the PCM through `LoudnessMeter.kt` (BS.1770 integrated loudness and sample peak). Desktop
  needs the same: decode a file to PCM faster than real time, off the playback path.
- **Formats.** The scanner takes `mp3, flac, m4a, aac, ogg, oga, opus, wav`
  (`scan/AudioFileWalker.kt`). Story 8 promises MP3, FLAC, M4A/AAC/ALAC, OGG/Opus and WAV. The
  build has no FFmpeg decoder extension, so ALAC depends on a platform decoder; whether ALAC plays
  on the phone today is unverified.
- **Seek and position.** Seek is to a millisecond position. Position reports cross to JS every
  500 ms only while something on screen needs them (`PositionReporting.kt`); play, pause, seek,
  buffering and song changes always carry a timestamped position, and play history counts from
  those timestamps.
- **Output device.** The phone never picks a device. Android routes, and Wave pauses when a music
  output is removed (story 32). Output device selection is new for desktop.
- **Streams.** YT Music songs play over HTTP (Opus or M4A) with a configurable buffer. The desktop
  brief is local files, so this file treats HTTP input as a secondary point.

"Parity" below means: gapless, two-voice crossfade, per-song gain with boost that changes on the
song boundary, the format list of story 8, millisecond seek, position good enough for synced lyrics,
and a way to decode a file to PCM for the meter.

## Comparison

"Own code" means the engine gives the building blocks and Wave writes the feature.

| Option | Gapless | Crossfade | MP3 | AAC/M4A | FLAC | Opus | Vorbis | WAV | ALAC | Per-song gain | Device selection | Linux output | Licence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTML audio element | No | Own code, two elements | Yes | Electron yes, WebKitGTK by plugin | Yes | Yes | Yes | Yes | Chromium no | Through a Web Audio GainNode | `setSinkId` in Chromium | The webview's | The webview's |
| Web Audio, buffers or worklet | Yes, sample-accurate, own code | Own code, GainNodes | Same decoders as above | Same | Same | Same | Same | Same | Chromium no | GainNode, boost allowed | `AudioContext.setSinkId`, Chromium 110+ | The webview's | The webview's |
| libmpv 0.42 | Yes, same-format files | No | Yes | Yes | Yes | Yes | Yes | Yes | Yes | `volume-gain`, or its own ReplayGain | `audio-device` | Native PipeWire and PulseAudio | GPL-2.0+ by default, LGPL-2.1+ with `-Dgpl=false` |
| GStreamer 1.28 | Yes, `playbin3` | Own code, `audiomixer` | Yes | Yes, gst-libav | Yes | Yes | Yes | Yes | Yes, gst-libav | `volume`, or `rgvolume` | Device monitor | `pulsesink`, `pipewiresink` | LGPL core, plugins vary |
| libVLC 3.0.24 | No (issue open since 2006) | No | Yes | Yes | Yes | Yes | Yes | Yes | Yes (unverified) | Its own ReplayGain modes | Enumerate and set | PulseAudio; native PipeWire only on 4.0-dev | LGPL-2.1+ engine, modules vary |
| Symphonia 0.6 + cpal 0.18 (own engine) | Own code; decoder trims for most formats, not AAC | Own code | Yes | AAC-LC only | Yes | Not in Symphonia; libopus adapter | Yes | Yes | Yes | Own code, exact | cpal enumerates | Native PipeWire, PulseAudio, ALSA | MPL-2.0 and Apache-2.0 |
| rodio 0.23 | Queue plays back to back | `Crossfade` source | Yes | AAC-LC | Yes | libopus feature | Yes | Yes | Yes | `amplify` | Through cpal | Through cpal | MIT or Apache-2.0 |
| miniaudio 0.11.26 | Yes, chained data sources | Own code, node graph | Yes | No | Yes | Extra, libopus | Extra, libvorbis | Yes | No | Own code | Enumerates | PulseAudio, ALSA, JACK; PipeWire only on the 0.12 dev branch | Public domain or MIT-0 |

## The webview: HTML audio element and Web Audio

These are three different engines. Electron ships its own Chromium, the same on Windows and Linux.
Tauri 2 uses the system webview: WebView2 (Chromium, from Edge) on Windows and WebKitGTK 4.1 on
Linux (<https://v2.tauri.app/start/prerequisites/>). A Tauri app that plays in the webview therefore
has two audio engines to test, and the Linux one changes with the user's distro.

**Formats.** Chromium decodes FLAC, MP3, Opus, PCM, Vorbis in MP4, Ogg, WebM and WAV containers.
AAC is a "proprietary codec, limited to Google Chrome" (<https://www.chromium.org/audio-video/>).
Electron builds with `proprietary_codecs = true` and `ffmpeg_branding = "Chrome"`
(<https://github.com/electron/electron/blob/main/build/args/all.gn>), so AAC plays in Electron.
ALAC is not on Chromium's list, so ALAC files need another decoder under Electron. WebView2's codec
list I did not find in a primary source; as a branded Chromium build it should match Chrome
(unverified), which still leaves ALAC out. WebKitGTK plays media through GStreamer (WebKit's source
has `platform/audio/gstreamer`, <https://github.com/WebKit/WebKit/tree/main/Source/WebCore/platform/audio/gstreamer>),
so its formats are whatever GStreamer plugins the machine has. Tauri's AppImage guide says an app
that plays audio must set `bundleMediaFramework` to ship those GStreamer files, that the flag is
"currently only fully supported on Ubuntu build systems", and that the "ugly" plugin set is hard to
distribute (<https://v2.tauri.app/distribute/appimage/>).

**Gapless.** One `<audio>` element per song cannot do it: JS starts the next element from an event
or a timer, and nothing in the element's API schedules a start on a sample. Three ways give real
gapless in a webview, all of them Wave's code:

1. Decode each song to an `AudioBuffer` with `decodeAudioData` and start it with
   `AudioBufferSourceNode.start(when)` on the context's clock. `decodeAudioData` "only works on
   complete file data" (<https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData>),
   so the whole song sits in memory as 32-bit float: 5 minutes of 44.1 kHz stereo is about 106 MB
   (44100 × 2 × 4 bytes × 300 s). Two songs are loaded around every change.
2. Media Source Extensions, appending each song into one timeline with `timestampOffset` and
   `appendWindow` to cut encoder delay and padding. Chrome's own article describes this for MP3 and
   AAC (<https://developer.chrome.com/blog/media-source-extensions-for-audio>). It needs the delay
   and padding of each file read by Wave's code, and MSE takes fewer containers than the element
   does (which ones in each webview: unverified).
3. Decode outside the webview (Rust or Node) and push PCM into an `AudioWorklet`. This is a native
   engine that uses the webview only as the sound card API, and it adds a copy across the process
   boundary.

**Crossfade and gain.** Web Audio does both well. A `GainNode` per voice takes any gain, above 1.0
too, and gain changes can be scheduled on the audio clock, so the phone's rule (gain switches on the
song's first sample, fade and gain multiply) maps directly. Two `<audio>` elements routed through
`MediaElementAudioSourceNode` give crossfade with streaming decode and low memory, but not gapless.

**Seek and position.** `HTMLMediaElement.currentTime` for elements, and for Web Audio the
context's `currentTime` plus `getOutputTimestamp()` and `outputLatency`. With buffers the position
is arithmetic on the context clock and is exact. Seeking a buffer source means starting a new
source at an offset.

**Device selection.** `HTMLMediaElement.setSinkId()` and, from Chrome 110,
`AudioContext.setSinkId()` (<https://developer.chrome.com/blog/audiocontext-setsinkid>). MDN marks
the AudioContext method experimental and not available in every browser
(<https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/setSinkId>). WebKit's source has
both (`HTMLMediaElement+AudioOutput.idl`, `AudioDestinationGStreamer`), but whether they are
enabled in the WebKitGTK a distro ships is unverified.

**PipeWire and PulseAudio.** The webview decides. I did not confirm from a primary source which
Linux backend current Chromium prefers (PulseAudio API, served by pipewire-pulse on PipeWire
systems, is the long-standing one; unverified for Electron 45). WebKitGTK uses GStreamer's sink
selection.

**Loudness measurement.** `decodeAudioData` or an `OfflineAudioContext` gives PCM, so a BS.1770
meter in TypeScript could run in a worker. The meter today is Kotlin; a TypeScript port could live
in Core (it has no dependencies to add).

**Licence and bundling.** Nothing extra to ship. Electron is MIT (v45.3.4, 2026-11-17,
<https://github.com/electron/electron/releases>) and carries Chromium's FFmpeg as a separate shared
library. Tauri uses what the system has.

**Prior art.** Feishin, an Electron music player (GPL-3.0, v1.17.0, 2026-09-15), ships two
backends, "MPV player backend" and "Web player backend", and asks the user for the path to an mpv
binary on first start (<https://github.com/jeffvli/feishin>). An Electron player with years of
users kept a native engine beside the web one.

## libmpv

mpv 0.42.0 was released on 2026-11-05 (<https://github.com/mpv-player/mpv/releases>). It decodes
through FFmpeg, so every format in story 8 plays, ALAC included.

**Gapless.** `--gapless-audio=<no|yes|weak>`, default `weak`: the audio device stays open between
files with the same format; `yes` keeps the first file's format and resamples the rest. The manual
says the feature "is implemented in a simple manner and relies on audio output device buffering",
so a slow-starting next file can leave a gap
(<https://github.com/mpv-player/mpv/blob/master/DOCS/man/options.rst>, `--gapless-audio`).
`--prefetch-playlist` opens the next entry early.

**Crossfade.** Not built in. The only issue with crossfade in its title, #4512 from 2017, is closed
without the feature (<https://github.com/mpv-player/mpv/issues/4512>). Wave's two-voice crossfade
would need two mpv instances with their volumes driven from outside, the same shape as the phone's
two ExoPlayers.

**Gain.** `--replaygain=<no|track|album>`, `--replaygain-preamp`, `--replaygain-clip` (default no:
mpv lowers the gain to prevent clipping) and `--replaygain-fallback` (same manual). mpv reads
`REPLAYGAIN_*` tags and Opus `R128_TRACK_GAIN`/`R128_ALBUM_GAIN`, converting R128 to the -18 LUFS
reference (<https://github.com/mpv-player/mpv/blob/master/demux/demux.c>, `decode_rgain`). That
covers Wave's tag path with a +4 dB preamp, but not Wave's own measurements, YouTube's value, the
typical gain or the automatic album rule, which Core decides. For those there is `--volume-gain=<db>`
(default range -96 to +12 dB). Whether a per-file `volume-gain` takes effect exactly on the first
sample of the next file in gapless playback is unverified and needs a test before relying on it.

**Seek and position.** `time-pos` (read and write), and `audio-pts`, which "takes into account the
audio driver delay" (<https://github.com/mpv-player/mpv/blob/master/DOCS/man/input.rst>). Precise
seeks are the default for audio-only files (`--hr-seek=default`).

**Device selection.** `--audio-device=<name>` and the `audio-device-list` property for the client
API. `--audio-exclusive` works with `wasapi` and `pipewire`.

**PipeWire and PulseAudio.** Native outputs for both (`pipewire`, `pulse`), plus `alsa` and
`wasapi` on Windows (<https://github.com/mpv-player/mpv/blob/master/DOCS/man/ao.rst>).

**Loudness measurement.** libmpv is a player, not a decoder library. Getting PCM out for the meter
is awkward (unverified whether an encode-to-pipe setup is practical); a separate decoder would do
the measuring.

**Licence.** mpv "as a whole is licensed under GPLv2+ by default" and is LGPLv2.1+ "if built
without using any GPL only files", with `-Dgpl=false`
(<https://github.com/mpv-player/mpv/blob/master/Copyright>). The FFmpeg it links must be an LGPL
build too (<https://ffmpeg.org/legal.html>). Windows binaries on mpv.io are "unofficial third-party
builds" (<https://mpv.io/installation/>); I did not check which licence mode those use. For Wave,
which has no licence file in the repo today, that means: build libmpv and FFmpeg in LGPL mode in CI
and ship them as DLLs or shared objects with their licence texts and source offer, or run a
separate `mpv` process the user installed, as Feishin does. Linking a GPL build into the app would
put the whole distributed app under GPL terms.

**Calling it.** Rust: `libmpv2` 7.0.1 (2026-11-07, <https://crates.io/crates/libmpv2>), and
`tauri-plugin-libmpv` 0.3.2 (2025-11-24, <https://crates.io/crates/tauri-plugin-libmpv>), which I
did not evaluate. Electron: a Node-API addon over the C client API, or a child process over mpv's
JSON IPC (Feishin uses a fork of `node-mpv`, per its `package.json`).

## GStreamer

Latest stable is 1.28.9, 2026-11-06 (<https://gstreamer.freedesktop.org/releases/>). The download
page lists 1.28.8 Windows installers for MSVC x86_64, x86 and arm64
(<https://gstreamer.freedesktop.org/download/>).

**Gapless.** `playbin3` emits `about-to-finish` "when the current uri is about to finish", and
setting the next URI there continues without a gap
(<https://gstreamer.freedesktop.org/documentation/playback/playbin3.html>).

**Crossfade.** No ready-made element in the player bins. Wave would build its own pipeline: two
decode branches into `audiomixer`
(<https://gstreamer.freedesktop.org/documentation/audiomixer/audiomixer.html>) with a volume per
input. With a custom pipeline, gapless is also Wave's job (concatenating decoded streams).

**Formats.** By plugin. FLAC, Vorbis, Opus
(<https://gstreamer.freedesktop.org/documentation/opus/opusdec.html>), MP3 and WAV are in the base
and good sets. AAC and ALAC come from gst-libav, the FFmpeg wrapper
(<https://gstreamer.freedesktop.org/documentation/libav/avdec_alac.html>). On Linux the user's
distro decides which sets are installed unless Wave bundles them.

**Gain.** `rgvolume` reads ReplayGain and R128 tags, has an album mode, and leaves limiting to
`rglimiter` (<https://gstreamer.freedesktop.org/documentation/replaygain/rgvolume.html>). For
Core's computed gain, a plain `volume` element per branch. `rganalysis` implements the older
ReplayGain analysis, not BS.1770, so Wave's meter would run on PCM pulled through an `appsink`.

**Seek and position.** Position and seek queries are in nanoseconds on the pipeline clock.

**Device selection.** `GstDeviceMonitor` lists devices and builds a sink for one
(<https://gstreamer.freedesktop.org/documentation/gstreamer/gstdevicemonitor.html>).

**PipeWire and PulseAudio.** `pulsesink`
(<https://gstreamer.freedesktop.org/documentation/pulseaudio/pulsesink.html>) and `pipewiresink`,
which ships with PipeWire, not GStreamer
(<https://gitlab.freedesktop.org/pipewire/pipewire/-/tree/master/src/gst>). Windows has
`wasapi2sink` (<https://gstreamer.freedesktop.org/documentation/wasapi2/wasapi2sink.html>).

**Licence.** "GStreamer is a plugin-based framework licensed under the LGPL"; plugins that wrap GPL
libraries exist, and patent-encumbered ones sit in the ugly set
(<https://gstreamer.freedesktop.org/documentation/licensing.html>). Wave would pick a plugin list
and check each one.

**Bundling and calling.** Linux: distro packages, already present on any machine that runs a Tauri
app, since WebKitGTK depends on GStreamer. Windows: Wave ships a subset of the MSVC runtime, dozens
of DLLs plus plugins (size unverified). Rust bindings are `gstreamer` 0.25.4 (2026-09-21,
<https://crates.io/crates/gstreamer>). From Electron it would be a Node-API addon; I found no
maintained Node binding worth naming (unverified).

## libVLC

Stable VLC is 3.0.24 (<https://www.videolan.org/vlc/>). VLC 4.0 is unreleased: `NEWS` on master
still reads "Changes between 3.0.x and 4.0.0-dev"
(<https://github.com/videolan/vlc/blob/master/NEWS>).

**Gapless.** VLC's tracker issue #549, "Gapless playback", has been open since 2006-02-13
(<https://code.videolan.org/videolan/vlc/-/issues/549>). Press coverage says VLC 4's new player
enables gapless; I found no primary source confirming it works in current 4.0 builds (unverified).

**Crossfade.** None. Two media players with volumes driven from outside, as with mpv.

**Formats.** VLC's own and FFmpeg decoders cover story 8 (ALAC through FFmpeg; not checked against
a codec list, unverified).

**Gain.** Options `audio-replay-gain-mode`, `-preamp`, `-default` and `-peak-protection`
(<https://github.com/videolan/vlc/blob/3.0.x/src/libvlc-module.c>). They follow tags. A per-item
arbitrary gain with boost on the song boundary is not something the libVLC API offers directly
(unverified).

**Seek and position.** `libvlc_media_player_get_time()` in milliseconds. How often VLC 3 updates
that value I did not confirm; reports of coarse steps are unverified.

**Device selection.** `libvlc_audio_output_device_enum()` and `libvlc_audio_output_device_set()`
(<https://github.com/videolan/vlc/blob/master/include/vlc/libvlc_media_player.h>).

**PipeWire and PulseAudio.** VLC 3 outputs to PulseAudio and ALSA. "Add native PipeWire output" is
listed under the 4.0 changes in `NEWS`, so 3.0 reaches PipeWire through pipewire-pulse.

**Licence.** The engine, libVLC and libVLCcore, moved to LGPLv2.1+ in 2011
(<https://www.videolan.org/press/lgpl-libvlc.html>). Individual modules can be GPL; which ones a
music player needs was not checked.

**Bundling and calling.** The libvlc DLLs plus a plugins directory. The Rust crate `vlc-rs` on
crates.io is 0.3.0 from 2018 (<https://crates.io/crates/vlc-rs>), so bindings would be Wave's.

With gapless missing on the stable line, libVLC is the weakest of the three "whole player"
libraries for Wave.

## Rust: Symphonia with cpal, and rodio

**Symphonia** 0.6.1 (2026-08-13, MPL-2.0, <https://github.com/pdeljanov/Symphonia>) is a pure Rust
demuxer and decoder set. From its README tables:

- Decoders: MP3 "Excellent", FLAC "Excellent", Vorbis "Excellent", PCM "Excellent", ALAC "Great",
  AAC-LC "Great". HE-AAC and HE-AACv2 have no status. Opus has no status either: the
  `symphonia-codec-opus` directory is "a placeholder crate for Project Symphonia's work-in-progress
  Opus decoder" and is not on crates.io.
- Containers: Ogg, WAV, MKV/WebM, ISO/MP4, AIFF, CAF.
- Gapless column: yes for MP3, FLAC, Vorbis, ALAC, PCM, Ogg and WAV; **no for AAC-LC and for the
  MP4 container**. Gapless "requires support from both the demuxer and decoder", so for AAC in M4A
  Wave would trim encoder delay and padding itself. YouTube downloads on the phone are M4A, so this
  gap matters.

Opus needs libopus (C, BSD, <https://opus-codec.org/license/>) through
`symphonia-adapter-libopus` 0.3.0 (2026-05-16, <https://github.com/aschey/symphonia-adapters>),
which plugs into Symphonia's codec registry.

**cpal** 0.18.2 (2026-08-16, Apache-2.0, <https://github.com/RustAudio/cpal>) is the output layer:
WASAPI on Windows (ASIO optional), ALSA on Linux, and PipeWire (0.3.53 or newer), PulseAudio and
JACK hosts behind feature flags. Its README warns that with PipeWire or PulseAudio running, the
ALSA `default` device is held and a second stream fails with `DeviceBusy`, and recommends the native
`pipewire` or `pulseaudio` features. It enumerates hosts, devices and their configurations, so
device selection is available. Each output callback carries a timestamp with the predicted playback
instant (<https://docs.rs/cpal/latest/cpal/struct.OutputStreamTimestamp.html>), which is what an
accurate position needs.

**An own engine on these two** is the option with the most code and the most control. Wave would
write: a decode thread per voice feeding a ring buffer, a mixer in the output callback, resampling
when a file's rate differs from the device's, the crossfade curves, the gain stage and the position
clock. In exchange each phone rule maps one to one: gain switches on the exact sample, two voices
overlap with independent volumes, position is frames played minus latency, and the same decoders
feed the loudness meter (the `ebur128` crate, 0.1.11, 2026-10-26, is a Rust BS.1770 implementation,
<https://crates.io/crates/ebur128>; not evaluated against Wave's meter).

**rodio** 0.23.0 (2026-10-11, MIT or Apache-2.0, <https://github.com/RustAudio/rodio>) sits on
both. It decodes with Symphonia by default, has a queue that plays sources back to back, `Fade` and
`Crossfade` sources, `try_seek`, `get_pos`, resampling, and since 0.22.2 "Opus support via
`symphonia-adapter-libopus`" (its CHANGELOG). Its decoder builder has `gapless` on by default
(<https://github.com/RustAudio/rodio/blob/master/src/decoder/builder.rs>). On Linux it tries
PipeWire, then PulseAudio, then ALSA; the PulseAudio feature is on by default and pure Rust, the
PipeWire one needs `libpipewire-0.3-dev` at build time. Two cautions. The README opens with a
warning: "We are currently rewriting Rodio's core audio engine. The current state should be working
but under documented", tracked in <https://github.com/RustAudio/rodio/issues/901>, and each of the
last releases has breaking API changes. And whether its queue changes songs on the exact sample
with a per-song gain, the way `GainStage` does, is unverified; it needs a test with a gapless album.

**Other Rust.** `kira` 0.12.6 (2026-10-28, <https://github.com/tesselode/kira>) is a game audio
library with streaming sounds and tweened volumes; I did not check it for gapless queues. FFmpeg
through Rust bindings would replace Symphonia where its gaps hurt (Opus, HE-AAC, AAC gapless), at
the cost of shipping LGPL shared libraries (<https://ffmpeg.org/legal.html>).

**Licence.** MPL-2.0 is file-level copyleft: Wave can link Symphonia statically into a closed or
differently licensed binary and must publish only changes to Symphonia's own files. Apache-2.0 and
MIT need their notices shipped. libopus is BSD. None of this constrains a public repo.

**Bundling and calling.** Under Tauri it is a crate in the app's own Rust process, with commands
and events to the webview. Under Electron it is a Node-API addon (for example built with napi-rs)
or a sidecar process. Under React Native for Windows it would be a native module over a C ABI.
Everything links statically except the PipeWire client library on Linux.

## miniaudio

miniaudio 0.11.26 (2026-10-31, <https://github.com/mackron/miniaudio>) is one C file with device
I/O, decoders, a resampler and a mixing graph.

- **Formats.** "Built-in support for WAV, FLAC, and MP3". Vorbis and Opus come from
  `extras/decoders/libvorbis` and `extras/decoders/libopus`. There is no AAC and no ALAC decoder,
  so M4A files need a custom decoding backend wrapping something else. That is the main gap.
- **Gapless.** `ma_data_source_set_next()` chains decoders so one runs into the next
  (`miniaudio.h`, data source section).
- **Crossfade and gain.** Its node graph and per-sound volume make both possible in Wave's code.
- **Device selection.** It enumerates playback devices per backend.
- **Linux.** Backends are PulseAudio, ALSA and JACK. A PipeWire backend exists only on the
  `dev-0.12` branch (issue #1104 is titled "[dev-0.12] Segmentation fault ... when using the
  PipeWire backend", <https://github.com/mackron/miniaudio/issues/1104>). Version 0.11 reaches
  PipeWire through pipewire-pulse, and its source carries several workarounds marked "Bug in
  PipeWire".
- **Licence.** "Public domain or MIT No Attribution". Nothing to ship.
- **Calling it.** C from any stack. The `miniaudio` crate on crates.io is 0.10.0 from 2020
  (<https://crates.io/crates/miniaudio>), so Rust would bind it itself.

It could also serve only as the output layer under another decoder, the role cpal plays above.

## Other options looked at

- **Windows.Media.Playback** (WinRT), the natural engine under React Native for Windows.
  `MediaPlaybackList` items "are rendered using gapless playback", using MP3 and AAC metadata for
  delay and padding
  (<https://learn.microsoft.com/en-us/uwp/api/windows.media.playback.mediaplaybacklist>), and the
  codec table lists ALAC and FLAC decoders
  (<https://learn.microsoft.com/en-us/windows/uwp/audio-video-camera/supported-codecs>). Opus and
  Vorbis support there is unverified. It is Windows only, so Linux would need a second engine.
- **BASS.** Plays everything with add-ons, but it "is free for non-commercial use" and otherwise
  needs a paid licence (<https://www.un4seen.com/bass.html>). It is closed source, a poor fit for a
  public repo.
- **FFmpeg alone.** A decoder, not a player: it needs an output layer (cpal, miniaudio) and the same
  engine code as the Symphonia route.

## Which options fit which stack

**Electron** (v45.3.4). The webview engine is the same Chromium on both systems, with AAC included,
so Web Audio is a real candidate here: buffers for gapless (at about 106 MB per 5-minute song),
GainNodes for crossfade and gain, `setSinkId` for devices. ALAC is the format it cannot play.
A native engine arrives as a Node-API addon or a child process: libmpv or a spawned `mpv` (Feishin's
route), GStreamer, or the Rust engine compiled as an addon. A child process keeps a GPL mpv outside
the app's binary.

**Tauri 2** (tauri 2.12.6, 2026-11-16). The Rust options are in-process and need no bridge: the
Symphonia and cpal engine, rodio, `libmpv2`, or `gstreamer`. Playing in the webview is the weak
route here, because WebView2 and WebKitGTK are different engines with different codecs, WebKitGTK's
depend on the user's GStreamer plugins, and `setSinkId` on WebKitGTK is unverified. On Linux,
GStreamer is already installed wherever the app runs, which lowers its bundling cost there but not
on Windows.

**React Native desktop.** `react-native-windows` 0.85.0 (2026-10-20) is "a framework for building
native Windows apps with React" (<https://github.com/microsoft/react-native-windows>). I found no
Linux target from Microsoft or Meta; the Linux projects a search turned up are third-party and I did
not assess them (unverified). There is no webview, so the HTML and Web Audio options do not exist.
A native module would wrap Windows.Media.Playback (Windows only) or one of the C or Rust engines
for both systems.

**Across stacks.** Three findings hold whichever stack wins:

1. No ready-made player gives Wave's crossfade. mpv, libVLC and GStreamer's `playbin3` all need two
   instances or a custom mix, as the phone needed two ExoPlayers. Only Web Audio, a custom
   GStreamer pipeline and an own engine mix two voices inside one output.
2. The engines' ReplayGain features are mostly beside the point, because Core already decides each
   song's gain. What matters is a per-item gain with boost that lands on the song boundary. Web
   Audio and an own engine give that exactly. For mpv (`volume-gain`) and rodio it needs a test.
3. The loudness meter needs fast decode to PCM. Web Audio, Symphonia, FFmpeg, GStreamer (`appsink`)
   and miniaudio provide it; libmpv and libVLC do not in any convenient way, so they would bring a
   second decoder with them.

## Open questions for the deciding session

- Does desktop stream YT Music, or only play files? HTTP input is free with mpv, GStreamer and the
  webview, and is extra code in an own Rust engine.
- Is ALAC required on desktop? It rules out Chromium's decoders and miniaudio's.
- Which licence will Wave's repo carry? It has none today, and that decides whether a GPL build of
  mpv can be linked or must stay a separate process.
- Tests worth running before choosing: a gapless album in AAC M4A through Symphonia; per-file
  `volume-gain` across an mpv gapless boundary; rodio's queue with per-song `amplify` on a gapless
  album; memory of the Web Audio buffer route on a long FLAC.
