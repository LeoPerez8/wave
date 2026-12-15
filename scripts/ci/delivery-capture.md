# Local delivery capture (#2291)

The journal is outside the checkout: `%LOCALAPPDATA%\Wave\delivery-events.jsonl` on Windows or
`$XDG_STATE_HOME/Wave/delivery-events.jsonl` (default `~/.local/state`) elsewhere. Set
`WAVE_DELIVERY_STORE` to choose another path. POSIX files are mode `0600`; on Windows the journal
inherits the current user's Local AppData ACL. The journal stores timestamps, ticket identifiers,
commit and workflow identifiers, outcomes and durations. It never stores review bodies, commit
messages, chat text, source diffs, credentials or tokens.

Record an authorization only after the owner approves it. Include every required ticket so a later
release can be checked for completeness:

```sh
node scripts/ci/delivery-report.ts intake scope-2026-12-15 phone-release "#2291,#2292,#2293"
```

For the work that follows, set `WAVE_DELIVERY_SCOPE=scope-2026-12-15` in the shell that runs
the lane, gate and merge commands. This binds their events to the authorized intake.

Excluded intakes also need their reason:

```sh
node scripts/ci/delivery-report.ts intake docs-only documentation-only "#2291" "No phone release is planned."
```

`scripts/lane.sh`, `scripts/gate.sh` and `scripts/merge-ticket.sh` record their local execution
events. To collect the public review, merged commit, successful and failed GitHub Actions job
attempts, release publication and APK asset timestamps for a scope, run this after the release is
published (with `gh` authenticated to the repository):

```sh
GITHUB_REPOSITORY=LeoPerez8/wave node scripts/ci/delivery-github.ts scope-2026-12-15 2291 <source-commit> v1.74.3-ti
```

The collector reads review state and public workflow/release metadata only. It verifies the public
APK asset digest against the sealed provenance record before marking the upload signed. A
controlled trial must use the separate `report-controlled` path and sample type; it is never added
to the field cohort.
