"""Sensitivity analysis on frozen blind Core decisions. No network or profile writes."""

from collections import Counter
from pathlib import Path
import json
import re


def replay(cases, tolerance_ms):
    counts = Counter()
    for duration, truth, exact in cases:
        counts["pages"] += 1
        eligible = [
            code
            for code, length, compatible in exact
            if compatible and abs(duration - length) <= tolerance_ms
        ]
        if len(eligible) == 1:
            counts["accepted"] += 1
            counts["literal"] += eligible[0] == truth
            counts["correct"] += eligible[0].upper() == truth
        if any(code.upper() != truth for code, _, _ in exact):
            counts["negatives"] += 1
            false = sum(c.upper() != truth for c in eligible) == 1
            counts["false_accepts"] += false
            kind = (
                "removed"
                if any(c.upper() == truth for c, _, _ in exact)
                else "already_absent"
            )
            counts[kind] += 1
            counts[kind + "_false"] += false
    return counts


def read(name):
    return json.loads(Path(name + ".json").read_text(encoding="utf8"))


def cases():
    queries = read("queries")
    truth = read("truth")
    for decision in read("decisions"):
        if decision["page"] != "complete" or decision["bad"]:
            continue
        i = decision["i"]
        page = read(f"search-{i}")
        rows = page["content"]
        if (
            page["page"] != 0
            or page["totalPages"] > 1
            or page["totalElements"] != len(rows)
            or [row["id"] for row in rows] != decision["ids"]
        ):
            raise ValueError("Page differs from frozen decision")
        exact = []
        for j in decision["exact"]:
            row = rows[j]
            if not re.fullmatch(
                "[A-Z]{2}[A-Z0-9]{3}[0-9]{7}", (row.get("isrc") or "").upper()
            ):
                raise ValueError("Incomplete label")
            exact.append((row["isrc"], row["durationMs"], j in decision["compatible"]))
        yield queries[i]["durationMs"], truth[i]["code"], exact


if __name__ == "__main__":
    frozen = list(cases())
    print(json.dumps({ms: replay(frozen, ms) for ms in (1000, 750, 500, 250, 100)}))
