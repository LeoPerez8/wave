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

The decisions are Core's (`packages/core/src/genrePilot.ts`): recordings by Wave's current
identity (`currentRecordingIdentity`, the rule that keeps one entry per song in a playlist), and
genres as the Library reads a tag. A stricter identity plugs in as another `RecordingIdentity`.
