#!/usr/bin/env python3
"""Offline, local-only Discogs-EffNet similarity pilot.

The input manifest is private and must contain only paths from an authorized
Wave Library. This tool never opens a network connection or writes per-track
results into the repository.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sqlite3
import subprocess
import sys
import statistics
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Iterable, Sequence

SAMPLE_RATE = 16_000
EXCERPT_SECONDS = 10.0
MODEL_URL = "https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bsdynamic-1.onnx"
METADATA_URL = "https://essentia.upf.edu/models/feature-extractors/discogs-effnet/discogs-effnet-bsdynamic-1.json"


def split_for_artist(artist: str, salt: str = "wave-2144-v1") -> str:
    """Stable artist-level holdout so recordings by one artist cannot leak."""
    digest = hashlib.sha256(f"{salt}\0{artist.casefold().strip()}".encode()).digest()
    return "evaluation" if int.from_bytes(digest[:4], "big") % 5 == 0 else "calibration"


def excerpt_offsets(duration_seconds: float) -> tuple[float, float, float] | None:
    """Return beginning, middle and ending 10 s windows, or abstain if too short."""
    if not math.isfinite(duration_seconds) or duration_seconds < 3 * EXCERPT_SECONDS:
        return None
    end = duration_seconds - EXCERPT_SECONDS
    return (0.0, max(0.0, (duration_seconds - EXCERPT_SECONDS) / 2), end)


def cosine(left: Sequence[float], right: Sequence[float]) -> float | None:
    if len(left) != len(right) or not left:
        return None
    dot = sum(a * b for a, b in zip(left, right))
    left_norm = math.sqrt(sum(a * a for a in left))
    right_norm = math.sqrt(sum(b * b for b in right))
    if left_norm == 0 or right_norm == 0:
        return None
    return dot / (left_norm * right_norm)


def artist_holdout(records: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    return [dict(record, split=split_for_artist(str(record["artist"]))) for record in records]


def stratified_sample(records: list[dict[str, Any]], limit: int | None) -> list[dict[str, Any]]:
    """Choose stable genre-stratified rows, preferring distinct artists first."""
    if limit is None or limit >= len(records):
        return list(records)
    buckets: dict[str, dict[str, list[dict[str, Any]]]] = defaultdict(lambda: defaultdict(list))
    for row in records:
        genre = str(row.get("metadata_style") or "(untagged)").casefold()
        buckets[genre][str(row["artist"]).casefold()].append(row)
    for artists in buckets.values():
        for group in artists.values():
            group.sort(key=lambda row: str(row["id"]))
    chosen: list[dict[str, Any]] = []
    chosen_ids: set[str] = set()
    chosen_artists: set[str] = set()
    # First pass takes at most one track per artist and cycles genre buckets.
    while len(chosen) < limit:
        added = False
        for genre in sorted(buckets):
            for artist in sorted(buckets[genre]):
                group = buckets[genre][artist]
                row = next((item for item in group if item["id"] not in chosen_ids), None)
                if row is not None and artist not in chosen_artists:
                    chosen.append(row)
                    chosen_ids.add(str(row["id"]))
                    chosen_artists.add(artist)
                    added = True
                    break
            if len(chosen) >= limit:
                break
        if not added:
            break
    if len(chosen) < limit:
        chosen.extend(row for row in sorted(records, key=lambda item: str(item["id"]))
                      if row["id"] not in chosen_ids and len(chosen) < limit)
    return chosen


def evaluate(
    inferred: list[dict[str, Any]],
    pairs: list[dict[str, Any]],
    selected: list[dict[str, Any]] | None = None,
    classes: Sequence[str] = (),
) -> dict[str, Any]:
    """Aggregate held-out style and transition metrics; tracks remain private."""
    calibration = [row for row in inferred if row["split"] == "calibration" and row.get("truth")]
    eval_rows = [row for row in inferred if row["split"] == "evaluation" and row.get("truth")]
    selected_rows = selected or inferred
    selected_eval_labeled = [
        row for row in selected_rows if row["split"] == "evaluation" and row.get("truth")
    ]

    threshold = 1.01  # No named style unless calibration supports the precision target.
    candidates = sorted({row["confidence"] for row in calibration})
    for candidate in candidates:
        named = [row for row in calibration if row["confidence"] >= candidate]
        if named and sum(row["prediction"] == row["truth"] for row in named) / len(named) >= 0.85:
            threshold = candidate
            break

    named_eval = [row for row in eval_rows if row["confidence"] >= threshold]
    correct = sum(row["prediction"] == row["truth"] for row in named_eval)
    # Only single, unique leaves have an exact counterpart in the model vocabulary.
    families = {label.split("---")[0].strip().casefold() for label in classes}
    leaves = Counter(label.split("---")[-1].strip().casefold() for label in classes)

    def comparable_tag(row):
        name = (row.get("metadataStyle") or row.get("metadata_style") or "").strip().casefold()
        return row["split"] == "evaluation" and name not in families and leaves[name] == 1

    comparable_metadata = [row for row in inferred if comparable_tag(row)]
    selected_metadata = [row for row in selected_rows if comparable_tag(row)]
    metadata_agreements = sum(
        row["prediction"].split("---")[-1].strip().casefold() == row["metadataStyle"].strip().casefold()
        for row in comparable_metadata
    )
    by_id = {row["id"]: row for row in inferred}
    selected_by_id = {row["id"]: row for row in (selected or inferred)}
    pair_mode = "frozenTransitions" if pairs else "allHeldOutCrossArtistPairs"
    if not pairs:
        eval_tracks = [row for row in selected_by_id.values() if row["split"] == "evaluation"]
        pairs = [
            {"from": left["id"], "to": right["id"], "bidirectional": True}
            for index, left in enumerate(eval_tracks)
            for right in eval_tracks[index + 1:]
            if left["artist"].casefold() != right["artist"].casefold()
        ]
    def eligible(pair):
        left = selected_by_id.get(pair.get("from"))
        right = selected_by_id.get(pair.get("to"))
        return (left and right and left["split"] == right["split"] == "evaluation"
                and left["artist"].strip().casefold() != right["artist"].strip().casefold())

    pairs = [pair for pair in pairs if eligible(pair)]
    comparable = []
    for pair in pairs:
        left, right = by_id.get(pair.get("from", "")), by_id.get(pair.get("to", ""))
        if left and right and left["split"] == right["split"] == "evaluation":
            whole = cosine(left["whole"], right["whole"])
            forward = cosine(left["excerpts"][2], right["excerpts"][0])
            boundary = forward
            if pair.get("bidirectional"):
                reverse = cosine(right["excerpts"][2], left["excerpts"][0])
                boundary = (forward + reverse) / 2 if forward is not None and reverse is not None else None
            if whole is not None and boundary is not None:
                comparable.append((whole, boundary))
    return {
        "styleConfidenceThreshold": threshold if threshold <= 1 else None,
        "namedStylePrecision": correct / len(named_eval) if named_eval else None,
        "namedStyleCount": len(named_eval) if eval_rows else None,
        "namedStyleAbstentions": len(selected_eval_labeled) - len(named_eval) if selected_eval_labeled else None,
        "evaluationLabeledTracks": len(selected_eval_labeled),
        "metadataTagComparableTracks": len(comparable_metadata),
        "metadataTagCoverage": len(comparable_metadata) / len(selected_metadata) if selected_metadata else None,
        "metadataTop1Agreement": metadata_agreements / len(comparable_metadata) if comparable_metadata else None,
        "wholeTrackPairCoverage": len(comparable) / len(pairs) if pairs else None,
        "boundaryPairCoverage": len(comparable) / len(pairs) if pairs else None,
        "evaluationPairs": len(comparable),
        "evaluationPairsEligible": len(pairs),
        "pairComparisonMode": pair_mode,
        "meanWholeTrackCosine": sum(pair[0] for pair in comparable) / len(comparable) if comparable else None,
        "meanBoundaryCosine": sum(pair[1] for pair in comparable) / len(comparable) if comparable else None,
        "blindPreference": None,
    }


def wave_inventory(db_path: Path, music_root: Path | None = None) -> dict[str, int]:
    """Count readable Wave-local paths. Never return or persist a private path."""
    uri = db_path.resolve().as_uri() + "?mode=ro"
    with sqlite3.connect(uri, uri=True) as db:
        columns = {row[1] for row in db.execute("PRAGMA table_info(tracks)")}
        if not {"path", "video_id"}.issubset(columns):
            raise ValueError("Wave database has no supported tracks.path/video_id columns")
        paths = [row[0] for row in db.execute("SELECT path FROM tracks WHERE video_id IS NULL")]

    readable = []
    for raw in paths:
        try:
            candidate = Path(raw)
            if candidate.is_file() and os.access(candidate, os.R_OK):
                readable.append(candidate.resolve())
        except (OSError, TypeError, ValueError):
            continue

    result = {"wave_local_rows": len(paths), "wave_readable_local_files": len(readable)}
    if music_root is not None:
        music = {p.resolve().as_posix().casefold() for p in music_root.rglob("*.m4a") if p.is_file()}
        matched = sum(p.as_posix().casefold() in music for p in readable)
        result.update({"music_m4a_paths": len(music), "readable_wave_music_intersection": matched})
    return result


def _silent_subprocess(command: list[str], timeout: float | None = None) -> subprocess.CompletedProcess[bytes]:
    startupinfo = None
    creationflags = 0
    if os.name == "nt":
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        creationflags = subprocess.CREATE_NO_WINDOW
    return subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, check=True, startupinfo=startupinfo,
                          creationflags=creationflags, timeout=timeout)


def make_music_manifest(music_root: Path, output_path: Path, metadata_path: Path) -> dict[str, int]:
    """Read local tags and durations for explicitly authorized files, then save privately."""
    records = []
    counts = Counter()
    for path in sorted(music_root.rglob("*.m4a")):
        counts["found"] += 1
        try:
            probe = _silent_subprocess([
                "ffprobe", "-v", "error", "-show_entries",
                "format=duration:format_tags=artist,genre,title,album,replaygain_track_gain,replaygain_album_gain:stream_tags=artist,genre,title,album,replaygain_track_gain,replaygain_album_gain",
                "-of", "json", str(path),
            ], timeout=20)
            details = json.loads(probe.stdout)
            duration = float(details["format"]["duration"])
            tags = {str(k).casefold(): str(v) for k, v in details["format"].get("tags", {}).items()}
            for stream in details.get("streams", []):
                tags.update({str(k).casefold(): str(v) for k, v in stream.get("tags", {}).items()})
            artist = tags.get("artist", "").strip()
            if not artist:
                counts["missingArtist"] += 1
                artist = f"unknown-artist-{counts['missingArtist']}"
            identity = hashlib.sha256(str(path.resolve()).casefold().encode()).hexdigest()[:16]
            records.append({
                "id": identity,
                "path": str(path.resolve()),
                "artist": artist,
                "title": tags.get("title", "").strip(),
                "album": tags.get("album", "").strip(),
                "duration_seconds": duration,
                "metadata_style": tags.get("genre"),
                "truth": None,
                "hasReplayGain": any(key.startswith("replaygain_") for key in tags),
            })
            counts["readable"] += 1
            if records[-1]["hasReplayGain"]:
                counts["withReplayGain"] += 1
        except (OSError, subprocess.CalledProcessError, subprocess.TimeoutExpired,
                KeyError, TypeError, ValueError, json.JSONDecodeError):
            counts["unreadable"] += 1

    # The owner supplies frozen candidate transitions in this private file. The
    # inventory does not invent queue order from filesystem order.
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    classes = metadata.get("classes")
    if not isinstance(classes, list) or len(classes) != 400:
        raise ValueError("official metadata must contain the model's 400 ordered style names")
    manifest = {"classes": classes, "tracks": records, "pairs": []}
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return dict(sorted(counts.items()))


def load_model(model_path: Path, threads: int | None = None):
    try:
        import numpy as np
        import librosa
        import onnxruntime as ort
    except ImportError as error:
        raise RuntimeError(
            "Inference requires an isolated environment with numpy, librosa and onnxruntime; "
            "see docs/research/2144-local-audio-similarity.md"
        ) from error
    options = ort.SessionOptions()
    if threads is not None:
        options.intra_op_num_threads = threads
        options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(model_path), options, providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    output_shapes = {item.name: item.shape for item in session.get_outputs()}
    prediction_name = next((name for name, shape in output_shapes.items() if shape[-1] == 400), None)
    embedding_name = next((name for name, shape in output_shapes.items() if shape[-1] == 1280), None)
    if prediction_name is None or embedding_name is None:
        raise RuntimeError(f"Unexpected ONNX outputs: {output_shapes}")

    def infer(audio):
        bands = librosa.feature.melspectrogram(
            y=audio, sr=SAMPLE_RATE, n_fft=512, hop_length=256, n_mels=96, power=2.0
        )
        log_bands = np.log10(10_000 * bands + 1).T.astype(np.float32, copy=False)
        if len(log_bands) < 128:
            raise ValueError("audio is shorter than one model patch")
        starts = range(0, len(log_bands) - 128 + 1, 62)
        patches = np.stack([log_bands[start:start + 128] for start in starts])
        prediction, embedding = session.run(
            [prediction_name, embedding_name], {input_name: patches}
        )
        return embedding.reshape(-1, 1280).mean(axis=0), prediction.reshape(-1, 400).mean(axis=0)

    return infer


def queue_pairs(tracks, references, orders):
    """Keep unique local matches without jumping across gaps or between sessions."""
    def key(title, artist, album):
        return tuple((value or "").strip().casefold() for value in (title, artist, album))

    index = defaultdict(list)
    for track in tracks:
        index[key(track["title"], track["artist"], track["album"])].append(track)
    matches = {}
    for recording, refs in references.items():
        hits = {
            track["id"] for title, artist, album, duration in refs if duration and title and artist
            for track in index[key(title, artist, album)]
            if abs(track["duration_seconds"] - duration / 1000) <= 2
        }
        if len(hits) == 1:
            matches[recording] = hits.pop()
    return [
        {"from": matches[a], "to": matches[b]}
        for order in orders for a, b in zip(order, order[1:])
        if a in matches and b in matches and matches[a] != matches[b]
    ]


def replay_manifest(manifest, root):
    """Attach the private #2143 replay edges to the authorized local manifest."""
    def read(name):
        return json.loads((root / name).read_text(encoding="utf-8-sig"))

    frozen = read("frozen-sample.json")["rows"]
    refs = {str(row["recording"]): [frozen[i][1:5] for i in row["copies"]]
            for row in read("fill-decisions.json")["decisions"]}
    sessions = read("radio-baseline-orders.json")
    orders = []
    for session in sessions:
        name = session["session"]
        if Path(name).name != name or not name.startswith("pool") or not name.endswith(".json"):
            raise ValueError("Use the first-page capture from #2143")
        pool = read(Path("open-check/queue-eval") / name)
        for song in [pool["seed"], *pool["page"]]:
            refs["video:" + song["videoId"]] = [
                (song["title"], ", ".join(song["artists"]), song["album"], song["durationMs"])
            ]
        orders.append([key for batch in session["batches"] for key in batch["recordings"]])
    pairs = queue_pairs(manifest["tracks"], refs, orders)
    if not pairs:
        raise ValueError("No matching transitions in this replay")
    ids = {endpoint for pair in pairs for endpoint in pair.values()}
    return dict(manifest, pairs=pairs, tracks=[row for row in manifest["tracks"] if row["id"] in ids])


