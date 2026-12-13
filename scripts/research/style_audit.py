"""Owner-only local listening for recording styles. No network or shared state."""
import hashlib
import json
import random
import sqlite3
import subprocess
import sys
from contextlib import closing
from pathlib import Path


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def load(folder):
    sheet, key = [json.loads((folder / name).read_text(encoding="utf-8-sig"))
                  for name in ("sample.json", "answer-key.json")]
    ids = [r["sampleId"] for r in sheet["rows"]]
    rows = key["rows"]
    if (not sheet["frozen"] or key["sampleSha256"] != fingerprint(sheet)
            or not ids or len(set(ids)) != len(ids)
            or ids != [r["sampleId"] for r in rows]
            or len({r["filePath"] for r in rows}) != len(ids)):
        raise ValueError("Invalid sample")
    for row in rows:
        names = [item[0] for item in row["predictedStyles"]]
        if row["split"] != "evaluation" or not names or len(set(names)) != len(names):
            raise ValueError("Invalid candidates")
    return rows, fingerprint(key)


def summarize(pairs):
    n = len(pairs)
    hits = sum(bool(v) for _, v in pairs)
    primary = sum(bool(v) and r["predictedStyles"][0][0] in v for r, v in pairs)
    extras = sum(len(r["predictedStyles"])-1 for r, _ in pairs)
    # Wilson 95% interval for the observed any-correct proportion.
    p, z = hits/n, 1.96
    center = (p + z*z/(2*n))/(1 + z*z/n)
    margin = z*(p*(1-p)/n + z*z/(4*n*n))**0.5/(1 + z*z/n)
    return dict(total=n, anyCorrect=hits, primaryCorrect=primary,
                extraCorrect=sum(len(v or []) for _, v in pairs)-primary,
                extras=extras, abstained=sum(v is None for _, v in pairs),
                anyCorrectInterval95=[max(0, center-margin), min(1, center+margin)],
                meetsSampleTarget=hits*10 >= n*9)


def audit(folder, play, ask):
    rows, digest = load(folder)
    with closing(sqlite3.connect(folder / "style-votes.sqlite")) as db:
        with db:
            db.execute("CREATE TABLE IF NOT EXISTS study(id INTEGER PRIMARY KEY, digest TEXT)")
            db.execute("CREATE TABLE IF NOT EXISTS vote(id TEXT PRIMARY KEY, labels TEXT)")
            db.execute("INSERT OR IGNORE INTO study VALUES(1,?)", (digest,))
        if db.execute("SELECT digest FROM study WHERE id=1").fetchone()[0] != digest:
            raise ValueError("Sample changed")
        answers = {k:json.loads(v) for k,v in db.execute("SELECT id, labels FROM vote")}
        for row in rows:
            token = row["sampleId"]
            if token in answers:
                continue
            choices = [item[0] for item in row["predictedStyles"]]
            random.Random(digest+token).shuffle(choices)
            played = False
            while True:
                prompt = f"{len(answers)+1}/{len(rows)}  p: ouvir, q: pausar > "
                if played:
                    prompt = "\n".join(f"{i}. {name.replace('---',' / ')}"
                                       for i,name in enumerate(choices,1))
                    prompt += "\nEstilos defensaveis (1,3), none: nenhum, skip: incerto, p: repetir, q: pausar > "
                reply = ask(prompt).strip().lower()
                if reply == "q":
                    return dict(completed=len(answers),total=len(rows))
                if reply == "p":
                    play(Path(row["filePath"]))
                    played = True
                    continue
                if not played:
                    continue
                if reply in ("none","skip"):
                    labels = [] if reply == "none" else None
                else:
                    selected = {s.strip() for s in reply.split(",")}
                    if not selected <= {str(i+1) for i in range(len(choices))}:
                        continue
                    labels = [choices[int(i)-1] for i in sorted(selected)]
                with db:
                    db.execute("INSERT INTO vote VALUES(?,?)",(token,json.dumps(labels)))
                answers[token] = labels
                break
        pairs = [(r,answers[r["sampleId"]]) for r in rows]
        result = summarize(pairs)
        for field, group in [("byOrigin", lambda r:r["modelOrigin"]),
                             ("byPrimaryStyle", lambda r:r["predictedStyles"][0][0])]:
            result[field] = {name:summarize([(r,v) for r,v in pairs if group(r)==name])
                             for name in sorted({group(r) for r in rows})}
        return result


def play_local(path):
    import winsound
    if not path.is_absolute() or path.drive.startswith("\\\\") or not path.is_file():
        raise ValueError("Local file required")
    clip = subprocess.run(["ffmpeg","-nostdin","-v","error","-protocol_whitelist","file",
                           "-ss","15","-i",str(path),"-t","30","-vn","-ac","2",
                           "-ar","44100","-map_metadata","-1","-f","s16le","pipe:1"],
                          capture_output=True, check=True, timeout=45,
                          creationflags=subprocess.CREATE_NO_WINDOW)
    if not clip.stdout:
        raise ValueError("Missing audio")
    import wave
    import io
    buffer = io.BytesIO()
    with wave.open(buffer,"wb") as out:
        out.setparams((2,2,44100,0,"NONE",""))
        out.writeframes(clip.stdout)
    winsound.PlaySound(buffer.getvalue(), winsound.SND_MEMORY | winsound.SND_NODEFAULT)


if __name__ == "__main__":
    if not sys.stdin.isatty():
        sys.exit("Interactive owner session required.")
    try:
        root = Path.home()/".wave/genre-pilot/2156"
        print(json.dumps(audit(root, play_local, input), indent=2))
    except (EOFError, KeyboardInterrupt):
        print("Paused. Completed responses saved.")
    except (ValueError, OSError, KeyError, TypeError, RuntimeError, sqlite3.Error,
            ImportError, subprocess.SubprocessError):
        sys.exit("Check the private study, FFmpeg and Windows sound output.")
