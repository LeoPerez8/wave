//! Throwaway spike: does Symphonia 0.6 play an AAC M4A album gaplessly, and can a per-song gain
//! switch on the exact boundary sample through cpal?
//!
//!   analyze <src_dir> <m4a_dir>             decode, trim, compare against the source PCM
//!   play <src_dir> <m4a_dir> <gain_db>...   play the album through cpal, capture what the
//!                                           callback wrote, check the boundaries and gains
//!
//! `src_dir` holds 01.wav.. (the PCM the album was encoded from), `m4a_dir` holds 01.m4a..

use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Instant;

use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::{MetadataOptions, RawValue};

// ---------------------------------------------------------------------------------------------
// Gapless info, from the file itself (what Wave's engine would have to do).

#[derive(Debug, Clone, Copy)]
struct Gapless {
    delay: u64,
    /// Number of playable frames.
    frames: u64,
    source: &'static str,
}

/// Parse `iTunSMPB`: " 00000000 DDDDDDDD PPPPPPPP LLLLLLLLLLLLLLLL ...".
fn parse_smpb(s: &str) -> Option<Gapless> {
    let f: Vec<&str> = s.split_whitespace().collect();
    if f.len() < 4 {
        return None;
    }
    let delay = u64::from_str_radix(f[1], 16).ok()?;
    let frames = u64::from_str_radix(f[3], 16).ok()?;
    Some(Gapless { delay, frames, source: "iTunSMPB" })
}

/// Minimal box walker: moov/trak/edts/elst (first entry: media_time, segment_duration), with
/// mvhd timescale for the segment duration and mdhd timescale for media_time.
fn parse_elst(path: &Path) -> Option<Gapless> {
    let data = std::fs::read(path).ok()?;
    fn boxes(d: &[u8]) -> Vec<(&[u8], &[u8])> {
        let mut out = vec![];
        let mut i = 0;
        while i + 8 <= d.len() {
            let mut size = u32::from_be_bytes(d[i..i + 4].try_into().unwrap()) as usize;
            let kind = &d[i + 4..i + 8];
            let mut hdr = 8;
            if size == 1 {
                size = u64::from_be_bytes(d[i + 8..i + 16].try_into().unwrap()) as usize;
                hdr = 16;
            } else if size == 0 {
                size = d.len() - i;
            }
            if size < hdr || i + size > d.len() {
                break;
            }
            out.push((kind, &d[i + hdr..i + size]));
            i += size;
        }
        out
    }
    let top = boxes(&data);
    let moov = top.iter().find(|(k, _)| *k == b"moov")?.1;
    let moov_boxes = boxes(moov);
    let mvhd = moov_boxes.iter().find(|(k, _)| *k == b"mvhd")?.1;
    let movie_ts = if mvhd[0] == 1 {
        u32::from_be_bytes(mvhd[20..24].try_into().unwrap())
    } else {
        u32::from_be_bytes(mvhd[12..16].try_into().unwrap())
    } as u64;
    let trak = moov_boxes.iter().find(|(k, _)| *k == b"trak")?.1;
    let trak_boxes = boxes(trak);
    let mdia = boxes(trak_boxes.iter().find(|(k, _)| *k == b"mdia")?.1);
    let mdhd = mdia.iter().find(|(k, _)| *k == b"mdhd")?.1;
    let media_ts = if mdhd[0] == 1 {
        u32::from_be_bytes(mdhd[20..24].try_into().unwrap())
    } else {
        u32::from_be_bytes(mdhd[12..16].try_into().unwrap())
    } as u64;
    let edts = trak_boxes.iter().find(|(k, _)| *k == b"edts")?.1;
    let elst = boxes(edts).into_iter().find(|(k, _)| *k == b"elst")?.1;
    let version = elst[0];
    let count = u32::from_be_bytes(elst[4..8].try_into().unwrap());
    if count == 0 {
        return None;
    }
    let e = &elst[8..];
    let (seg_dur, media_time) = if version == 1 {
        (
            u64::from_be_bytes(e[0..8].try_into().unwrap()),
            i64::from_be_bytes(e[8..16].try_into().unwrap()),
        )
    } else {
        (
            u32::from_be_bytes(e[0..4].try_into().unwrap()) as u64,
            i32::from_be_bytes(e[4..8].try_into().unwrap()) as i64,
        )
    };
    if media_time < 0 {
        return None;
    }
    // Segment duration is in movie timescale; convert to media (sample) timescale.
    let frames = (seg_dur as u128 * media_ts as u128 / movie_ts as u128) as u64;
    Some(Gapless { delay: media_time as u64, frames, source: "elst" })
}

