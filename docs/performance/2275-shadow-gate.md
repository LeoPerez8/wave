# Shadow integration gate (#2275)

## Experiment boundary

`.github/workflows/shadow-gate.yml` is manually dispatched with the candidate commit and optional
exact `origin/main` SHA that the local gate uses. Before the workflow is available on `main`, a
push to the dedicated `shadow/gate/**` branch namespace starts the same opt-in experiment. A
source job pins the candidate and current `main` SHA once; both platform jobs verify those exact
inputs, merge that base into the candidate, and run the existing `scripts/ci/check.sh` entry
points. Linux runs each full Linux check outside GitHub's CI mode so the five test shards run
sequentially as in `scripts/gate.sh`; Windows runs the declared Windows legs. The evidence
artifact is measurement-only. It cannot authorize merges or releases.

The workflow grants read-only contents access and does not declare an environment or read any
release credential. It has no signing, publication, version bump, or release job. Cancel the run
from Actions to stop an experiment; disable `Shadow integration gate` to stop future dispatches.
The comparator records cancellation, job failures and absent evidence as disagreements.

## Coverage and differences

The candidate is merged with the pinned current main SHA, and both runners verify the candidate
HEAD and main SHA. Linux invokes the complete check matrix, including the full test shards,
canvas smoke, native tests, Android bundle, desktop checks/build/app checks, static checks and
secret scan. Windows runs desktop checks/build/app checks, matching the CI Windows legs and the
local gate's declared Windows leg set. Android APK validation is reserved for a release because
it requires the release APK. Signing, release provenance admission, update signing and publication
are also reserved for release and are intentionally excluded. Runner images, queues, caches, CPU
contention and installed toolchain versions differ from the owner's Windows plus WSL machines; the
check scripts are shared, the machines are not equivalent.

## Measurements

No real shadow runs were started for this implementation; the owner coordinates matched trials.
Therefore queue time, wall time, total compute, hosted-runner cost, local contention and field
impact are unknown, and the seven-minute integration budget is unmeasured. Capture at least three
matched local/shadow pairs on identical candidate and main SHAs. For each, record queue and start
times, finish times per platform, retries/cancellation, runner image, cache condition, total
runner minutes/cost where available, local gate contention, and any disagreement. Report median
and range separately for queue, critical-path wall time and summed compute. Keep these controlled
replays separate from field deliveries.

The comparator fixtures exercise passing evidence and deliberately mismatched candidate/base,
failed jobs, cancellation and missing evidence. They establish comparator behavior only; they do
not establish check parity or performance. A practical rollback is to disable this workflow; no
policy switch exists to roll back because the mandatory local gate remains authoritative.
