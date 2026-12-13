# Magic Queue capture and replay (#2153)

Capture is off by default. Desktop opt-in: start Wave with `WAVE_QUEUE_CAPTURE=1`. Rows go to
`<Electron userData>/queue-captures/sessions.jsonl`. Mobile opt-in: build with
`EXPO_PUBLIC_WAVE_QUEUE_CAPTURE=1`; rows stay in Expo's private SQLite key-value database
(`files/SQLite/ExpoSQLiteStorage`) under `research.queueCaptures.v1`, the last 500 kept. Clearing
the app's data removes them; on the desktop, delete the file. Captures contain song identities and
queue state; do not commit or share them.

## Sampled Library seeds

Ordinary use is captured as `kind: "ordinary"`. For the separately reported sample, start the
desktop with `WAVE_QUEUE_CAPTURE=1` and `WAVE_QUEUE_CAPTURE_SAMPLE=evaluation` (or
`development` while tuning), optionally `:<count>` (`evaluation:20`). Once the Library is scanned
and YT Music is online, Wave plays that many Magic Queues one after another, each from a Library
song drawn uniformly among those never sampled before, with real radio. Their captures are
`kind: "sampled-library-seed"` with the `cohort`. The replay reports ordinary, development and
evaluation sessions apart and leaves out an evaluation session whose seed a development session
used.

## Replay

```sh
node scripts/queue-capture/replay.ts [capture files...]
```

With no file named, it reads every capture in `WAVE_QUEUE_CAPTURE_DIR` (default
`~/.wave/queue-captures`): the desktop's `*.jsonl`, the phone's `ExpoSQLiteStorage` (copied off a
debug build with `adb exec-out run-as dev.leoperez.wave cat files/SQLite/ExpoSQLiteStorage`), or
the key's value saved as a `*.json` array. Rows that aren't a version 1 capture, synthetic
fixtures among them, are refused and counted.

The replay (`queueCaptureReport` in `packages/client/src/queueCapture.ts`) runs Core's batch
selector again on each batch's frozen session and ranked rows and checks it against the accepted
order. A repeated row counts once; when a batch was captured twice, the later capture wins (the
earlier one was stale and never appended). Every recommended edge counts once: the playable tail
into a batch's first recommendation (the seed's first transition, or a batch seam) and each pair
inside a batch. Edges are reported complete (energy, acousticness and valence on both sides),
partial, missing, eligible (two dimensions in common), changed and played (reached in that order).
Sessions and batches that changed nothing stay counted. First-play, first-batch and append
timings are reported per cohort. It writes only `replay-report.json` next to its input, and exits
1 when a batch doesn't reproduce.
