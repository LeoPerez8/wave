# Retry failed local gate work (#2273)

> Historical behavior: #2313 removed per-file duration ceilings, margin options and the
> slow-file retry. Shard reuse and retries after failed gate attempts remain; the measurements
> below describe the earlier implementation.

## Change

The local gate starts a new attempt after a recent failed attempt instead of printing that failure
again as its final answer. Each attempt has its own output and job logs under
`~/.wave-gate/runs/<commit>/attempts/`; a later run does not erase earlier failures. A later invocation rechecks each proof, and `--again` starts a fresh full run.

Successful independent jobs and test shards keep local proofs for two hours. A proof hashes the
candidate tree, current `origin/main` base, platform, Node and package-manager versions, relevant
toolchain versions, unit and command. Test shards have separate proofs and include their shard and
time margin and `--retry-slow-files` in the command. The desktop build and smoke jobs remain one unit; reuse also hashes the generated native addon, JVM
JAR and runtime tree, so a missing or changed build output starts the pair again. Proofs are
written atomically only after the job or shard passes. Missing, expired, corrupt, mismatched or
uncertain evidence is a cache miss. CI does not read or write these local proofs, and they do not
participate in release admission.

## Automatic retry within a local gate

The full local gate calls the runner once per uncached shard. If all assertions passed but files exceeded their duration ceilings, the runner repeats only those files, one at a time, once each. It records the initial overrun and the retry. A timed assertion is a functional failure and gets no automatic retry. A repeat overrun, a retry failure or missing retry evidence fails the shard. The gate records proof only after success. The local margin stays at 6 and CI runs without the flag.

## Historical matched fixture

`scripts/ci/gate-reuse.test.ts` runs five fixed shards. Set `WAVE_MEASURE_RETRY=1` for 200 ms of work per shard when measuring. Routine tests omit the busy loop.
These observations predate the file-level retry policy. The initial gate ran six shard invocations because one functional failure repeated immediately. The current fixture expects five initial invocations, including the failed shard once. An explicit subsequent gate still reuses four passes and runs only the failed shard. The paired `--again` run executes all five shards.

Three Windows Git Bash pairs used the same fixture, command and host. Times are milliseconds.
CPU covers the fixture workload. Wall time also includes proof validation and process startup.

| Pair | Initial CPU (6 runs) | Retry CPU (1 shard) | Fresh CPU (5 shards) | Retry wall | Fresh wall |
| ---- | -------------------: | ------------------: | -------------------: | ---------: | ---------: |
| 1    |                  545 |                  78 |                  469 |       1375 |       3721 |
| 2    |                  265 |                  63 |                  390 |       1127 |       3536 |
| 3    |                  468 |                  63 |                  434 |       1181 |       3330 |

Median retry wall time was 1181 ms (1127-1375), against 3536 ms (3330-3721) fresh.
Median CPU was 63 ms (63-78) against 434 ms (390-469). The initial failed attempt is common
to both paths. These are fixture results only. No production gate or delivery gain is inferred.

The fixtures cover a changed base, platform mismatch, expiry, corrupt evidence, concurrent atomic
writes, a failed job beside a passing job, and a forced full rerun. Persistent failures still fail
the gate, and each attempt retains its own failure logs.
