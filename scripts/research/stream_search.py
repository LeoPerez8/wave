"""Private ReccoBeats collector for the desktop development sample only."""

import argparse
import hashlib
import json
import os
import re
import shutil
import sqlite3
import time
from contextlib import closing
from pathlib import Path

from desktop_sound_estimates import matching_ids
from direct_search import collect, normalized_code, page_key, search_params


def _read(path):
    if path.exists():
        with path.open(encoding="utf8") as source:
            for line in source:
                yield json.loads(line)


def _append(path, **row):
    with path.open("a", encoding="utf8") as output:
        print(json.dumps(row), file=output)


def development_starts(desktop, all_candidates=False):
    captures = desktop / "queue-captures/development.jsonl"
    if not captures.is_file():
        raise ValueError("Missing development sample")
    rows = list(_read(captures))
    if all_candidates and (
        len(rows) != 50 or len({row["sessionId"] for row in rows}) != 50
    ):
        raise ValueError("Expected 50 distinct development sessions")
    for row in rows:
        if (
            row.get("kind") != "sampled-library-seed"
            or row.get("cohort") != "development"
            or row.get("phase") != "start"
            or row.get("settings", {}).get("silent") is not True
            or row.get("platform") != "desktop"
            or row.get("playableTail") != row["seed"]["id"]
        ):
            if all_candidates:
                raise ValueError("Unexpected development capture")
            continue
        yield row


def _songs(starts, all_candidates):
    songs = {}
    for row in starts:
        for candidate in row["candidates"]:
            snapshot = candidate["snapshot"]
            if (
                not all_candidates and candidate["trackId"] not in row["accepted"]
            ) or snapshot["source"] != "stream":
                continue
            song = snapshot["song"]
            video = song["videoId"]
            if (
                not video
                or candidate["trackId"] != "yt:" + video
                or candidate["recordingId"] != video
            ):
                raise ValueError("Inconsistent capture")
            metadata = dict(
                title=song["title"],
                artist=", ".join(song["artists"]),
                duration_seconds=(song["durationMs"] or 0) / 1000,
            )
            if songs.setdefault(video, metadata) != metadata:
                raise ValueError("Conflicting stream metadata")
    return songs


class _BudgetReached(Exception):
    pass


def collect_streams(
    desktop, cache, get, max_requests, *, sleep=time.sleep, all_candidates=False
):
    requests = 0

    def request(endpoint, params):
        nonlocal requests
        for attempt in range(3):
            if requests >= max_requests:
                raise _BudgetReached
            sleep(5 if endpoint == "audio-features" else 1.4)
            if db.execute(
                "SELECT 1 FROM desktop_synced_preferences "
                "WHERE key='settings.findLyricsAndGenre' AND value='off'"
            ).fetchone():
                raise RuntimeError("Online lookup disabled")
            requests += 1
            start = time.monotonic()
            response = get(
                "https://api.reccobeats.com/v1/" + endpoint,
                params=params,
                timeout=18,
                allow_redirects=False,
            )
            ms = round(1000 * (time.monotonic() - start))
            status = response.status_code
            if status == 200:
                return response.json(), ms
            if status == 400:
                return None, ms
            if attempt == 2 or (status != 429 and status < 500):
                raise RuntimeError("Provider unavailable")
            throttled = status in (429, 503)
            delay = response.headers.get("Retry-After", "60" if throttled else "0")
            if not delay.isdigit() or int(delay) > 300:
                raise RuntimeError("Provider throttled")
            sleep(max(int(delay), (15 if throttled else 5) * 2**attempt))

    try:
        uri = (desktop / "wave.db").as_uri() + "?mode=ro"
        with closing(sqlite3.connect(uri, uri=True)) as db:
            _collect(desktop, cache, request, all_candidates)
    except _BudgetReached:
        return dict(requests=requests, complete=False)
    return dict(requests=requests, complete=True)


