"""Generate the local codec fixtures for WindowTest and PlayerTest. Requires ffmpeg."""
from pathlib import Path
import struct
import subprocess

out = Path(__file__).parent / "fixtures"
out.mkdir(exist_ok=True)
# As YouTube serves it: about 10 s to a fragment, which is all a seek can reach.
FRAGMENTS = ["-frag_duration", "10000000", "-movflags", "+empty_moov+default_base_moof+global_sidx"]
# A download has an edit list too, which leaves out the encoder's first 1,600 samples: ffmpeg's
# 1,024 and 576 of silence here.
DOWNLOAD = [*FRAGMENTS[:-1], FRAGMENTS[-1] + "+delay_moov", "-af", "adelay=576S:all=1"]


def as_youtube_writes_it(path, samples):
    """The headers of a real download: the song's length in `mvhd`, `tkhd`, `mdhd` and the edit."""
    data = bytearray(path.read_bytes())

    def put(box, at, *values):
        start = data.index(box) + 4
        assert data[start] == 0, "version 0 boxes only"
        struct.pack_into(f">{len(values)}I", data, start + at, *values)

    put(b"mvhd", 12, 44100, samples)
    put(b"tkhd", 20, samples)
    put(b"mdhd", 12, 44100, samples)
    put(b"elst", 8, samples, 1600)
    # The index counts from the edit too. Its first entry is 576 samples shorter.
    first = data.index(b"sidx") + (40 if data[data.index(b"sidx") + 4] else 32)
    struct.pack_into(">I", data, first, struct.unpack_from(">I", data, first)[0] - 576)
    path.write_bytes(data)


for name, gap, seconds, codec, *options in [
    ("pulse.mp3", 500, 37, "libmp3lame"),
    ("pulse.flac", 400, 37, "flac"),
    ("pulse.m4a", 625, 37, "aac"),
    ("fragmented.m4a", 625, 37, "aac", *FRAGMENTS),
    # The tail's window opens in the first fragment, half a second into the second, and 6.5 s into it.
    ("download-37.m4a", 500, 37, "aac", *DOWNLOAD),
    ("download-41.m4a", 500, 41, "aac", *DOWNLOAD),
    ("download-47.m4a", 500, 47, "aac", *DOWNLOAD),
    ("vbr.mp3", 500, 37, "libmp3lame", "-q:a", "4"),
    ("pulse.ogg", 500, 37, "libvorbis"),
    ("tone.flac", 0, 37, "flac"),
]:
    # 250 ms lead-in, clicks until 1.75 s before the end, then a quiet tail below the trim gate.
    signal = "0.4*sin(2*PI*260*t)"
    if gap:
        last = seconds - 1.73
        signal = (
            f"if(between(t,0.25,{last})*lt(mod(t-0.25,{gap/1000}),0.020),"
            f"0.8*sin(2*PI*150*t),if(gt(t,{last}),0.008*({seconds}-t)*sin(2*PI*120*t),0))"
        )
    rate = 44100 if name.startswith("download") else 48000
    subprocess.run([
        "ffmpeg", "-nostdin", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
        f"aevalsrc='{signal}':s={rate}:d={seconds}", "-c:a", codec, *options, str(out / name),
    ], check=True)
    if name.startswith("download"):
        as_youtube_writes_it(out / name, seconds * rate)
