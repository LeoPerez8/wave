"""Offline comparison against hidden direct links. Never use labels to stop a search."""

import json, hashlib, re, sqlite3, os
from pathlib import Path
from collections import Counter
from desktop_sound_estimates import _FEATURED, matching_ids


def queries(t):
    title = t["title"]
    artist = t["artist"] or ""
    main = re.split(
        r"\s*(?:,|;|\s&\s|\sfeat\.?\s|\sft\.?\s|\sfeaturing\s)\s*", artist, flags=re.I
    )[0].strip()
    base = _FEATURED.sub("", title).strip()
    return list(dict.fromkeys([(title, artist), (base, main), (base, None)]))


def collect(track, read_page):
    pages = []
    for title, artist in queries(track):
        rows = read_page(title, artist) if len(title.strip()) >= 3 else []
        pages.append(rows)
        if matching_ids(track, rows):
            break
    return pages


def measure(cases):
    counts = Counter()
    for track, truth, pages in cases:
        counts["total"] += 1
        rows = [r for page in pages for r in page]
        counts["initial"] += any(r.get("isrc") == truth for r in pages[0])
        counts["retrieved"] += any(r.get("isrc") == truth for r in rows)
        counts["triedFallback"] += len(pages) > 1
        counts["saturated"] += any(len(p) == 50 for p in pages)
        counts["empty"] += not rows

        def compatible_codes(options):
            matching = set(matching_ids(track, options))
            return {r.get("isrc") for r in options if str(r["id"]) in matching}

        def single(codes):
            return len(codes) == 1 and bool(
                re.fullmatch("[A-Z]{2}[A-Z0-9]{3}[0-9]{7}", next(iter(codes)) or "")
            )

        codes = compatible_codes(rows)
        counts["matched"] += bool(codes)
        counts["retained"] += truth in codes
        counts["ambiguous"] += len(codes) > 1
        if single(codes):
            counts["unique"] += 1
            counts["uniqueCorrect"] += truth in codes
        # Reuse only the alternatives actually returned. Do not run new
        # searches after removing the target or count this as ordinary precision.
        rivals = [row for row in rows if row.get("isrc") != truth]
        if rivals:
            counts["withRivals"] += 1
            counts["falseSingleton"] += single(compatible_codes(rivals))
        if any(row.get("isrc") == truth for row in rows) and not any(
            row.get("isrc") == truth for row in pages[0]
        ):
            hit = next(
                i
                for i, page in enumerate(pages)
                if any(r.get("isrc") == truth for r in page)
            )
            counts["leadArtist" if queries(track)[hit][1] else "titleOnly"] += 1
    return counts


def page_key(title, artist):
    params = dict(searchText=title, size=50)
    if artist:
        params.update(artist=artist)
    return hashlib.sha256(json.dumps(params).encode()).hexdigest()


def main():
    links = json.loads(Path("direct-private.json").read_text())
    cache = {
        x["k"]: x["rows"]
        for x in map(json.loads, Path("search-pages.jsonl").read_text().splitlines())
    }

    def lookup(title, artist):
        rows = cache.get(page_key(title, artist))
        if rows is None:
            raise ValueError("Incomplete cache or changed Library")
        return rows

    db = sqlite3.connect(
        (Path(os.environ["APPDATA"]) / "Wave/wave.db").as_uri() + "?mode=ro", uri=True
    )
    db.row_factory = sqlite3.Row
    tracks = {}
    for row in db.execute(
        "select video_id,title,artist_credit artist,duration_ms/1000.0 duration_seconds from tracks order by id"
    ):
        if row["video_id"] in links:
            tracks.setdefault(row["video_id"], dict(row))
    db.close()
    print(
        json.dumps(
            measure((t, links[v], collect(t, lookup)) for v, t in tracks.items())
        )
    )


if __name__ == "__main__":
    main()