// ---------------------------------------------------------------------------------------------
// Decoding with Symphonia.

struct Decoded {
    /// Interleaved stereo f32, untrimmed: everything the decoder produced.
    pcm: Vec<f32>,
    channels: usize,
    rate: u32,
    sym_num_frames: Option<u64>,
    sym_delay: Option<u32>,
    sym_padding: Option<u32>,
    smpb_tag: Option<String>,
    trims_seen: (u64, u64),
}

fn decode(path: &Path) -> Decoded {
    let mss = MediaSourceStream::new(Box::new(File::open(path).unwrap()), Default::default());
    let mut hint = Hint::new();
    hint.with_extension("m4a");
    let mut format = symphonia::default::get_probe()
        .probe(&hint, mss, FormatOptions::default(), MetadataOptions::default())
        .expect("probe");

    // Look for iTunSMPB in the metadata Symphonia exposes.
    let mut smpb_tag = None;
    if let Some(rev) = format.metadata().current() {
        for tag in &rev.media.tags {
            if tag.raw.key.contains("iTunSMPB") {
                smpb_tag = Some(match &tag.raw.value {
                    RawValue::String(s) => s.to_string(),
                    RawValue::Binary(b) => String::from_utf8_lossy(b).to_string(),
                    other => format!("{other:?}"),
                });
            }
        }
    }

    let track = format.default_track(TrackType::Audio).expect("audio track").clone();
    let params = track.codec_params.as_ref().unwrap().audio().unwrap().clone();
    let mut dec = symphonia::default::get_codecs()
        .make_audio_decoder(&params, &AudioDecoderOptions::default())
        .expect("decoder");

    let mut pcm: Vec<f32> = Vec::new();
    let mut tmp: Vec<f32> = Vec::new();
    let mut channels = 0;
    let mut rate = 0;
    let mut trims = (0u64, 0u64);
    while let Ok(Some(pkt)) = format.next_packet() {
        if pkt.track_id != track.id {
            continue;
        }
        trims.0 += pkt.trim_start.get();
        trims.1 += pkt.trim_end.get();
        let buf = dec.decode(&pkt).expect("decode");
        channels = buf.spec().channels().count();
        rate = buf.spec().rate();
        tmp.clear();
        buf.copy_to_vec_interleaved(&mut tmp);
        pcm.extend_from_slice(&tmp);
    }
    Decoded {
        pcm,
        channels,
        rate,
        sym_num_frames: track.num_frames,
        sym_delay: track.delay,
        sym_padding: track.padding,
        smpb_tag,
        trims_seen: trims,
    }
}

fn read_wav(path: &Path) -> Vec<f32> {
    let mut r = hound::WavReader::open(path).unwrap();
    r.samples::<i16>().map(|s| s.unwrap() as f32 / 32768.0).collect()
}

fn tracks(src: &Path, m4a: &Path) -> Vec<(PathBuf, PathBuf)> {
    let mut v = vec![];
    for i in 1.. {
        let s = src.join(format!("{i:02}.wav"));
        let m = m4a.join(format!("{i:02}.m4a"));
        if !s.exists() || !m.exists() {
            break;
        }
        v.push((s, m));
    }
    v
}

/// Lag (in frames) of `dec` relative to `src` on the left channel, by brute-force
/// cross-correlation over the first `win` frames.
fn best_lag(src: &[f32], dec: &[f32], ch: usize, max_lag: usize, win: usize) -> (i64, f64) {
    let mut best = (0i64, f64::MIN);
    for lag in 0..=max_lag {
        let mut acc = 0.0f64;
        let mut ns = 0.0f64;
        let mut nd = 0.0f64;
        for n in 0..win {
            let a = src[n * ch] as f64;
            let b = dec[(n + lag) * ch] as f64;
            acc += a * b;
            ns += a * a;
            nd += b * b;
        }
        let c = acc / (ns.sqrt() * nd.sqrt() + 1e-12);
        if c > best.1 {
            best = (lag as i64, c);
        }
    }
    best
}

