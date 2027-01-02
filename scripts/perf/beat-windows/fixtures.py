"""Generate the local codec fixtures for WindowTest and PlayerTest. Requires ffmpeg."""
from pathlib import Path
import subprocess

out = Path(__file__).parent / "fixtures"
out.mkdir(exist_ok=True)
# As YouTube serves it: about 10 s to a fragment, which is all a seek can reach.
FRAGMENTS = ["-frag_duration", "10000000", "-movflags", "+empty_moov+default_base_moof+global_sidx"]
# A download has an edit list too, which leaves out the encoder's first packet.
DOWNLOAD = [*FRAGMENTS[:-1], FRAGMENTS[-1] + "+delay_moov", "-ar", "44100"]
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
    subprocess.run([
        "ffmpeg", "-nostdin", "-y", "-loglevel", "error", "-f", "lavfi", "-i",
        f"aevalsrc='{signal}':s=48000:d={seconds}", "-c:a", codec, *options, str(out / name),
    ], check=True)
