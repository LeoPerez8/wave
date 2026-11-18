# Desktop: AAC-in-M4A gapless through Symphonia and cpal

Spike 16 of the desktop wayfinder. Question: can the decided engine (ADR 0001: Symphonia decoding,
cpal output, in a napi-rs addon) play an AAC M4A album gaplessly, with encoder delay and padding
trimmed from `iTunSMPB` or `edts`/`elst`, and a per-song gain switched on the exact boundary
sample? Measured on 2026-11-18 on Windows 11 (WASAPI) and under WSLg (Ubuntu 26.04, WSLg 1.0.79,
PulseAudio). Throwaway code: `research/aac-gapless-spike/`.

## Answer

Yes, but the trimming is Wave's code, not Symphonia's. Symphonia 0.6.1 decodes AAC-LC in M4A
correctly and fast, and it hands back every priming and padding frame untouched. About 40 lines of
Rust that read the delay and length from `elst` (or `iTunSMPB`) and cut the decoded PCM give a
sample-exact album, matching ffmpeg's decode to within 4.5e-7. A per-song gain applied in the cpal
callback switches on the first sample of each song, with zero mismatching samples and no underruns
on both systems. No other AAC decoder is needed for gapless.

## What Symphonia 0.6.1 does with an M4A

Read from the crate source and confirmed by the measurements below.

- The `isomp4` demuxer parses `edts`/`elst` into an atom and then ignores it. `demuxer.rs` says:
  "Since edits are not currently supported, this is the duration of all samples that will be
  yielded. TODO: Support edits."
- `Track::delay` and `Track::padding` stay `None`. `Track::num_frames` is the `stts` total, so it
  includes priming and padding (178,176 for a song of 176,733 frames). Every `Packet` has
  `trim_start = trim_end = 0`.
- The AAC decoder has no trimming either. In 0.6 the decoder applies a packet's trims (Vorbis does,
  `buf.trim(packet.trim_start, packet.trim_end)`), but nothing upstream sets them for MP4.
- `iTunSMPB` is visible as a raw metadata tag (key contains `iTunSMPB`, value is the usual hex
  string). The `elst` atom is not public, so Wave reads it with a tiny box walker
  (`moov/trak/edts/elst`, plus `mvhd` and `mdhd` timescales).
- The README agrees: AAC-LC and ISO/MP4 are both "No" in its Gapless columns
  (<https://github.com/pdeljanov/Symphonia>).
- The decoder itself adds no delay of its own: the untrimmed output lags the source by exactly the
  encoder's priming (1024 frames for ffmpeg's encoder), the same as ffmpeg's decoder.

## Test album

No real gapless AAC album was on the machine, so I made one (`gen_album.py`). One continuous
signal, 44.1 kHz stereo: an exponential sweep from 60 Hz to 6 kHz on the left and a 441 Hz sine on
the right, cut at known samples into four songs of 176,733, 132,301, 221,277 and 89,223 frames
(none a multiple of 1024). Each song was encoded with ffmpeg's native AAC encoder (build
N-129000, 256 kb/s, priming 1024) in three variants:

- `elst`: ffmpeg's default, the edit list carries priming and length, no `iTunSMPB`.
- `smpb`: no edit list (`-use_editlist 0`), `iTunSMPB` written with mutagen.
- `both`: edit list and `iTunSMPB`, as iTunes writes them.

The source PCM is the reference, so every check is by sample counts and correlation, not by ear.

## Results

### Decoding and trimming (same on Windows and WSLg)

| Song | Source frames | Symphonia decoded | Delay / kept / padding (elst or iTunSMPB) | After trim | Lag vs source |
| --- | --- | --- | --- | --- | --- |
| 1 | 176,733 | 178,176 | 1024 / 176,733 / 419 | 176,733 | 0 |
| 2 | 132,301 | 134,144 | 1024 / 132,301 / 819 | 132,301 | 0 |
| 3 | 221,277 | 223,232 | 1024 / 221,277 / 931 | 221,277 | 0 |
| 4 | 89,223 | 91,136 | 1024 / 89,223 / 889 | 89,223 | 0 |

- `elst` and `iTunSMPB` gave identical values on every song, and either alone was enough.
- Untrimmed, the album is 7,154 frames (162 ms) longer than the source: three audible gaps of
  silence plus a misaligned start. Trimmed, it is 619,534 frames, exactly the source.
- Symphonia plus Wave's trim against ffmpeg's own decode of the `elst` files (ffmpeg honours edit
  lists): same length, largest difference 4.5e-7 (about -127 dBFS), float rounding.
- Error against the source is 0.00125 RMS across the album and 0.0045 to 0.0066 RMS within 256
  frames of each joint. ffmpeg's decode has exactly the same figures, so this is the encoder
  coding each song separately (no lookahead across files), not the decoder or the trim. A real album
  encoded per song carries the same thing; no player can remove it.
- Decode speed: 160× to 460× real time per song on this machine, so the loudness meter can decode
  whole files off the playback path.
- Aside: ffmpeg's decoder misreads the `smpb` variant (no edit list) and returns 419 to 931 frames
  too few per song. Using ffmpeg would not by itself make AAC gapless.

### Playback through cpal with a gain per song

The `play` mode decodes and trims the album in a thread, sends 2048-frame chunks tagged with their
song through a channel, and the cpal callback multiplies each sample by its song's gain (here -20,
-14, -26 and -17 dB) and copies what it wrote to a capture. The capture is then compared with the
trimmed decode times the gain.

