# Twenty-delivery field cohort (#2281)

The field cohort is the first 20 consecutive owner-authorized scopes intended to ship a public
signed `ti` APK after #2280 reaches `main`. Enroll at authorization in chronological order. A
scope is eligible when it plans a phone release; dependent tickets, late fixes, retries and queue
time belong to the same approved scope. At intake, exclude only documentation-only,
infrastructure-only, desktop-only work with no planned phone release, promotions and controlled
experiments, and record the reason in the intake record. Do not exclude a scope because it is
cancelled, large, slow, failed or still undelivered.

The cohort freezes at its 20th eligible authorization. The primary snapshot is exactly 24 hours
after that authorization. A public release and verified signed APK upload must both be recorded
successfully for the same release identity and compatible commit after the scope's last merge.
Only deliveries available by the fixed snapshot count there. Later completions appear as updates
and never replace a snapshot result. At the cutoff, missing, failed and cancelled deliveries are
visible individually and rank as unbounded. Before the cohort freezes or its cutoff arrives, the
percentiles are unavailable rather than provisional claims.

Use nearest rank, `ceil(n × p)`. With 20 scopes, p75 is the 15th value: the 20-minute target is
met only when at least 15 of 20 deliveries complete within 20 minutes. Report p50, p75 ≤20 minutes,
p90 ≤40 minutes, misses, first-pass rate, attempts, wall time, summed compute, full builds versus
repacks, and the prior 30-minute baseline. Keep field results separate from controlled trials.
Stage budgets (7 minutes implementation/review, 5 integration, 7 publication, 1 slack) remain
hypotheses and never override required checks.

## Cohort report

Append one JSON object per line to an intake JSONL file when each authorization occurs:

```jsonl
{"scope":"#2281 combined scope","authorizedAt":"2026-12-15T12:00:00Z","category":"phone-release"}
{"scope":"#2282","authorizedAt":"2026-12-15T12:01:00Z","category":"desktop-only","exclusionReason":"No phone release is planned."}
```

Eligible category is `phone-release`. Excluded categories are `documentation-only`,
`infrastructure-only`, `desktop-only`, `promotion` and `controlled-experiment`; every exclusion
needs a reason at intake. Keep this file and the event file complete and append-only. Reuse the
existing delivery event JSONL for authorization, attempts, merge, public release and signed APK
upload observations. Evaluate the fixed cutoff with:

```sh
node scripts/ci/delivery-report.ts cohort .local-delivery-intakes.jsonl .local-delivery.jsonl 2027-01-01T12:00:00Z cohort-report.md
```

The supplied evaluation timestamp makes reports reproducible. Keep local capture files out of
commits. The single-scope `report` and `report-controlled` commands and their event format remain
unchanged.
