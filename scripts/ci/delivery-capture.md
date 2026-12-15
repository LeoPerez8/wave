# Local delivery capture (#2291)

The journal is outside the checkout: `%LOCALAPPDATA%\Wave\delivery-events.jsonl` on Windows or
`$XDG_STATE_HOME/Wave/delivery-events.jsonl` (default `~/.local/state`) elsewhere. Set
`WAVE_DELIVERY_STORE` to choose another path. POSIX files are mode `0600`; on Windows the journal
inherits the current user's Local AppData ACL. The journal stores timestamps, ticket identifiers,
commit and workflow identifiers, outcomes and durations. It never stores review bodies, commit
messages, chat text, source diffs, credentials or tokens.

At the moment the owner authorizes the work, record intake with the original approval timestamp
(UTC), not the time an agent starts recording. Intake binds the field scope in the private local
state directory; `delivery-event.ts` reads that binding in later shells, including WSL. An excluded
scope is recorded with its reason and does not authorize field events.

```sh
node scripts/ci/delivery-report.ts intake scope-2026-12-15 phone-release "#2291,#2292,#2293" "" 2026-12-15T14:03:00Z
```

Use the same scope for lane acquisition, implementation, local review, gate and merge. Record
implementation and review boundaries explicitly; local review must be recorded before opening a
PR. Do not include review text or logs:

```sh
node scripts/ci/delivery-event.ts started implementation
node scripts/ci/delivery-event.ts completed implementation
node scripts/ci/delivery-event.ts started local-review
node scripts/ci/delivery-event.ts completed local-review
```

Gate and lane commands record their own lifecycle. A journal write failure is reported on stderr;
the gate still reports its actual check result. Events without an approved active intake or an
authorized ticket are ignored, so an arbitrary branch cannot create a field record.
`active-scope.json` persists the binding across shells and midnight.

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

The collector reads all pages of review state and public workflow/release metadata, including job
attempts and successful jobs, without copying logs. Run it for each merged release. It verifies the public
APK asset digest against the sealed provenance record before marking the upload signed. A
controlled trial must use the separate `report-controlled` path and sample type; it is never added
to the field cohort.
