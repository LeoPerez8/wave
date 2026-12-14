#!/usr/bin/env python3
"""Offline desktop sound benchmark. Keep manifests, checkpoints and models private."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import statistics
import unicodedata
from pathlib import Path
from typing import Any, Sequence

DIMENSIONS = ("energy", "acousticness", "valence")
SALT = "wave-2155-v1"
TOLERANCE = 0.10
TARGET = 0.90


DURATION_TOLERANCE_SECONDS = 3.0
# Rows of one recording that disagree by more than this are not a usable reference.
MAX_REFERENCE_SPREAD = 0.2
_FEATURED = re.compile(r"[\(\[]\s*(feat|ft|featuring|with)\b[^\)\]]*[\)\]]|\s-\s(feat|ft)\b.*$|\s(feat|ft)\.\s.*$", re.IGNORECASE)
_ARTIST_SEPARATORS = re.compile(r"\s*(?:,|&|;|/|\bfeat\.?|\bft\.?|\bfeaturing\b|\bx\b|\be\b|\band\b)\s*")


def _plain(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.casefold().replace("&", " and "))
    letters = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(re.sub(r"[^\w]+", " ", letters).split())


def _title_key(title: str) -> str:
    return _plain(_FEATURED.sub("", title.casefold()))


def _artist_keys(credit: str) -> set[str]:
    return {_plain(name) for name in _ARTIST_SEPARATORS.split(credit.casefold()) if _plain(name)}


def matching_ids(local: dict[str, Any], rows: Sequence[dict[str, Any]]) -> list[str]:
    """ReccoBeats rows of the same recording: same title and version, a shared artist, length within 3 s."""
    title = _title_key(str(local.get("title") or ""))
    artists = _artist_keys(str(local.get("artist") or ""))
    seconds = float(local.get("duration_seconds") or "nan")
    if not title or not artists or not math.isfinite(seconds):
        return []
    found = []
    for row in rows:
        names = set().union(*(_artist_keys(str(a.get("name") or "")) for a in row.get("artists") or [{}]))
        length = row.get("durationMs")
        if (_title_key(str(row.get("trackTitle") or "")) == title and artists & names
                and isinstance(length, (int, float)) and abs(length / 1000 - seconds) <= DURATION_TOLERANCE_SECONDS):
            found.append(str(row["id"]))
    return found


def reference_values(rows: Sequence[dict[str, Any]]) -> dict[str, float]:
    """Median of a recording's feature rows per dimension; a dimension whose rows disagree stays unknown."""
    values: dict[str, float] = {}
    for dimension in DIMENSIONS:
        seen = [v for v in (finite_unit(row.get(dimension)) for row in rows) if v is not None]
        if seen and max(seen) - min(seen) <= MAX_REFERENCE_SPREAD:
            values[dimension] = round(statistics.median(seen), 6)
    return values


def split_for_artist(artist: str) -> str:
    digest = hashlib.sha256(f"{SALT}\0{artist.casefold().strip()}".encode()).digest()
    return "evaluation" if int.from_bytes(digest[:4], "big") % 5 == 0 else "calibration"


