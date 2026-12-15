# Delivery report and field replay (#2269)

## Replay: #2261

The machine-readable GitHub event replay is preserved in
[2269-field-replay.jsonl](results/2269-field-replay.jsonl) and can be rendered with the report
command below.

The owner authorized the combined #2262 and #2263 scope at **2026-12-15 02:35:17 UTC**
(2026-12-14 23:35:17 in Brasilia). The signed `v1.74.0-ti` APK became public at
**2026-12-15 06:26:18 UTC**, so the usable-delivery time was **3h 51m 01s**. The
release asset is 79,910,888 bytes, SHA-256
`67aefd0ab882b6734a9dcf81186e844be83311cd7e260aef8e6ba60ed72fc34e`.

The final scope merge was #2266 at 06:10:01 UTC: **16m 17s** before publication. #2264
merged at 05:17:39 UTC. The public `v1.73.0-ti` release at 05:35:13 UTC is an intermediate
delivery and does not stop this scope's clock. Workflow 49476942182 completed at 06:27:49 UTC,
**1m 31s after** the APK was downloadable; workflow completion is not the delivery stop.

| Evidence                | UTC      | Identity / result                                                                                 |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------------- |
| Authorization           | 02:35:17 | #2268 / #2261 scope approval                                                                      |
| #2264 merge             | 05:17:39 | PR #2264                                                                                          |
| Intermediate public APK | 05:35:13 | `v1.73.0-ti`; rejected as stop because #2263 was absent                                           |
| #2266 merge             | 06:10:01 | PR #2266, tip `853997614ad43ea378b493476f44d5a00552dbe8`                                          |
| Final APK public        | 06:26:18 | `v1.74.0-ti`, 79,910,888 bytes, SHA above                                                         |
| Final workflow ended    | 06:27:49 | run [49476942182](https://github.com/LeoPerez8/wave/actions/runs/49476942182); excluded from stop |

Seven local gates ran, two on superseded work. Across the two pull requests, reviewed commits to
merges took 200m22s. These are elapsed wall-clock facts from the parent issue and GitHub records;
they are not active coding duration. The first release attempt overlapped ticket two, so durations
must not be added across concurrent work. The public records available for this replay do not
include complete queue timestamps for all local gates, runner CPU/load, or total compute. Those
values are **unknown**, not zero. Release workflow logs expose job/step time for the final attempt;
the GitHub-hosted runner load is not available from those logs.

### Field baseline

- Sample: **1** comparable field delivery; no percentile claim is possible.
- Conditions: real #2261 combined scope, Android `ti` signed release, normal GitHub-hosted
  release workflow; no controlled cache or load intervention.
- Outcome: 231m01s from recorded approval to public signed APK, against the 30-minute target.
- Critical path: approval → second dependent merge → final release publication. Parallel gate and
  first-ticket work overlap; their elapsed intervals are not summed. Exact local-gate queue,
  start and end events remain unavailable for the historical run.
- Controlled runs: **0**. Keep future field deliveries and controlled experiments in separate
  reports. A baseline for comparing variants needs at least three equivalent runs per variant,
  with median and range, cache state and runner conditions.

## Capturing future events

Append one JSON object per line to a private/local event file; do not include chat or private
conversation content. Use UTC ISO-8601 timestamps and keep the evidence URL or command as `source`.
The event model accepts authorization, review, queue/start/completion, merge, public release, APK
upload and workflow-end observations. Preserve run identity, attempt, outcome, commit and whether
the artifact was a full build or repack when known.

```sh
node scripts/ci/delivery-report.ts capture .local-delivery.jsonl '{"scope":"#2269","kind":"queued","at":"2026-12-15T12:00:00Z","source":"local gate log","identity":"gate-2269","attempt":1}'
node scripts/ci/delivery-report.ts report '#2269' .local-delivery.jsonl
```

Keep the local file out of commits. Missing queue/start/end data is rendered as unknown. A failed
or unpublished attempt remains in the timeline but cannot stop delivery. For the same approved
scope, use the later of the successful public release and completed signed APK upload; a later
workflow end is recorded separately. Compute elapsed durations from UTC instants so midnight
crossings work. When work overlaps, retain each interval and report wall time and summed compute
separately; never add overlapping elapsed intervals to the critical path.

Use the same release tag as identity on both release-public and apk-uploaded. Record signed=true only for a verified signed upload and outcome=success on both observations. The first complete pair after the last scope merge ends the clock. Record intermediate releases under separate scopes when a change is still waiting on a future merge. Include cache (cold or warm), runner profile and numeric load when observed.

Use sample "controlled" on every event of a trial and select report-controlled to render it. The report command reads field events only. An omitted sample means field for historical captures.

Record the triggering merge SHA as `mergeCommit` on both release and upload observations when the merge has a `commit`. Keep the versioned build SHA in `commit`. A delayed earlier release cannot complete a later merge.
