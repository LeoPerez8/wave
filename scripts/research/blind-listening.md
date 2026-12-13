# Blind transition listening on Windows

This is an owner-operated research tool for #2157. Agents run only the silent fixture tests with `python -B scripts/research/test_blind_listening.py`. No app installation or third-party Python packages are needed.

## Prepare the private study

Use a private directory outside the repository and any synced folder. Keep the entire directory, including SQLite sidecars, accessible only to the owner. The assignment key is concealed during listening, not encrypted against someone inspecting the database.

For #2164, freeze exactly 100 independent sessions and an ordered JSON array called `study.json`. Each entry has this shape (one example, not a valid full study).

```json
{
  "session": 7,
  "seed": "s03",
  "baseline": ["x14", "x22", "x18"],
  "proposed": ["x14", "x18", "x22"]
}
```

Use the previous replay's session identity, baseline and combined orders. Extract the same affected window including the preceding track and the following track where known. Replace recording identities with stable opaque clip tokens. Keep source strata and the original transition index in the private sampling ledger. Never reuse the previous 40-case key or votes. Exclude duplicate windows, tuning sessions and tracks without authorized playback.

Each token identifies a file like `x14.wav` in this folder. Use letters, digits, hyphens or underscores. Prepare identical eight-second windows for each occurrence of a recording from authorized local material. Use stereo 16-bit PCM at 44,100 Hz under the same gain policy. The tool takes the first eight seconds of each prepared clip and joins them without overlap. It tests relative running order, not full-song fades. Never fetch streams or commit clips. The manifest and rendered PCM are fingerprinted on startup. Keep files unchanged throughout the study.

## Listen

In an interactive Windows terminal with Python 3.10 or newer run `python -B scripts/research/blind_listening.py "C:\private\study"`, substituting the private directory. Keep output settings constant. Use a single terminal.

- Type **a** or **b** to hear the seed and one sequence. Repeat as needed.
- After hearing both, type **v**. Pick **A**, **B** or **tie** first for smoothness, then for fit to the seed.
- Type **q** to pause. Run the same command to resume. The private `progress.sqlite` preserves the random assignments and each completed pair of votes. An unfinished comparison starts again.
- After all 100 votes the tool reports aggregate wins, ties and losses for the proposed order. Passing requires 65 smoothness wins and at least as many seed-fit wins as losses. Ties remain in the denominator. This result alone cannot enable rollout.