def finite_unit(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    result = float(value)
    return result if math.isfinite(result) and 0 <= result <= 1 else None


def aggregate(document: dict[str, Any]) -> dict[str, Any]:
    rows = document.get("tracks")
    if not isinstance(rows, list):
        raise ValueError("input.tracks must be a list")
    seen: set[str] = set()
    prepared: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("id"), str):
            raise ValueError("each track needs a string id")
        if row["id"] in seen:
            raise ValueError("track ids must be unique")
        seen.add(row["id"])
        artist = row.get("artist")
        if not isinstance(artist, str) or not artist.strip():
            raise ValueError("each track needs a non-empty artist for the frozen split")
        prepared.append({**row, "split": split_for_artist(artist)})

    evaluation = [row for row in prepared if row["split"] == "evaluation"]
    output: dict[str, Any] = {
        "inputTracks": len(prepared),
        "calibrationTracks": len(prepared) - len(evaluation),
        "evaluationTracks": len(evaluation),
        "artistDisjoint": True,
        "tolerance": TOLERANCE,
        "qualificationTarget": TARGET,
        "dimensions": {},
    }
    for dimension in DIMENSIONS:
        refs = [finite_unit(row.get("references", {}).get(dimension)) for row in evaluation]
        estimates = [finite_unit(row.get("estimates", {}).get(dimension)) for row in evaluation]
        paired = [(ref, estimate) for ref, estimate in zip(refs, estimates) if ref is not None and estimate is not None]
        within = sum(abs(ref - estimate) <= TOLERANCE + 1e-12 for ref, estimate in paired)
        errors = [abs(ref - estimate) for ref, estimate in paired]
        shortfall = max(0, math.ceil(TARGET * len(evaluation)) - within)
        recoverable = sum(ref is not None and est is None for ref, est in zip(refs, estimates))
        output["dimensions"][dimension] = {
            "hitsShortOfTarget": shortfall if evaluation else None,
            "hitsShortWithPerfectMissingPredictions": max(0, shortfall - recoverable) if evaluation else None,
            "evaluationDenominator": len(evaluation),
            "referenceAvailable": sum(ref is not None for ref in refs),
            "estimateAvailable": sum(estimate is not None for estimate in estimates),
            "paired": len(paired),
            "withinTolerance": within,
            "withinToleranceShareOfEvaluation": within / len(evaluation) if evaluation else None,
            "withinToleranceShareOfPaired": within / len(paired) if paired else None,
            "meanAbsoluteError": sum(errors) / len(errors) if errors else None,
            "referenceExtremes": {
                side: {
                    "references": sum(ref is not None and test(ref) for ref in refs),
                    "withinTolerance": sum(ref is not None and est is not None and test(ref)
                                           and abs(ref - est) <= TOLERANCE + 1e-12 for ref, est in zip(refs, estimates)),
                }
                for side, test in (("low", lambda v: v <= 0.1), ("high", lambda v: v >= 0.9))
            },
            "absoluteErrorQuantiles": {
                q: round(statistics.quantiles(errors, n=20, method="inclusive")[i], 4) if len(errors) > 1 else None
                for q, i in (("p50", 9), ("p90", 17), ("p95", 18))
            },
            "qualified": bool(evaluation) and within / len(evaluation) >= TARGET,
        }
    return output


SAMPLE_RATE = 16_000
MIN_SECONDS = 5.0
MAX_SECONDS = 120.0
SILENCE_DB = -60.0


def _silent_run(command: list[str], timeout: float) -> bytes:
    """Run a helper hidden, with no window, no console input and no audio output."""
    import os
    import subprocess

    startupinfo = None
    flags = 0
    if os.name == "nt":
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        flags = subprocess.CREATE_NO_WINDOW
    return subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          check=True, startupinfo=startupinfo, creationflags=flags, timeout=timeout).stdout


def _decode(path: Path, duration: float):
    """Mono 16 kHz samples in memory, at most the middle two minutes. Nothing is written to disk."""
    import numpy as np

    window = ["-t", str(MAX_SECONDS)]
    if math.isfinite(duration) and duration > MAX_SECONDS:
        window = ["-ss", f"{(duration - MAX_SECONDS) / 2:.3f}", "-t", f"{MAX_SECONDS:.3f}"]
    if not path.is_file():
        raise ValueError("Expected a local file")
    raw = _silent_run(["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe", *window, "-i", str(path), "-vn", "-ac", "1",
                       "-ar", str(SAMPLE_RATE), "-f", "f32le", "-acodec", "pcm_f32le", "pipe:1"], timeout=120)
    return np.frombuffer(raw, dtype=np.float32).copy()


