"""Exploratory only. Matching snapshots cannot prove identity between them."""

import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path

from stream_search import development_starts


def _bindings(path):
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        return {
            str(row[0]): row[1:]
            for row in db.execute(
                "SELECT id, video_id, path, title, artist_credit, duration_ms, "
                "added_at, size_bytes, modified_at, recording_key FROM tracks"
            )
        }


def stable_local(desktop, before):
    starts = list(development_starts(desktop, all_candidates=True))
    wal = Path(str(before) + "-wal")
    if (wal.exists() and wal.stat().st_size) or before.stat().st_mtime * 1000 >= min(
        row["capturedAt"] for row in starts
    ):
        raise ValueError("Expected the pre-study Library snapshot")
    earlier = _bindings(before)
    current = _bindings(desktop / "wave.db")
    stable = {}
    for row in starts:
        for candidate in row["candidates"]:
            track = candidate["trackId"]
            if (
                candidate["snapshot"]["source"] != "library"
                or track != candidate["recordingId"]
                or track != candidate["snapshot"]["trackId"]
            ):
                continue
            prior = earlier.get(track)
            if prior and prior[0] and prior == current.get(track):
                stable[track] = prior[0]
    return stable


def main():
    base = Path.home() / ".wave/genre-pilot"
    output = base / "2159-direct/all-candidates/stable-local.json"
    bindings = stable_local(
        Path(os.environ["APPDATA"]) / "Wave", base / "pc-fix-2151/before.db"
    )
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_text(json.dumps(bindings), encoding="utf8")
    print(json.dumps(dict(stable=len(bindings))))


if __name__ == "__main__":
    main()
