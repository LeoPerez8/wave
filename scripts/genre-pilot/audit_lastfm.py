"""Count Last.fm losses and hypothetical fills. Never print library metadata."""
from collections import Counter
import json
from pathlib import Path
import subprocess
import sys

from build_lastfm import LEVELS, clean, genre, make_index, source_rows


def core(expression, data):
    # Use the same family table and credit normalization as the phone.
    program = """
        import {readFileSync} from 'node:fs';
        import {genreFamily, genreCredit, songLookup} from './packages/core/src/index.ts';
        const input = JSON.parse(readFileSync(0, 'utf8'));
        console.log(JSON.stringify(input.map(""" + expression + ")));"
    return json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", program],
        cwd=Path(__file__).resolve().parents[2], input=json.dumps(data).encode(),
    ))


def source_results(index):
    levels = [set(level.split()) for level in LEVELS]
    tags = sorted(set.union(*levels))
    families = dict(zip(tags, core("label => genreFamily(label)?.key ?? null",
                                   [genre({tag}) for tag in tags])))

    def classify(label, flags):
        if label:
            return "exact"
        if flags is None:
            return "duplicate"
        for level in levels:
            tied = flags & level
            if not tied:
                continue
            values = {families[tag] for tag in tied}
            if None in values or len(values) != 1:
                return "mixed"
            if "cover" in flags:
                return "cover"
            if any(families[tag] not in values for tag in flags & families.keys()):
                return "lower conflict"
            return "family"
        return "no genre"

    return {key: classify(*record) for key, record in index.items()}


def folded(key):
    return tuple("".join(c for c in part if c.isalnum()) for part in key)


def audit(index, songs):
    results = source_results(index)
    artists = {artist for artist, _ in index}
    aliases = {}
    for key, result in results.items():
        alias = folded(key)
        aliases[alias] = "collision" if alias in aliases else result
    folded_empty, folded_tagged = Counter(), Counter()
    replacements = 0
    empty, tagged = Counter(), Counter()
    for artist, title, year, current in songs:
        counts = tagged if current and current.strip() else empty
        if not year or year < 1:
            counts["unknown year"] += 1
        elif year > 2020:
            counts["newer"] += 1
        elif not artist or not title:
            counts["missing metadata"] += 1
        else:
            key = clean(artist), clean(title)
            if key not in results:
                counts["title absent" if key[0] in artists else "artist absent"] += 1
                alias = aliases.get(folded(key))
                if alias:
                    rejected = folded_empty if counts is empty else folded_tagged
                    rejected[alias] += 1
                continue
            counts[results[key]] += 1
            label, _ = index[key]
            if label and counts is tagged and clean(label) != clean(current):
                replacements += 1
    return {
        "source": Counter(results.values()),
        "empty": empty,
        "tagged": tagged,
        "candidate fills": empty["family"],
        "exact replacements": replacements,
        "folded collisions": sum(value == "collision" for value in aliases.values()),
        "folded empty": folded_empty,
        "folded tagged": folded_tagged,
    }


if __name__ == "__main__":
    songs = []
    if len(sys.argv) > 2:
        songs = core("""file => {
            const song = songLookup({...file, album: file.album ?? ''});
            return [song && genreCredit(song.artist), song?.title, file.year, file.genre];
        }""", json.loads(Path(sys.argv[2]).read_text(encoding="utf8")))
    totals = Counter()

    def records():
        for artist, title, flags in source_rows(Path(sys.argv[1])):
            totals["rows"] += 1
            if not artist or not title:
                totals["missing credit or title"] += 1
            yield artist, title, flags

    report = audit(make_index(records()), songs)
    report["input"] = totals
    print(json.dumps(report, indent=2, sort_keys=True))
