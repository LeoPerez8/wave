#!/usr/bin/env python3
"""Aggregate a private desktop sound-estimate benchmark without exposing track data.

Input JSON is local-only and has {"tracks": [{"id", "artist", "references": {},
"estimates": {}}]}. Each dimension is evaluated independently on artist-held-out
rows. Missing estimates stay in the denominator and count as misses. No audio is
opened, decoded, uploaded, or written by this aggregator.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from pathlib import Path
from typing import Any

DIMENSIONS = ("energy", "acousticness", "valence")
SALT = "wave-2155-v1"
TOLERANCE = 0.10
TARGET = 0.90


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
        "modelTimingSeconds": None,
        "peakMemoryBytes": None,
        "playbackInterference": "not-measured",
        "silenceShortFailureInterruptionChecks": "not-run-without-a-permitted-estimator",
        "dimensions": {},
    }
    for dimension in DIMENSIONS:
        refs = [finite_unit(row.get("references", {}).get(dimension)) for row in evaluation]
        estimates = [finite_unit(row.get("estimates", {}).get(dimension)) for row in evaluation]
        paired = [(ref, estimate) for ref, estimate in zip(refs, estimates) if ref is not None and estimate is not None]
        within = sum(abs(ref - estimate) <= TOLERANCE for ref, estimate in paired)
        errors = [abs(ref - estimate) for ref, estimate in paired]
        output["dimensions"][dimension] = {
            "evaluationDenominator": len(evaluation),
            "referenceAvailable": sum(ref is not None for ref in refs),
            "estimateAvailable": sum(estimate is not None for estimate in estimates),
            "paired": len(paired),
            "withinTolerance": within,
            "withinToleranceShareOfEvaluation": within / len(evaluation) if evaluation else None,
            "withinToleranceShareOfPaired": within / len(paired) if paired else None,
            "meanAbsoluteError": sum(errors) / len(errors) if errors else None,
            "referenceExtremes": {
                "low": sum(ref is not None and ref <= 0.1 for ref in refs),
                "high": sum(ref is not None and ref >= 0.9 for ref in refs),
            },
            "qualified": bool(evaluation) and within / len(evaluation) >= TARGET,
        }
    return output


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path, help="private local JSON input")
    parser.add_argument("--output", required=True, type=Path, help="private local JSON aggregate")
    args = parser.parse_args()
    result = aggregate(json.loads(args.input.read_text(encoding="utf-8")))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
