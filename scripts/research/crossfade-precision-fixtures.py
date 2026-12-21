#!/usr/bin/env python3
"""Generate deterministic click tracks for Smart Crossfade's Android spike.

Requires ffmpeg with libmp3lame, AAC, FLAC, and libvorbis encoders. Files are
written outside the repository by default; no generated audio is committed.
"""

from __future__ import annotations

import argparse
import math
import shutil
import struct
import subprocess
import tempfile
import wave
from pathlib import Path


RATE = 48_000
DURATION_SECONDS = 8
LEADING_SILENCE_SECONDS = 0.25
CLICK_PERIOD_SECONDS = 0.5
CLICK_SECONDS = 0.01


def make_wav(path: Path) -> None:
    """Write a mono PCM source with a silence lead-in and 500 ms sine clicks."""
    with wave.open(str(path), "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(RATE)
        frames = bytearray()
        for sample in range(RATE * DURATION_SECONDS):
            time_s = sample / RATE
            after_lead = time_s - LEADING_SILENCE_SECONDS
            within = after_lead % CLICK_PERIOD_SECONDS if after_lead >= 0 else CLICK_PERIOD_SECONDS
            is_click = after_lead >= 0 and within < CLICK_SECONDS
            if is_click:
                envelope = min(1.0, within / 0.001, (CLICK_SECONDS - within) / 0.002)
                value = int(0.8 * envelope * math.sin(2 * math.pi * 1_000 * within) * 32767)
            else:
                value = 0
            frames.extend(struct.pack("<h", value))
        output.writeframes(frames)


def run() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="directory for generated fixture files")
    args = parser.parse_args()
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise SystemExit("ffmpeg is required; install it and rerun this command")
    args.output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="wave-crossfade-") as temp:
        source = Path(temp) / "click-source.wav"
        make_wav(source)
        encodings = {
            "click-cbr.mp3": ["-c:a", "libmp3lame", "-b:a", "192k", "-write_xing", "0"],
            "click-vbr.mp3": ["-c:a", "libmp3lame", "-q:a", "2"],
            "click-vbr-no-index.mp3": ["-c:a", "libmp3lame", "-q:a", "2", "-write_xing", "0"],
            "click.flac": ["-c:a", "flac"],
            "click.m4a": ["-c:a", "aac", "-b:a", "192k"],
            "click.ogg": ["-c:a", "libvorbis", "-q:a", "5"],
        }
        for filename, options in encodings.items():
            subprocess.run(
                [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(source), *options, str(args.output / filename)],
                check=True,
            )
    print(f"Generated six click tracks in {args.output.resolve()}")
    print(f"PCM source: {DURATION_SECONDS}s, {RATE} Hz mono; leading silence: {LEADING_SILENCE_SECONDS * 1000:.0f} ms; clicks: every {CLICK_PERIOD_SECONDS * 1000:.0f} ms")


if __name__ == "__main__":
    run()