def _descriptors(audio) -> list[float]:
    """Signal descriptors any listener-facing estimate can be fitted on (librosa, ISC licence)."""
    import librosa
    import numpy as np

    stft = np.abs(librosa.stft(audio, n_fft=1024, hop_length=512))
    power = stft ** 2
    rms_db = librosa.amplitude_to_db(librosa.feature.rms(S=stft, frame_length=1024)[0], ref=1.0)
    spectral = [
        librosa.feature.spectral_centroid(S=stft, sr=SAMPLE_RATE)[0],
        librosa.feature.spectral_bandwidth(S=stft, sr=SAMPLE_RATE)[0],
        librosa.feature.spectral_rolloff(S=stft, sr=SAMPLE_RATE)[0],
        librosa.feature.spectral_flatness(S=stft)[0],
        librosa.feature.zero_crossing_rate(audio, frame_length=1024, hop_length=512)[0],
    ]
    contrast = librosa.feature.spectral_contrast(S=stft, sr=SAMPLE_RATE)
    mel = librosa.feature.melspectrogram(S=power, sr=SAMPLE_RATE, n_mels=64)
    mfcc = librosa.feature.mfcc(S=librosa.power_to_db(mel), n_mfcc=20)
    chroma = librosa.feature.chroma_stft(S=power, sr=SAMPLE_RATE)
    onset = librosa.onset.onset_strength(S=librosa.power_to_db(mel), sr=SAMPLE_RATE, hop_length=512)
    tempo = float(np.atleast_1d(librosa.feature.tempo(onset_envelope=onset, sr=SAMPLE_RATE, hop_length=512))[0])
    harmonic, percussive = librosa.decompose.hpss(stft)
    harmonic_share = float(harmonic.sum() / max(float(harmonic.sum() + percussive.sum()), 1e-9))
    values = [float(rms_db.mean()), float(rms_db.std()), float(np.percentile(rms_db, 10)), float(np.percentile(rms_db, 90))]
    for series in spectral:
        values += [float(series.mean()), float(series.std())]
    values += [float(v) for v in contrast.mean(axis=1)]
    values += [float(v) for v in mfcc.mean(axis=1)] + [float(v) for v in mfcc.std(axis=1)]
    values += [float(v) for v in chroma.mean(axis=1)]
    values += [float(onset.mean()), float(onset.std()), tempo, harmonic_share]
    return values


def analyze_file(path: Path, duration: float, embed=None) -> dict[str, Any]:
    """Descriptors (and, given a model, an embedding) for one local file, or the reason it abstains."""
    import numpy as np

    try:
        audio = _decode(path, float(duration))
    except Exception:  # noqa: BLE001 - any decoder failure is an abstention, never a crash
        return {"abstained": "decodeFailed"}
    if audio.size < MIN_SECONDS * SAMPLE_RATE:
        return {"abstained": "tooShort"}
    if not np.isfinite(audio).all() or 20 * math.log10(float(np.sqrt(np.mean(audio ** 2))) + 1e-12) < SILENCE_DB:
        return {"abstained": "silent"}
    try:
        result: dict[str, Any] = {"descriptors": _descriptors(audio)}
        if embed is not None:
            result["embedding"] = [float(v) for v in embed(audio)]
    except Exception:  # noqa: BLE001
        return {"abstained": "analysisFailed"}
    if not all(math.isfinite(v) for v in result["descriptors"] + result.get("embedding", [])):
        return {"abstained": "analysisFailed"}
    return result


def peak_memory_bytes() -> int | None:
    """This process's peak working set (Windows), or peak RSS elsewhere."""
    import os

    if os.name == "nt":
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                        ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t), ("QuotaPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t), ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                        ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t)]

        counters = Counters()
        counters.cb = ctypes.sizeof(Counters)
        kernel = ctypes.WinDLL("kernel32")
        psapi = ctypes.WinDLL("psapi")
        kernel.GetCurrentProcess.restype = wintypes.HANDLE
        psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD]
        if psapi.GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(counters), counters.cb):
            return int(counters.PeakWorkingSetSize)
        return None
    import resource

    return int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss) * 1024


def _read_checkpoint(path: Path) -> dict[str, dict[str, Any]]:
    """Complete rows of a JSONL checkpoint; a row cut off by an interruption is dropped from the file."""
    rows: dict[str, dict[str, Any]] = {}
    if not path.exists():
        return rows
    kept = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(row, dict) and isinstance(row.get("id"), str):
            rows[row["id"]] = row
            kept.append(line)
    path.write_text("".join(f"{line}\n" for line in kept), encoding="utf-8")
    return rows