def run_manifest(
    manifest_path: Path,
    output_path: Path,
    model_path: Path,
    max_tracks: int | None = None,
    replay_root: Path | None = None,
) -> dict[str, Any]:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if replay_root is not None:
        manifest = replay_manifest(manifest, replay_root)
    rows = manifest.get("tracks", [])
    if not isinstance(rows, list):
        raise ValueError("manifest.tracks must be a list")
    prepared = artist_holdout(stratified_sample(rows, max_tracks))
    infer = load_model(model_path)
    usable: list[dict[str, Any]] = []
    abstentions = Counter()
    classes = manifest.get("classes")
    if not isinstance(classes, list) or len(classes) != 400:
        raise ValueError("manifest.classes must contain the model's 400 ordered style names")

    track_elapsed: list[float] = []
    started_run = time.perf_counter()
    for index, row in enumerate(prepared):
        started_track = time.perf_counter()
        path = Path(row["path"])
        if not path.is_file() or not os.access(path, os.R_OK):
            abstentions["unreadable"] += 1
            continue
        duration = float(row["duration_seconds"])
        offsets = excerpt_offsets(duration)
        if offsets is None:
            abstentions["shorterThanThirtySeconds"] += 1
            continue
        try:
            ffmpeg_audio = _silent_subprocess([
                "ffmpeg", "-nostdin", "-v", "error", "-i", str(path), "-vn", "-ac", "1",
                "-ar", str(SAMPLE_RATE), "-f", "f32le", "-acodec", "pcm_f32le", "pipe:1",
            ])
            import numpy as np
            audio = np.frombuffer(ffmpeg_audio.stdout, dtype="<f4")
            whole, styles = infer(audio)
            excerpts = [
                infer(audio[int(start * SAMPLE_RATE):int((start + EXCERPT_SECONDS) * SAMPLE_RATE)])[0]
                for start in offsets
            ]
            del audio, ffmpeg_audio
        except Exception:
            abstentions["decodeOrInferenceFailure"] += 1
            continue
        top = sorted(range(len(styles)), key=lambda i: float(styles[i]), reverse=True)[:5]
        usable.append({
            "id": str(row.get("id", index)),
            "artist": str(row["artist"]),
            "split": row["split"],
            "truth": row.get("truth"),
            "metadataStyle": row.get("metadata_style"),
            "hasReplayGain": row.get("hasReplayGain", False),
            "whole": whole.tolist(),
            "excerpts": [embedding.tolist() for embedding in excerpts],
            "prediction": str(classes[top[0]]),
            "confidence": float(styles[top[0]]),
            "styles": [(str(classes[i]), float(styles[i])) for i in top],
        })
        track_elapsed.append(time.perf_counter() - started_track)

    counts = Counter(row["split"] for row in usable)
    summary: dict[str, Any] = {
        "inputTracks": len(rows),
        "sampledTracks": len(prepared),
        "inferredTracks": len(usable),
        "calibrationTracks": counts["calibration"],
        "evaluationTracks": counts["evaluation"],
        "abstentions": dict(sorted(abstentions.items())),
        "desktopTotalSeconds": round(time.perf_counter() - started_run, 3),
        "medianDesktopSecondsPerTrack": round(statistics.median(track_elapsed), 3) if track_elapsed else None,
        "p95DesktopSecondsPerTrack": round(sorted(track_elapsed)[max(0, math.ceil(len(track_elapsed) * 0.95) - 1)], 3) if track_elapsed else None,
    }
    summary.update(evaluate(usable, manifest.get("pairs", []), prepared, classes))
    # Keep all track-level vectors local in the requested output, which must live
    # outside the checkout. The report alongside it contains aggregate-only data.
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps({"summary": summary, "privateTracks": usable}, indent=2), encoding="utf-8")
    return summary


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    inventory = sub.add_parser("inventory", help="count readable Wave-local files without printing paths")
    inventory.add_argument("--db", type=Path, default=Path(os.environ.get("APPDATA", "")) / "Wave" / "wave.db")
    inventory.add_argument("--music-root", type=Path)
    run = sub.add_parser("run", help="run local inference; output contains private per-track vectors")
    manifest = sub.add_parser("manifest", help="inventory authorized M4A paths into a private manifest")
    manifest.add_argument("--music-root", type=Path, required=True)
    manifest.add_argument("--metadata", type=Path, required=True)
    manifest.add_argument("--output", type=Path, required=True)
    run.add_argument("--manifest", type=Path, required=True)
    run.add_argument("--output", type=Path, required=True)
    run.add_argument("--model", type=Path, required=True)
    run.add_argument("--replay-root", type=Path, help="private #2143 capture replay directory")
    run.add_argument("--max-tracks", type=int, help="stable genre-stratified sample; default runs all tracks")
    args = parser.parse_args(argv)
    try:
        if args.command == "inventory":
            print(json.dumps(wave_inventory(args.db, args.music_root), sort_keys=True))
        else:
            if args.command == "manifest":
                print(json.dumps(make_music_manifest(args.music_root, args.output, args.metadata), sort_keys=True))
            else:
                if args.max_tracks is not None:
                    if args.max_tracks < 1:
                        raise ValueError("--max-tracks must be at least 1")
                print(json.dumps(run_manifest(args.manifest, args.output, args.model, args.max_tracks, args.replay_root), sort_keys=True))
    except (OSError, ValueError, RuntimeError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
