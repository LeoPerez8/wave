"""Generate the local codec fixtures for WindowTest. Requires ffmpeg."""
from pathlib import Path
import subprocess

out = Path(__file__).parent / "fixtures"
out.mkdir(exist_ok=True)
for name, gap, codec, *options in [
    ("pulse.mp3", 500, "libmp3lame"),
    ("pulse.flac", 400, "flac"),
    ("pulse.m4a", 625, "aac"),
    # As YouTube serves it: about 10 s to a fragment, which is all a seek can reach.
    ("fragmented.m4a", 625, "aac", "-movflags", "+empty_moov+default_base_moof+global_sidx",
     "-frag_duration", "10000000"),
    ("vbr.mp3", 500, "libmp3lame", "-q:a", "4"),
    ("pulse.ogg", 500, "libvorbis"),
    ("tone.flac", 0, "flac"),
]:
    # 250 ms lead-in, clicks through 35.25 s, then a quiet tail below the trim gate.
    signal = "0.4*sin(2*PI*260*t)"
    if gap:
        signal = (
            f"if(between(t,0.25,35.27)*lt(mod(t-0.25,{gap/1000}),0.020),"
            "0.8*sin(2*PI*150*t),if(gt(t,35.27),0.008*(37-t)*sin(2*PI*120*t),0))"
        )
    subprocess.run([
        "ffmpeg", "-nostdin", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
        f"aevalsrc='{signal}':s=48000:d=37", "-c:a", codec, *options, str(out / name),
    ], check=True)