fn gapless_for(m4a: &Path, d: &Decoded) -> Option<Gapless> {
    d.smpb_tag.as_deref().and_then(parse_smpb).or_else(|| parse_elst(m4a))
}

/// Decode and trim every track, returning (trimmed interleaved pcm, rate) per track.
fn decode_album(list: &[(PathBuf, PathBuf)]) -> Vec<(Vec<f32>, u32, usize)> {
    list.iter()
        .map(|(_, m)| {
            let d = decode(m);
            let g = gapless_for(m, &d).expect("no gapless info");
            let ch = d.channels;
            let start = g.delay as usize * ch;
            let end = ((g.delay + g.frames) as usize * ch).min(d.pcm.len());
            (d.pcm[start..end].to_vec(), d.rate, ch)
        })
        .collect()
}

fn analyze(src: &Path, m4a: &Path) {
    let list = tracks(src, m4a);
    let mut album_src: Vec<f32> = vec![];
    let mut album_raw: Vec<f32> = vec![];
    let mut album_trim: Vec<f32> = vec![];
    let mut bounds = vec![];
    let mut ch = 2;
    for (s, m) in &list {
        let t0 = Instant::now();
        let d = decode(m);
        let dt = t0.elapsed();
        let pcm_src = read_wav(s);
        ch = d.channels;
        let src_frames = pcm_src.len() / ch;
        let raw_frames = d.pcm.len() / ch;
        let smpb = d.smpb_tag.as_deref().and_then(parse_smpb);
        let elst = parse_elst(m);
        let g = smpb.or(elst);
        println!("== {}", m.display());
        println!(
            "  symphonia track: num_frames={:?} delay={:?} padding={:?}; packet trims seen start={} end={}; iTunSMPB tag visible={}",
            d.sym_num_frames,
            d.sym_delay,
            d.sym_padding,
            d.trims_seen.0,
            d.trims_seen.1,
            d.smpb_tag.is_some()
        );
        println!("  own parse: iTunSMPB={smpb:?} elst={elst:?}");
        println!(
            "  source frames={src_frames} decoded (untrimmed) frames={raw_frames} rate={} decode time={:.1} ms ({:.0}x realtime)",
            d.rate,
            dt.as_secs_f64() * 1000.0,
            (raw_frames as f64 / d.rate as f64) / dt.as_secs_f64()
        );
        let (lag, corr) = best_lag(&pcm_src, &d.pcm, ch, 3000, 8192);
        println!("  untrimmed decode lags source by {lag} frames (corr {corr:.5})");
        let g = g.expect("no gapless info");
        let start = g.delay as usize * ch;
        let end = ((g.delay + g.frames) as usize * ch).min(d.pcm.len());
        let trimmed = &d.pcm[start..end];
        let (lag2, corr2) = best_lag(&pcm_src, trimmed, ch, 64, 8192);
        println!(
            "  trimmed by {} ({} delay, {} kept, {} dropped at end): frames={} (source {}), lag {lag2} (corr {corr2:.5})",
            g.source,
            g.delay,
            g.frames,
            raw_frames as u64 - g.delay - g.frames,
            trimmed.len() / ch,
            src_frames
        );
        album_src.extend_from_slice(&pcm_src);
        album_raw.extend_from_slice(&d.pcm);
        album_trim.extend_from_slice(trimmed);
        bounds.push(album_src.len() / ch);
    }
    bounds.pop();

    if let Ok(p) = std::env::var("DUMP") {
        let spec = hound::WavSpec {
            channels: ch as u16,
            sample_rate: 44_100,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let mut w = hound::WavWriter::create(p, spec).unwrap();
        for s in &album_trim {
            w.write_sample(*s).unwrap();
        }
        w.finalize().unwrap();
    }

    // Error around each boundary vs. elsewhere (trimmed album vs. source album).
    if album_trim.len() != album_src.len() {
        println!("ALBUM LENGTH MISMATCH: trimmed {} vs source {}", album_trim.len() / ch, album_src.len() / ch);
    }
    let n = album_src.len().min(album_trim.len()) / ch;
    let err = |a: usize, b: usize| -> (f64, f64) {
        let mut mx = 0.0f64;
        let mut ss = 0.0f64;
        for i in a * ch..b * ch {
            let e = (album_src[i] - album_trim[i]) as f64;
            mx = mx.max(e.abs());
            ss += e * e;
        }
        (mx, (ss / ((b - a) * ch) as f64).sqrt())
    };
    let (gmx, grms) = err(4096, n - 4096);
    println!("album: {} frames; whole-album error max {gmx:.4} rms {grms:.5}", n);
    for b in &bounds {
        let (mx, rms) = err(b - 256, b + 256);
        println!("  boundary at frame {b}: error in +-256 frames max {mx:.4} rms {rms:.5}");
    }
    // Untrimmed album: how much silence/garbage sits at each joint.
    println!(
        "untrimmed album would be {} frames, {} more than the source",
        album_raw.len() / ch,
        (album_raw.len() as i64 - album_src.len() as i64) / ch as i64
    );
}

// ---------------------------------------------------------------------------------------------
// Playback through cpal with a per-song gain switched in the callback.

struct Chunk {
    track: usize,
    pcm: Vec<f32>,
}

fn play(src: &Path, m4a: &Path, gains_db: &[f32], out_wav: Option<&Path>) {
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

    let list = tracks(src, m4a);
    assert_eq!(list.len(), gains_db.len(), "one gain per track");
    let gains: Vec<f32> = gains_db.iter().map(|db| 10f32.powf(db / 20.0)).collect();

    #[cfg(all(target_os = "linux", feature = "pulse"))]
    let host = cpal::host_from_id(cpal::HostId::PulseAudio).expect("pulseaudio host");
    #[cfg(not(all(target_os = "linux", feature = "pulse")))]
    let host = cpal::default_host();
    let device = host.default_output_device().expect("no output device");
    let def = device.default_output_config().unwrap();
    println!(
        "host={:?} device={:?} default config: {} ch, {} Hz, {:?}",
        host.id(),
        device.description().map(|d| d.to_string()).unwrap_or_default(),
        def.channels(),
        def.sample_rate(),
        def.sample_format()
    );

    // Decode ahead in a thread, one chunk per packet-sized piece, as an engine would.
    let (tx, rx) = mpsc::sync_channel::<Chunk>(64);
    let list2 = list.clone();
    let decoder_thread = std::thread::spawn(move || {
        let album = decode_album(&list2);
        let mut lens = vec![];
        for (i, (pcm, _, _)) in album.into_iter().enumerate() {
            lens.push(pcm.len() / 2);
            for piece in pcm.chunks(2048 * 2) {
                tx.send(Chunk { track: i, pcm: piece.to_vec() }).unwrap();
            }
        }
        lens
    });

    let channels = 2usize;
    let config = cpal::StreamConfig {
        channels: channels as u16,
        sample_rate: 44_100,
        buffer_size: match std::env::var("BUF").ok().and_then(|b| b.parse().ok()) {
            Some(n) => cpal::BufferSize::Fixed(n),
            None => cpal::BufferSize::Default,
        },
    };

    // Callback state.
    let (cap_tx, cap_rx) = mpsc::channel::<Vec<f32>>();
    let (ev_tx, ev_rx) = mpsc::channel::<String>();
    let mut cur: Option<(usize, Vec<f32>, usize)> = None;
    let mut frame_out: u64 = 0;
    let mut started = false;
    let mut finished = false;
    let mut last_track = usize::MAX;
    let mut underruns = 0u64;
    let mut callbacks = 0u64;
    let mut min_len = usize::MAX;
    let mut max_len = 0usize;
    let gains_cb = gains.clone();
    let stream = device
        .build_output_stream::<f32, _, _>(
            config,
            move |data: &mut [f32], _info| {
                callbacks += 1;
                let frame_before = frame_out;
                min_len = min_len.min(data.len() / channels);
                max_len = max_len.max(data.len() / channels);
                let mut i = 0;
                while i < data.len() {
                    if cur.as_ref().map_or(true, |(_, p, pos)| *pos >= p.len()) {
                        match rx.try_recv() {
                            Ok(c) => cur = Some((c.track, c.pcm, 0)),
                            Err(mpsc::TryRecvError::Empty) => {
                                if started && !finished {
                                    underruns += 1;
                                }
                                data[i..].fill(0.0);
                                break;
                            }
                            Err(mpsc::TryRecvError::Disconnected) => {
                                if !finished {
                                    finished = true;
                                    let _ = ev_tx.send(format!(
                                        "end at output frame {frame_out}; callbacks={callbacks} frames/callback {min_len}..{max_len} underruns={underruns}"
                                    ));
                                }
                                data[i..].fill(0.0);
                                break;
                            }
                        }
                    }
                    let (track, pcm, pos) = cur.as_mut().unwrap();
                    if *track != last_track {
                        // Gain changes here, on the first sample of the new track.
                        let _ = ev_tx.send(format!(
                            "track {} starts at output frame {frame_out}, gain {:.3}",
                            *track + 1,
                            gains_cb[*track]
                        ));
                        last_track = *track;
                        started = true;
                    }
                    let g = gains_cb[*track];
                    let n = (data.len() - i).min(pcm.len() - *pos);
                    for k in 0..n {
                        data[i + k] = pcm[*pos + k] * g;
                    }
                    *pos += n;
                    i += n;
                    frame_out += (n / channels) as u64;
                }
                if frame_out > frame_before {
                    let _ = cap_tx.send(data.to_vec());
                }
            },
            |e| eprintln!("stream error: {e}"),
            None,
        )
        .expect("build stream");
    // Fill the channel before starting so the first callback has audio.
    std::thread::sleep(std::time::Duration::from_millis(300));
    stream.play().unwrap();
    let lens = decoder_thread.join().unwrap();
    let total: usize = lens.iter().sum();
    let secs = total as f64 / 44_100.0;
    std::thread::sleep(std::time::Duration::from_secs_f64(secs + 1.0));
    drop(stream);

    let mut captured: Vec<f32> = cap_rx.try_iter().flatten().collect();
    // The last captured callback may carry trailing silence; keep exactly the album.
    captured.truncate(total * channels);
    for e in ev_rx.try_iter() {
        println!("  event: {e}");
    }
    println!("captured {} frames of {} expected", captured.len() / channels, total);

    // Verify: captured[n] == trimmed[n] * gain(track of n), exactly.
    let album = decode_album(&list);
    let mut expected = vec![];
    let mut bounds = vec![0usize];
    for (i, (pcm, _, _)) in album.iter().enumerate() {
        expected.extend(pcm.iter().map(|s| s * gains[i]));
        bounds.push(bounds.last().unwrap() + pcm.len() / channels);
    }
    let mismatches = captured.iter().zip(&expected).filter(|(a, b)| a != b).count();
    println!("sample-exact comparison with trimmed decode x gain: {mismatches} mismatching samples");
    for w in bounds.windows(2).skip(1) {
        let b = w[0];
        // Ratio just before and at the boundary, on a sample with signal.
        let ratio = |n: usize| {
            let raw = album_sample(&album, n);
            captured[n * channels] / raw
        };
        println!(
            "  boundary frame {b}: gain before {:.4} (frame {}), at {:.4} (frame {b})",
            ratio(b - 1),
            b - 1,
            ratio(b)
        );
    }
    if let Some(p) = out_wav {
        let spec = hound::WavSpec {
            channels: 2,
            sample_rate: 44_100,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let mut w = hound::WavWriter::create(p, spec).unwrap();
        for s in &captured {
            w.write_sample(*s).unwrap();
        }
        w.finalize().unwrap();
    }
}

fn album_sample(album: &[(Vec<f32>, u32, usize)], mut n: usize) -> f32 {
    for (pcm, _, ch) in album {
        let f = pcm.len() / ch;
        if n < f {
            return pcm[n * ch];
        }
        n -= f;
    }
    f32::NAN
}

fn main() {
    let a: Vec<String> = std::env::args().collect();
    match a.get(1).map(String::as_str) {
        Some("analyze") => analyze(Path::new(&a[2]), Path::new(&a[3])),
        Some("play") => {
            let gains: Vec<f32> = a[4..].iter().filter(|s| !s.ends_with(".wav")).map(|s| s.parse().unwrap()).collect();
            let out = a[4..].iter().find(|s| s.ends_with(".wav")).map(Path::new);
            play(Path::new(&a[2]), Path::new(&a[3]), &gains, out)
        }
        _ => eprintln!("usage: analyze <src> <m4a> | play <src> <m4a> <gain_db>... [out.wav]"),
    }
}
