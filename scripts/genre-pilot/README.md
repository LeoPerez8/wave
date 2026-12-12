# Genre evidence pilot

The offline command for spec #2079. It reads and writes only in the pilot directory,
`WAVE_GENRE_PILOT_DIR` (default `~/.wave/genre-pilot`), never in the repository, and makes no
network call. The private inputs and results stay on that machine.

## Baseline (#2082)

```sh
node scripts/genre-pilot/baseline.ts
```

The first run freezes `library.json` (the authorized Library aggregate, read only) into
`frozen-sample.json`. It keeps each copy's video id, title, credit, album, length and genre
tag. It drops the aggregate's occurrence count, which only chose the sample, and records the
source's SHA-256. Later runs reuse the frozen file. To freeze again, delete it.

Each run writes `baseline-report.md` and `baseline-report.json`. They name the rules version
(`GENRE_PILOT_RULES_VERSION` in Core) and the frozen file's SHA-256, and count separately the
input copies, the distinct identified recordings, the unresolved identities and the identified
recordings missing a genre. The JSON also lists each recording's copies (indexes into the
frozen rows) and genres. The same frozen file always gives the same reports.

The decisions are Core's (`packages/core/src/genrePilot.ts`), and genres are read as the
Library reads a tag. Recordings come from the pilot's strict identity (#2085,
`packages/core/src/strictRecordingIdentity.ts`), not the rule that keeps one entry per song in a
playlist (`currentRecordingIdentity`). No video id, title or credit alone proves two copies are
one recording. They are one with the same video id, a title that agrees and no credit or length
against it. Without a shared video id they need the same title, the same first artist, both
lengths known and within 3 seconds, and albums that mark the same versions. A title keeps its
version notes ("(Live)", "- Acapella", "(Remix)"), so covers, remixes and live takes stay apart.

Copies the rule can't settle stay unresolved and aren't counted as recordings. The Markdown
report lists each unresolved group with its reasons and copies, which can name titles, so it
stays in the pilot directory. Identified recordings with several genres are counted apart: that
isn't an identity question. Rules `genre-pilot/2` read the same frozen file as `genre-pilot/1`,
whose `frozenWith` names the rules it was frozen under.
