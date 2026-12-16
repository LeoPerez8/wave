# Implementation progress

For every provider, use [progress.mjs](progress.mjs) from this folder. Never read or regenerate the template. Once per run, write a scratch JSON file outside the repo, e.g. `{"lang":"pt","releases":[[2,101,102],[3,103]]}`. Each array starts with the release number, then issue numbers or unique short labels for unticketed work. Include all approved work in order, even future, blocked and completed releases. Exclude prior work and human follow-ups. Explain scope changes.

`node .agents/skills/implement-spec/progress.mjs <file> 101=done 102=active review=pending main=pending`

Pass only verified changes. States persist and default to `pending`. Use `active`, `blocked` or `done` per the calling skill. Pass `current=3` before stage changes to switch releases. Review includes fixes. Mark main done only after merge. Report PR checks or publication separately.

In T3, pass the printed path to `html_preview` then `html_render` (measured height clamped to 80–2000). Add `--full` at intake, release boundaries or on request. Without HTML use the printed summary (`--full --text` for details). Combine updates, skip duplicates and mention blockers briefly. Never launch a browser or server.