def estimate_manifest(manifest_path: Path, output_path: Path, ids: set[str] | None = None, embed=None,
                      limit: int | None = None, stop: Path | None = None) -> dict[str, Any]:
    """Analyze the manifest's files resumably; each finished file is one line in the private checkpoint."""
    import time

    tracks = json.loads(manifest_path.read_text(encoding="utf-8"))["tracks"]
    done = _read_checkpoint(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("a", encoding="utf-8") as out:
        for track in _frozen_order(tracks)[:limit]:
            if stop is not None and stop.exists():
                break
            if (ids is not None and track["id"] not in ids) or track["id"] in done:
                continue
            started = time.perf_counter()
            result = analyze_file(Path(track["path"]), float(track.get("duration_seconds") or "nan"), embed)
            row = {"id": track["id"], **result, "seconds": round(time.perf_counter() - started, 4),
                   "peakMemoryBytes": peak_memory_bytes()}
            out.write(json.dumps(row) + "\n")
            out.flush()
            done[track["id"]] = row
    return {"analyzed": len(done)}


def _frozen_order(tracks: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    """A fixed pseudo-random order, so a partial run is a fair sample of the Library, not its first folders."""
    return sorted(tracks, key=lambda t: hashlib.sha256(f"{SALT}\0order\0{t['id']}".encode()).hexdigest())


def disjoint_rows(rows: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep the frozen evaluation set. Drop calibration credits shared with any held-out artist."""
    held = set()
    for row in rows:
        if split_for_artist(row["artist"]) == "evaluation":
            held.update(_artist_keys(row["artist"]))
    return [row for row in rows if split_for_artist(row["artist"]) == "evaluation"
            or not held.intersection(_artist_keys(row["artist"]))]


def fitted_estimates(rows: Sequence[dict[str, Any]], feature: str, regressor: str = "ridge") -> list[dict[str, Any]]:
    """Fit one regressor (ridge, or an RBF support-vector regressor) per dimension on calibration artists and estimate the held-out artists.

    Calibration rows get no estimate, so a held-out artist's own values never train its estimate.
    Rows without the feature (an abstained file) get none and stay misses in the aggregate.
    """
    import numpy as np
    from sklearn.linear_model import RidgeCV
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    from sklearn.svm import SVR

    prepared = [dict(row, split=split_for_artist(str(row["artist"])), estimates={}) for row in disjoint_rows(rows)]
    for dimension in DIMENSIONS:
        train = [row for row in prepared if row["split"] == "calibration" and row.get(feature)
                 and finite_unit((row.get("references") or {}).get(dimension)) is not None]
        if len(train) < 10:
            continue
        # Settings are fixed before any held-out comparison; nothing is tuned on evaluation artists.
        estimator = RidgeCV(alphas=np.logspace(-2, 4, 25)) if regressor == "ridge" else SVR(C=1.0, epsilon=0.05)
        model = make_pipeline(StandardScaler(), estimator)
        model.fit(np.array([row[feature] for row in train], dtype=float),
                  np.array([row["references"][dimension] for row in train], dtype=float))
        held_out = [row for row in prepared if row["split"] == "evaluation" and row.get(feature)]
        if held_out:
            predicted = model.predict(np.array([row[feature] for row in held_out], dtype=float))
            for row, value in zip(held_out, predicted):
                row["estimates"][dimension] = float(min(1.0, max(0.0, value)))
    return prepared


PLAYBACK_PERIOD_SECONDS = 0.010
PLAYBACK_BUFFER_SECONDS = 0.020


def lateness_summary(lateness: Sequence[float], buffer_seconds: float = PLAYBACK_BUFFER_SECONDS) -> dict[str, Any]:
    """How late a playback-like loop woke: a wake later than the buffer would have been an audible gap."""
    ordered = sorted(lateness)
    return {
        "periods": len(ordered),
        "underruns": sum(value > buffer_seconds for value in ordered),
        "p99Ms": round(ordered[min(len(ordered) - 1, int(0.99 * len(ordered)))] * 1000, 3) if ordered else None,
        "maxMs": round(ordered[-1] * 1000, 3) if ordered else None,
    }


def playback_probe(seconds: float) -> dict[str, Any]:
    """A normal-priority loop that, like an audio callback, must fill a 10 ms block on time.

    Nothing is played: each period it mixes a block of samples in memory and records how late it woke.
    """
    import os
    import time

    import numpy as np

    if os.name == "nt":
        import ctypes

        ctypes.WinDLL("winmm").timeBeginPeriod(1)
    block = np.zeros(int(48_000 * PLAYBACK_PERIOD_SECONDS), dtype=np.float32)
    tone = np.sin(np.linspace(0, 2 * np.pi * 4, block.size)).astype(np.float32)
    lateness = []
    start = time.perf_counter()
    due = start + PLAYBACK_PERIOD_SECONDS
    while due - start < seconds:
        pause = due - time.perf_counter()
        if pause > 0:
            time.sleep(pause)
        lateness.append(max(0.0, time.perf_counter() - due))
        np.multiply(tone, 0.5, out=block)
        due += PLAYBACK_PERIOD_SECONDS
    return lateness_summary(lateness)


def playback_interference(manifest: Path, model: Path | None, threads: int, seconds: float, scratch: Path,
                          rounds: int = 3) -> dict[str, Any]:
    """Alternate the playback probe alone and beside the idle-priority estimator, and compare.

    Alternating rounds keep other load on the machine from landing on one condition only.
    """
    import os
    import subprocess
    import sys
    import time

    def probe() -> dict[str, Any]:
        return json.loads(_silent_run([sys.executable, "-X", "utf8", __file__, "probe", "--seconds", str(seconds)],
                                      timeout=seconds + 120))

    command = [sys.executable, "-X", "utf8", __file__, "estimate", "--manifest", str(manifest),
               "--output", str(scratch), "--threads", str(threads)]
    if model is not None:
        command += ["--model", str(model)]
    flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    alone, busy, analyzed = [], [], 0
    seconds_per_file: list[float] = []
    memory: list[int] = []
    stop = scratch.with_suffix(".stop")
    command += ["--stop", str(stop)]
    if scratch.exists() or stop.exists():
        raise FileExistsError("Use a new scratch path")
    for _ in range(rounds):
        alone.append(probe())
        worker = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                  stderr=subprocess.DEVNULL, creationflags=flags)
        try:
            deadline = time.monotonic() + 240
            while not scratch.exists() or not scratch.stat().st_size:
                if worker.poll() is not None or time.monotonic() >= deadline:
                    raise RuntimeError("No analysis completed during warmup")
                time.sleep(0.2)
            busy.append(probe())
            if worker.poll() is not None:
                raise RuntimeError("Estimator stopped before the probe finished")
        finally:
            stop.touch()
            worker.wait(timeout=240)
            stop.unlink()
        finished = list(_jsonl(scratch).values()) if scratch.exists() else []
        analyzed += len(finished)
        seconds_per_file += [row["seconds"] for row in finished if not row.get("abstained")]
        memory += [row["peakMemoryBytes"] for row in finished if row.get("peakMemoryBytes")]
        scratch.unlink(missing_ok=True)

    def total(results: list[dict[str, Any]]) -> dict[str, Any]:
        return {"periods": sum(r["periods"] for r in results), "underruns": sum(r["underruns"] for r in results),
                "p99Ms": [r["p99Ms"] for r in results], "maxMs": max(r["maxMs"] for r in results)}

    return {"probeSecondsPerRound": seconds, "rounds": rounds, "estimatorThreads": threads,
            "estimatorPriority": "below normal", "alone": total(alone), "withEstimator": total(busy),
            "filesAnalyzedDuringProbes": analyzed,
            "idleSecondsPerFile": {"median": _quantile(seconds_per_file, 0.5), "p95": _quantile(seconds_per_file, 0.95)},
            "idlePeakMemoryBytes": max(memory) if memory else None}


def _limit_threads(threads: int, idle: bool) -> None:
    """Fix the number of compute threads and, for background work, drop to below-normal priority."""
    import os

    for name in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMBA_NUM_THREADS"):
        os.environ[name] = str(threads)
    if not idle:
        return
    if os.name == "nt":
        import ctypes

        below_normal = 0x4000
        kernel = ctypes.WinDLL("kernel32")
        kernel.GetCurrentProcess.restype = ctypes.c_void_p
        kernel.SetPriorityClass(ctypes.c_void_p(kernel.GetCurrentProcess()), below_normal)
    else:
        os.nice(10)


def _embedder(model: Path | None, threads: int):
    if model is None:
        return None
    import importlib.util

    spec = importlib.util.spec_from_file_location("local_audio_similarity", Path(__file__).with_name("local_audio_similarity.py"))
    module = importlib.util.module_from_spec(spec)
    assert spec.loader
    spec.loader.exec_module(module)
    infer = module.load_model(model, threads=threads)
    return lambda audio: infer(audio)[0]


def _jsonl(path: Path) -> dict[str, dict[str, Any]]:
    rows: dict[str, dict[str, Any]] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        rows[row["id"]] = row
    return rows


def _quantile(values: list[float], q: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    return round(ordered[min(len(ordered) - 1, int(q * len(ordered)))], 4)


FEATURE_SETS = {
    "descriptors": lambda row: row.get("descriptors"),
    "embedding": lambda row: row.get("embedding"),
    "both": lambda row: (row["descriptors"] + row["embedding"]) if row.get("descriptors") and row.get("embedding") else None,
}


def evaluate(manifest_path: Path, references_path: Path, estimates_path: Path) -> dict[str, Any]:
    """Aggregate-only report: references, the frozen split, and each estimator's held-out accuracy."""

    tracks = json.loads(manifest_path.read_text(encoding="utf-8"))["tracks"]
    references = _jsonl(references_path)
    analyses = _jsonl(estimates_path)
    # Never let an absent analysis remove a reference from the denominator.
    attempted = [track for track in tracks if track["id"] in references]
    labeled = [t for t in attempted if references[t["id"]].get("references")
               and len(references[t["id"]].get("isrcs") or []) <= 1]
    referenced = disjoint_rows(labeled)
    seconds = [row["seconds"] for row in analyses.values() if not row.get("abstained")]
    memory = [row["peakMemoryBytes"] for row in analyses.values() if row.get("peakMemoryBytes")]
    abstentions: dict[str, int] = {}
    for row in analyses.values():
        if row.get("abstained"):
            abstentions[row["abstained"]] = abstentions.get(row["abstained"], 0) + 1
    report: dict[str, Any] = {
        "manifestSha256": hashlib.sha256(manifest_path.read_bytes()).hexdigest(),
        "splitSalt": SALT,
        "libraryFiles": len(tracks),
        "unambiguousLabeledFiles": len(labeled),
        "excludedCalibrationFiles": len(labeled) - len(referenced),
        "cohortFiles": len(attempted),
        "matchedOnReccoBeats": sum(references[t["id"]].get("matchedRows", 0) > 0 for t in attempted),
        "matchesWithSeveralIsrcs": sum(len(references[t["id"]].get("isrcs") or []) > 1 for t in attempted),
        "referencesPerDimension": {d: sum(d in references[t["id"]]["references"] for t in referenced) for d in DIMENSIONS},
        "referencedFiles": len(referenced),
        "referencedArtists": len({str(t["artist"]).casefold().strip() for t in referenced}),
        "analysis": {
            "filesAnalyzed": len(analyses),
            "abstentions": abstentions,
            "secondsPerFile": {"median": _quantile(seconds, 0.5), "p95": _quantile(seconds, 0.95), "max": _quantile(seconds, 1.0)},
            "totalSeconds": round(sum(seconds), 1),
            "peakMemoryBytes": max(memory) if memory else None,
        },
        "estimators": {},
    }
    for (name, pick), regressor in ((item, r) for item in FEATURE_SETS.items() for r in ("ridge", "svr")):
        rows = []
        for track in referenced:
            analysis = analyses.get(track["id"]) or {}
            rows.append({"id": track["id"], "artist": track["artist"],
                         "references": references[track["id"]]["references"], "features": pick(analysis)})
        name = f"{name}-{regressor}"
        result = aggregate({"tracks": fitted_estimates(rows, "features", regressor)})
        result["calibrationArtists"] = len({str(r["artist"]).casefold().strip() for r in rows if split_for_artist(str(r["artist"])) == "calibration"})
        result["evaluationArtists"] = len({str(r["artist"]).casefold().strip() for r in rows if split_for_artist(str(r["artist"])) == "evaluation"})
        report["estimators"][name] = result
    # A constant guess (the calibration mean) shows how much each estimator adds.
    baseline_rows = []
    calibration = [t for t in referenced if split_for_artist(str(t["artist"])) == "calibration"]
    means = {d: statistics.fmean(v) for d in DIMENSIONS
             if (v := [references[t["id"]]["references"][d] for t in calibration if d in references[t["id"]]["references"]])}
    for track in referenced:
        baseline_rows.append({"id": track["id"], "artist": track["artist"],
                              "references": references[track["id"]]["references"],
                              "estimates": means if split_for_artist(str(track["artist"])) == "evaluation" else {}})
    report["estimators"]["calibrationMean"] = aggregate({"tracks": baseline_rows})
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    estimate = commands.add_parser("estimate", help="analyze authorized local files as idle background work")
    estimate.add_argument("--manifest", required=True, type=Path)
    estimate.add_argument("--output", required=True, type=Path, help="private JSONL checkpoint")
    estimate.add_argument("--model", type=Path, help="optional Discogs-EffNet ONNX weights (private)")
    estimate.add_argument("--threads", type=int, default=2)
    estimate.add_argument("--limit", type=int, help="only the first N files of the frozen order")
    estimate.add_argument("--stop", type=Path, help="stop between files when this path exists")
    estimate.add_argument("--priority", choices=("idle", "normal"), default="idle")
    estimate.add_argument("--references", type=Path, help="analyze only files with a reference in this checkpoint")
    probe = commands.add_parser("probe", help="playback-like deadline probe (internal)")
    probe.add_argument("--seconds", type=float, default=60)
    interference = commands.add_parser("interference", help="measure playback interference of the estimator")
    interference.add_argument("--manifest", required=True, type=Path)
    interference.add_argument("--model", type=Path)
    interference.add_argument("--threads", type=int, default=2)
    interference.add_argument("--seconds", type=float, default=30)
    interference.add_argument("--rounds", type=int, default=3)
    interference.add_argument("--scratch", required=True, type=Path, help="private checkpoint, deleted afterwards")
    interference.add_argument("--output", required=True, type=Path)
    report = commands.add_parser("evaluate", help="aggregate the held-out comparison")
    report.add_argument("--manifest", required=True, type=Path)
    report.add_argument("--references", required=True, type=Path)
    report.add_argument("--estimates", required=True, type=Path)
    report.add_argument("--output", required=True, type=Path, help="aggregate JSON (no track data)")
    summary = commands.add_parser("aggregate", help="aggregate private references and estimates")
    summary.add_argument("--input", required=True, type=Path, help="private local JSON input")
    summary.add_argument("--output", required=True, type=Path, help="private local JSON aggregate")
    args = parser.parse_args()
    if args.command == "probe":
        print(json.dumps(playback_probe(args.seconds)))
        return 0
    if args.command == "interference":
        result = playback_interference(args.manifest, args.model, args.threads, args.seconds, args.scratch, args.rounds)
        args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(result))
        return 0
    if args.command == "estimate":
        _limit_threads(args.threads, idle=args.priority == "idle")
        ids = None
        if args.references is not None:
            ids = {key for key, row in _jsonl(args.references).items() if row.get("references")}
        print(json.dumps(estimate_manifest(args.manifest, args.output, ids=ids, limit=args.limit, stop=args.stop,
                                           embed=_embedder(args.model, args.threads))))
        return 0
    if args.command == "evaluate":
        result = evaluate(args.manifest, args.references, args.estimates)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(result, indent=2))
        return 0
    result = aggregate(json.loads(args.input.read_text(encoding="utf-8")))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
