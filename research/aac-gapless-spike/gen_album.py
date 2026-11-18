"""Make a synthetic gapless AAC album from one continuous signal.

The source is a 44.1 kHz stereo exponential sweep (left) and a slower sine (right),
split at known sample offsets into tracks whose lengths are not multiples of 1024.
Writes src/*.wav (reference PCM), and three M4A variants per track:
  elst/   ffmpeg default: edts/elst carries priming and duration, no iTunSMPB
  smpb/   no edit list (-use_editlist 0), iTunSMPB written with mutagen
  both/   edit list and iTunSMPB
Usage: python -I gen_album.py <ffmpeg.exe> <outdir>
"""
import math, os, struct, subprocess, sys, wave
import mutagen.mp4

ff, out = sys.argv[1], sys.argv[2]
SR = 44100
LENGTHS = [176_400 + 333, 132_300 + 1, 220_500 + 777, 88_200 + 1023]  # ~4 s, 3 s, 5 s, 2 s
total = sum(LENGTHS)
A = 0.5
f0, f1 = 60.0, 6000.0
T = total / SR
k = math.log(f1 / f0)

def sample(n):
    t = n / SR
    left = A * math.sin(2 * math.pi * f0 * T / k * (math.exp(t / T * k) - 1))
    right = A * math.sin(2 * math.pi * 441.0 * t)
    return left, right

for sub in ("src", "elst", "smpb", "both"):
    os.makedirs(os.path.join(out, sub), exist_ok=True)

start = 0
for i, n in enumerate(LENGTHS, 1):
    wav = os.path.join(out, "src", f"{i:02d}.wav")
    with wave.open(wav, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        frames = bytearray()
        for j in range(start, start + n):
            l, r = sample(j)
            frames += struct.pack("<hh", round(l * 32767), round(r * 32767))
        w.writeframes(bytes(frames))
    start += n
    for sub, extra in (("elst", []), ("smpb", ["-use_editlist", "0"]), ("both", [])):
        m4a = os.path.join(out, sub, f"{i:02d}.m4a")
        subprocess.run([ff, "-v", "error", "-y", "-i", wav, "-c:a", "aac", "-b:a", "256k",
                        *extra, m4a], check=True)
        if sub in ("smpb", "both"):
            # ffmpeg's native AAC encoder primes 1024 samples.
            delay = 1024
            frames_total = math.ceil((n + delay) / 1024) * 1024
            padding = frames_total - n - delay
            smpb = " 00000000 %08X %08X %016X 00000000 00000000 00000000 00000000 00000000 00000000 00000000 00000000" % (delay, padding, n)
            f = mutagen.mp4.MP4(m4a)
            f["----:com.apple.iTunes:iTunSMPB"] = [mutagen.mp4.MP4FreeForm(smpb.encode())]
            f.save()
    print(i, n)
print("total", total)
