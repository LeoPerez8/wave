# Magic Queue capture and replay (#2153)

Capture is off by default. Desktop opt-in: start Wave with `WAVE_QUEUE_CAPTURE=1`. Rows go to
`<Electron userData>/queue-captures/sessions.jsonl`. Mobile opt-in: build with
`EXPO_PUBLIC_WAVE_QUEUE_CAPTURE=1`; rows stay in Expo's private SQLite key-value database under
`research.queueCaptures.v1`. The mobile key can be removed with the app's private data. Captures
contain song identities and queue state; do not commit or share them.

For desktop captures, replay offline with:

```sh
node scripts/queue-capture/replay.ts
```

Set `WAVE_QUEUE_CAPTURE_DIR` to a private directory when the capture file was exported there. The
replay freezes Core-ranked rows and session state, runs Core's batch selector again, and checks the
result against the actual accepted order. Its report separates eligible recommendation edges from
edges with a known playable tail. It writes only `replay-report.json` next to the local input.

No synthetic candidates are accepted by the capture writer. A zero-result batch is retained when
its ranked candidates were available so a session with no changed recommendation is not lost.