| | Windows 11 | WSLg |
| --- | --- | --- |
| cpal host and device | WASAPI, USB speakers via S/PDIF, mix format 48 kHz f32 | PulseAudio (cpal's pure-Rust host), "RDP Sink", 44.1 kHz |
| Stream opened | 44.1 kHz f32; WASAPI resamples (cpal sets `AUTOCONVERTPCM`) | 44.1 kHz f32 |
| Frames per callback | 441 to 1,036 (asking for a fixed 128 changed nothing) | 2,184 to 88,200 by default; 2,050 to 4,096 with `BufferSize::Fixed(2048)` |
| Underruns | 0 | 0 |
| Frames written vs album | 619,534 of 619,534 | 619,534 of 619,534 |
| Samples differing from decode × gain | 0 | 0 |
| Gain at the last frame of song n / first frame of song n+1 | 0.1000 / 0.1995, 0.1995 / 0.0501, 0.0501 / 0.1413 | same |

All three variants (`elst`, `smpb`, `both`) gave the same playback result on both systems.

The gain switches mid-callback on the song's first frame because chunks never span two songs. That
is the whole design rule for Wave's engine: carry the song identity with the PCM up to the point
where gain is applied, never a "current song" flag set from outside the audio thread.

## What Wave's engine has to do for AAC

1. Read `elst` first (it is the container's own field, and ffmpeg follows it), else `iTunSMPB`,
   else play untrimmed. Real files where the two disagree were not tested.
2. Drop the first `delay` decoded frames and stop after `frames`; the decoder needs no other help.
   Do this in the decode thread, before the PCM reaches the queue.
3. Take the song's length from the trimmed count, not from `Track::num_frames`, which is about 33 ms
   long per song.
4. Seeking: add `delay` to the target, seek with `SeekMode::Accurate`, decode and discard up to the
   exact frame (AAC needs one frame of pre-roll for the overlap). Not measured in this spike.
5. When Symphonia gains edit list support, its packets would carry `trim_start`/`trim_end` and this
   code would see the trims and skip its own. Worth a check on each Symphonia upgrade.

## If Symphonia falls short

For gapless it does not: the gap is metadata handling, closed by Wave's own trim above. The
alternatives, and their licences for a GPL-3.0 combined work, for the record:

- **Trim in Wave's engine** (chosen): no new dependency. Symphonia is MPL-2.0, which is
  GPL-compatible (MPL-2.0 §3.3).
- **fdk-aac** (through `symphonia-adapter-fdk-aac`, listed in Symphonia's README): the only route to
  HE-AAC and HE-AACv2, which Symphonia does not decode. Its licence forbids charging copyright fees
  and grants no patent licence (its `NOTICE`, <https://github.com/mstorsjo/fdk-aac/blob/master/NOTICE>),
  and FFmpeg's `configure` lists `libfdk_aac` among the nonfree libraries that cannot be combined
  with GPL code (`EXTERNAL_LIBRARY_NONFREE_LIST`). Not usable in a GPL-3.0 Wave.
- **FFmpeg for AAC only** (libavcodec and libavformat): LGPL-2.1+ when built without `--enable-gpl`
  and `--enable-nonfree` (<https://ffmpeg.org/legal.html>), which a GPL-3.0 program may use. It
  decodes HE-AAC and honours edit lists, at the cost of shipping and building C libraries per OS.
  Worth it only if HE-AAC files turn up in users' libraries.

## Limits of this spike

- A synthetic album from one encoder (ffmpeg, priming 1024). Apple's encoder primes 2112; since
  Symphonia's untrimmed output matched ffmpeg's to 4.5e-7 and ffmpeg trims Apple files by their
  `elst`, the same trim should hold, but no iTunes-encoded album was tested.
- The check is on what the cpal callback wrote, not on the device's output after WASAPI's resampler
  or PulseAudio. A loopback capture would add resampling and make per-sample checks meaningless.
- The spike decodes each song whole before playing, to keep the comparison simple. A streaming
  engine applies the same trim per packet.
- HE-AAC, seeking and crossfade were not tested.

## Environment notes

- Rust was not installed. I installed rustup (stable 1.100.0, user scope) on Windows and in WSL.
  The machine has no MSVC Build Tools. The `x86_64-pc-windows-gnu` toolchain lacks the `dlltool`
  that cpal's `windows` crates need; with LLVM's `dlltool` added it linked, but the binary crashed
  at start. What worked: the `x86_64-pc-windows-gnullvm` target linked with llvm-mingw 20261104
  (`CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_LINKER=x86_64-w64-mingw32-clang`). CI should use MSVC.
- WSL had no `libasound2-dev` or `pkg-config` and no sudo. cpal on Linux always links ALSA, so I
  unpacked `libasound2-dev` and `pkgconf` with `apt-get download` into a local prefix.
- cpal's pure-Rust PulseAudio host (feature `pulseaudio`, crate `pulseaudio` 0.3.2) was kicked by
  WSLg's server ("protocol error") because no cookie file exists; any 256-byte file in
  `PULSE_COOKIE` fixes it. Wave's engine should create or tolerate a missing cookie on WSLg.

## Reproducing

```sh
cd research/aac-gapless-spike
python -I gen_album.py <ffmpeg> <album_dir>          # writes src/, elst/, smpb/, both/
cargo build --release                                # Windows: --target x86_64-pc-windows-gnullvm
target/release/aac_gapless_spike analyze <album_dir>/src <album_dir>/both
target/release/aac_gapless_spike play <album_dir>/src <album_dir>/both -20 -14 -26 -17
# WSLg: cargo build --release --features pulse; PULSE_COOKIE=<256-byte file>; BUF=2048 optional
DUMP=sym.wav target/release/aac_gapless_spike analyze ...; python -I compare.py <dir> <src> elst
```

Versions: symphonia 0.6.1, cpal 0.18.2, hound 3.5.1, rustc 1.100.0, ffmpeg N-129000-g64f6bcffaf.
