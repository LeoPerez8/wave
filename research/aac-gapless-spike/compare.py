"""Compare Symphonia+own trim and ffmpeg's decode against the source, per track and at joints."""
import sys, wave, numpy as np
d = sys.argv[1]; src = sys.argv[2]
def readwav(p):
    import struct
    data = open(p, 'rb').read()
    # find fmt and data chunks
    i = 12; fmt = None
    while i < len(data):
        cid = data[i:i+4]; sz = int.from_bytes(data[i+4:i+8], 'little')
        if cid == b'fmt ': fmt = int.from_bytes(data[i+8:i+10], 'little'); bits = int.from_bytes(data[i+22:i+24], 'little')
        if cid == b'data':
            raw = data[i+8:i+8+sz]
            a = np.frombuffer(raw, dtype=np.float32 if fmt == 3 or (fmt == 0xFFFE and bits == 32) else np.int16)
            if a.dtype == np.int16: a = a.astype(np.float32) / 32768
            return a.reshape(-1, 2)
        i += 8 + sz + (sz & 1)
srcs = [readwav(f"{src}/{i:02d}.wav") for i in range(1, 5)]
S = np.concatenate(srcs)
bounds = np.cumsum([len(s) for s in srcs])[:-1]
for v in sys.argv[3:]:
    sym = readwav(f"{d}/sym_{v}.wav")
    ffs = [readwav(f"{d}/ff_{v}_{i:02d}.wav") for i in range(1, 5)]
    print(f"[{v}] ffmpeg per-track frames: {[len(x) for x in ffs]} source: {[len(x) for x in srcs]}")
    F = np.concatenate(ffs)
    for name, A in (("symphonia+trim", sym), ("ffmpeg", F)):
        if len(A) != len(S):
            print(f"  {name}: length {len(A)} != source {len(S)}"); continue
        e = A - S
        print(f"  {name}: whole rms {np.sqrt(np.mean(e[4096:-4096]**2)):.5f}; joints rms " +
              ", ".join(f"{np.sqrt(np.mean(e[b-256:b+256]**2)):.5f}" for b in bounds))
    if len(sym) == len(F):
        print(f"  symphonia vs ffmpeg: max abs diff {np.max(np.abs(sym-F)):.6f}, at joints " +
              ", ".join(f"{np.max(np.abs((sym-F)[b-256:b+256])):.6f}" for b in bounds))
