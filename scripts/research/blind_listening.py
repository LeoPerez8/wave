"""Owner-operated, private Magic Queue listening test. See blind-listening.md."""
import hashlib
import io
import re
import sys
import wave
from pathlib import Path
import json
import secrets
import sqlite3
from contextlib import closing

SIZE = 100


def validate(sample):
    if not isinstance(sample, list) or len(sample) != SIZE:
        raise ValueError("Exactly 100 comparisons are required.")
    sessions, excerpts = set(), set()
    for row in sample:
        session = str(row["session"]).strip()
        before, after = row["baseline"], row["proposed"]
        if (type(row["session"]) not in (str, int) or not session or session in sessions
                or not isinstance(before, list) or not isinstance(after, list)
                or not all(isinstance(x, str) and x.strip() for x in [row["seed"], *before, *after])
                or before == after or sorted(before) != sorted(after)):
            raise ValueError("Invalid comparison or repeated session.")
        excerpt = tuple(sorted((tuple(before), tuple(after))))
        if excerpt in excerpts:
            raise ValueError("Repeated excerpt.")
        sessions.add(session)
        excerpts.add(excerpt)


def listen(sample, path, play, ask, audio_hash=""):
    """Play concealed sequences. Only a complete pair of judgments is committed."""
    validate(sample)
    digest = hashlib.sha256(json.dumps([sample, audio_hash], sort_keys=True).encode()).hexdigest()
    with closing(sqlite3.connect(path)) as db:
        db.execute("CREATE TABLE IF NOT EXISTS study (id INTEGER PRIMARY KEY, digest TEXT, key TEXT)")
        db.execute("CREATE TABLE IF NOT EXISTS votes (trial INTEGER PRIMARY KEY, smoothness TEXT, seedFit TEXT)")
        with db:
            if not db.execute("SELECT 1 FROM study").fetchone():
                key = "".join(secrets.choice("AB") for _ in sample)
                db.execute("INSERT OR IGNORE INTO study VALUES (1, ?, ?)", (digest, key))
        saved, key = db.execute("SELECT digest, key FROM study WHERE id=1").fetchone()
        if saved != digest:
            raise ValueError("The frozen sample has changed.")
        done = db.execute("SELECT COUNT(*) FROM votes").fetchone()[0]
        for i in range(done, len(sample)):
            row = sample[i]
            heard = set()
            while True:
                prompt = f"{i+1}/{SIZE} | a/b: listen | q: pause"
                if len(heard) == 2:
                    prompt += " | v: vote"
                action = ask(prompt + " > ").strip().upper()
                if action == "Q":
                    return {"completed": i}
                if action in ("A", "B"):
                    order = "proposed" if action == key[i] else "baseline"
                    play([row["seed"], *row[order]])
                    heard.add(action)
                if action == "V" and len(heard) == 2:
                    break
            answers = []
            for category in ("Smoothness", "Seed fit"):
                while True:
                    choice = ask(category + " [A/B/tie, q: pause] > ").strip().upper()
                    if choice == "Q":
                        return {"completed": i}
                    if choice in ("A", "B", "TIE"):
                        answers.append("tie" if choice == "TIE" else choice)
                        break
            with db:
                db.execute("INSERT INTO votes VALUES (?, ?, ?)", (i, *answers))
        rows = db.execute("SELECT trial, smoothness, seedFit FROM votes ORDER BY trial").fetchall()
        if len(rows) != SIZE or any(i != row[0] or any(v not in ("A", "B", "tie")
                                     for v in row[1:]) for i, row in enumerate(rows)):
            raise ValueError("Invalid ballot.")

        def counts(column):
            wins = sum(row[column] == key[row[0]] for row in rows)
            ties = sum(row[column] == "tie" for row in rows)
            return dict(wins=wins, ties=ties, losses=SIZE-wins-ties)

        smooth, fit = counts(1), counts(2)
        return dict(completed=SIZE, smoothness=smooth, seedFit=fit,
                    listeningPassed=smooth["wins"] >= 65 and fit["wins"] >= fit["losses"])


def render(folder, sequence, seconds):
    """Join prepared PCM clips in memory without titles or file metadata."""
    audio = io.BytesIO()
    with wave.open(audio, "wb") as out:
        out.setparams((2, 2, 44100, 0, "NONE", ""))
        for token in sequence:
            if not re.fullmatch(r"[a-zA-Z0-9_-]+", token):
                raise ValueError("Invalid clip identifier.")
            path = folder / (token + ".wav")
            if path.resolve().parent != folder.resolve():
                raise ValueError("Clip outside study.")
            with wave.open(str(path), "rb") as clip:
                if clip.getparams()[:3] != (2, 2, 44100):
                    raise ValueError("Unexpected PCM format.")
                frames = clip.readframes(44100 * seconds)
                if len(frames) != 44100 * seconds * 4:
                    raise ValueError("Incomplete excerpt.")
                out.writeframesraw(frames)
    return audio.getvalue()


def main(folder):
    import winsound

    if not sys.stdin.isatty() or Path(__file__).resolve().parents[2] in folder.parents:
        raise ValueError("Use an interactive terminal and a private study directory.")
    sample = json.loads((folder / "study.json").read_text(encoding="utf-8-sig"))
    validate(sample)
    digest = hashlib.sha256()
    for token in sorted({x for row in sample for x in [row["seed"], *row["baseline"]]}):
        digest.update(render(folder, [token], 8))

    def play(sequence):
        winsound.PlaySound(render(folder, sequence, 8),
                           winsound.SND_MEMORY | winsound.SND_NODEFAULT)

    print(json.dumps(listen(sample, folder / "progress.sqlite", play, input,
                            digest.hexdigest()), indent=2))


if __name__ == "__main__":
    try:
        main(Path(sys.argv[1]).resolve())
    except (KeyboardInterrupt, EOFError):
        print("Paused. Completed votes saved.")
    except (OSError, RuntimeError, ImportError, ValueError, IndexError, KeyError,
            TypeError, sqlite3.Error, wave.Error):
        sys.exit("Study unavailable. Check private study files and Windows audio output.")