def _collect(desktop, cache, request, all_candidates):
    starts = list(development_starts(desktop, all_candidates))
    songs = _songs(starts, all_candidates)
    if all_candidates:
        expanded = cache / "all-candidates"
        expanded.mkdir(parents=True, exist_ok=True)
        fingerprint = expanded / "development.sha256"
        digest = hashlib.sha256(json.dumps(starts, sort_keys=True).encode()).hexdigest()
        if fingerprint.exists():
            if fingerprint.read_text() != digest:
                raise ValueError("Development sample changed")
        else:
            fingerprint.write_text(digest)
        for name in (
            "search-pages.jsonl",
            "stream-check.jsonl",
            "feature-pages.jsonl",
            "expanded-features.jsonl",
            "stream-features.jsonl",
            "stream-rejections.jsonl",
        ):
            if (cache / name).exists() and not (expanded / name).exists():
                shutil.copyfile(cache / name, expanded / name)
        cache = expanded
    cache.mkdir(parents=True, exist_ok=True)
    searches = cache / "search-pages.jsonl"
    saved = {row["k"]: row["rows"] for row in _read(searches)}
    checks = cache / "stream-check.jsonl"
    checked = {row["id"]: row["codes"] for row in _read(checks)}

    rejections = cache / "stream-rejections.jsonl"
    rejected = list(_read(rejections))
    queries = {row["query"] for row in rejected if "query" in row}
    batches = {tuple(row["batch"]) for row in rejected if "batch" in row}

    def search(title, artist):
        nonlocal answered
        key = page_key(title, artist)
        if key in saved:
            answered = True
            return saved[key]
        if key in queries:
            return []
        data, _ = request("track/search", search_params(title, artist))
        if data is None:
            _append(rejections, query=key)
            queries.add(key)
            return []
        answered = True
        rows = data["content"]
        _append(searches, k=key, rows=rows, total=data.get("totalElements"))
        saved[key] = rows
        return rows

    for video, track in songs.items():
        if video in checked:
            continue
        answered = False
        pages = collect(track, search)
        if not answered:
            continue
        rows = [row for page in pages for row in page]
        ids = set(matching_ids(track, rows))
        codes = sorted({normalized_code(row) for row in rows if str(row["id"]) in ids})
        _append(checks, id=video, codes=codes, matched=len(ids), pages=len(pages))
        checked[video] = codes

    needed = set()
    for video in songs:
        codes = {code.upper() for code in checked.get(video, [])}
        if len(codes) == 1:
            code = codes.pop()
            if re.fullmatch("[A-Z]{2}[A-Z0-9]{3}[0-9]{7}", code):
                needed.add(code)
    features = cache / "stream-features.jsonl"
    checks.touch(exist_ok=True)
    features.touch(exist_ok=True)
    for path in (
        cache / "feature-pages.jsonl",
        cache / "expanded-features.jsonl",
        features,
    ):
        for page in _read(path):
            needed.difference_update(code.upper() for code in page["asked"])

    def fetch(batch):
        data = None
        if tuple(batch) not in batches:
            data, ms = request("audio-features", dict(ids=",".join(batch)))
            if data is None:
                _append(rejections, batch=batch)
                batches.add(tuple(batch))
        if data is None:
            if len(batch) == 1:
                return
            middle = len(batch) // 2
            fetch(batch[:middle])
            fetch(batch[middle:])
            return
        rows = [
            dict(row, isrc=normalized_code(row))
            for row in data["content"]
            if normalized_code(row) in batch
        ]
        _append(features, asked=batch, ms=ms, rows=rows)

    pending = sorted(code for code in needed if (code,) not in batches)
    for index in range(0, len(pending), 40):
        fetch(pending[index : index + 40])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--online",
        action="store_true",
        required=True,
        help="Send titles, artists and unambiguous recording codes to ReccoBeats",
    )
    parser.add_argument("--max-requests", type=int, default=100)
    parser.add_argument(
        "--all-candidates",
        action="store_true",
        help="Include rejected streams from the 50 silent desktop starts in a separate cache",
    )
    args = parser.parse_args()
    if not 1 <= args.max_requests <= 1000:
        parser.error("Expected a request budget between 1 and 1000")

    import requests

    desktop = Path(os.environ["APPDATA"]) / "Wave"
    cache = Path.home() / ".wave/genre-pilot/2159-direct"
    try:
        with requests.Session() as session:
            result = collect_streams(
                desktop,
                cache,
                session.get,
                args.max_requests,
                all_candidates=args.all_candidates,
            )
    except requests.RequestException:
        raise SystemExit("Network failure. Cached progress retained.") from None
    except RuntimeError as error:
        raise SystemExit(str(error)) from None
    except (OSError, sqlite3.Error, ValueError, KeyError, TypeError, AttributeError):
        raise SystemExit(
            "Collection stopped. Check private inputs and network."
        ) from None
    print(json.dumps(result))


if __name__ == "__main__":
    main()
