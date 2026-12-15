# Shadow integration gate (#2275)

## Experiment boundary

`.github/workflows/shadow-gate.yml` is manually dispatched with the candidate commit and optional
exact `origin/main` SHA that the local gate uses. Before the workflow is available on `main`, a
push to the dedicated `shadow/gate/**` branch namespace starts the same opt-in experiment. A
source job pins the candidate and current `main` SHA once; both platform jobs verify those exact
inputs, merge that base into the candidate, and run the existing `scripts/ci/check.sh` entry
points. Linux distributes all five test shards and the other full jobs across runners. Desktop build and smoke share one runner. Windows runs its desktop checks, build and smoke. The evidence
artifact is measurement-only. It cannot authorize merges or releases.

The workflow grants read-only contents access and does not declare an environment or read any
release credential. It has no signing, publication, version bump, or release job. Cancel the run
from Actions to stop an experiment; disable `Shadow integration gate` to stop future dispatches.
The comparator records cancellation, job failures and absent evidence as disagreements.

## Coverage and differences

The candidate is merged with the pinned current main SHA, and both runners verify the candidate
HEAD and main SHA. Linux invokes the complete check matrix, including the full test shards,
canvas smoke, native tests, Android bundle, desktop checks/build/app checks, static checks and
secret scan. Windows runs desktop checks/build/app checks, matching the CI Windows legs. The local Windows leg omits smoke and performance to keep the desktop silent. Hosted test shards use CI ceilings and no local retry. The local gate uses its documented larger margin and retry. It checks the same merged tree on WSL and Windows and prints that tree SHA for paired evidence. Android APK validation is reserved for a release because
it requires the release APK. Signing, release provenance admission, update signing and publication
are also reserved for release and are intentionally excluded. Runner images, queues, caches, CPU
contention and installed toolchain versions differ from the owner's Windows plus WSL machines; the
check scripts are shared, the machines are not equivalent.

## Measurements

For each pair, save the local gate candidateSha, mainSha, mergedTree (the printed `tree <sha>`) and exitCode as JSON. Run `node scripts/ci/shadow-comparator.ts shadow-evidence.json local.json` against the downloaded artifact. The workflow alone reports paired=false. A missing artifact counts as missing evidence. Before measuring any pairs, no latency result is available.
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

## Diagnostic run before pairing

[Run 49576243788](https://github.com/LeoPerez8/wave/actions/runs/49576243788)
tested 9fdd9cf04 on 15 December 2026. From creation to the first job took 3 seconds.
The run ended after 14m08s and consumed 53m25s of summed job wall time. This is a
runner-time proxy, not a billing figure. Windows ran checks and build sequentially
and took 13m37s. The Linux native job alone took 7m32s. This failed pilot has no
matching local run and cannot establish parity or the seven-minute target.

It caught an unformatted fixture and unnamed dynamic check steps. Desktop smoke failed
on Linux relaunch and Windows microphone recognition. The follow-up uses the desktop
workflow's Linux image and Windows test permissions, splits Windows checks from the
build, formats the fixture and names each check explicitly. Keep this failed run
separate from trials of the revised workflow.
