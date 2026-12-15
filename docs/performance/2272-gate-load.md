# Gate timing under local load (#2272)

## Result

No runner change is justified by this experiment. Three matched trials per variant passed all
selected cases, and four-CPU affinity with `--v8-pool-size=1` did not consistently improve any
case. Under the replayed load it was slower on the streaming cases and had a similar Core ranking
median. Keep the existing runner settings and test ceilings. This is an inconclusive result for
the actual gate: the experiment ran focused tests, not a gate or a full parallel test suite.

Raw trial measurements are in [2272-gate-load.jsonl](results/2272-gate-load.jsonl).

## Conditions

- Source: the merged #2269 baseline tree, commit `ae567bf7c`; no source or gate changes during
  measurements.
- Host exposed to WSL2: AMD Ryzen 7 5700X, 6 cores / 12 threads, one NUMA node, 20 GiB guest
  memory. Node.js v24.22.2. WSL exposed logical CPUs 0–11.
- Default: no affinity restriction and no `NODE_OPTIONS` override. Candidate: `taskset -c 0-3`
  and `NODE_OPTIONS=--v8-pool-size=1`.
- Matched load replay: eight `yes >/dev/null` CPU workers were started for each trial pair and
  left running for both variants. The same focused Node test commands and warmed filesystem cache
  were used. Variants alternated first position across pairs. The guest's load average was not
  captured at each trial boundary; a later reading was 19.92 / 18.61 / 20.57, so unrelated host
  load was substantial and cannot be separated from the replay.
- Memory was not pressured: approximately 18 GiB was available at the later reading. Trial peak
  RSS is recorded in the JSONL. Cache state was warm after the first invocation; no cold-cache
  comparison was attempted.
- Queue time: not measured; these were direct test invocations, not queued gate jobs. Compute is
  reported as the test process's user + system CPU seconds, not as gate-wide compute.

## Loaded trials

There were three paired runs of each selected test workload. The Core case is the wall-clock ratio
assertion from #2260. The audio case runs the three named streaming timing failures from #2073 and
#2092 together. Across both variants, first-pass rate was 6/6 for Core and 6/6 for audio; no
selected failure reproduced. Medians and ranges below use the three test-body timings per case, in
ms.

| Workload | Variant | Median (range) | Process wall median (range) | CPU seconds median (range) |
| --- | --- | ---: | ---: | ---: |
| Core listening ranking | Default | 831 (581–862) | 29.60 (18.05–46.22) | 4.34 (3.92–6.73) |
| Core listening ranking | 4 CPUs + pool 1 | 837 (518–926) | 40.41 (38.72–44.71) | 7.60 (7.48–8.98) |
| Streaming: lined-up YT song | Default | 76 (66–91) | 1.45 (0.90–1.57) across audio invocation | 0.37 (0.34–0.45) across invocation |
| Streaming: lined-up YT song | 4 CPUs + pool 1 | 87 (85–138) | 1.49 (1.07–1.97) across audio invocation | 0.67 (0.52–0.83) across invocation |
| Streaming: Buffer new list | Default | 247 (241–247) | 1.45 (0.90–1.57) across audio invocation | 0.37 (0.34–0.45) across invocation |
| Streaming: Buffer new list | 4 CPUs + pool 1 | 257 (248–263) | 1.49 (1.07–1.97) across audio invocation | 0.67 (0.52–0.83) across invocation |
| Streaming: Buffer missing address | Default | 161 (161–164) | 1.45 (0.90–1.57) across audio invocation | 0.37 (0.34–0.45) across invocation |
| Streaming: Buffer missing address | 4 CPUs + pool 1 | 188 (170–189) | 1.49 (1.07–1.97) across audio invocation | 0.67 (0.52–0.83) across invocation |

The Core ratio assertion stayed green in all six runs, even though the ranking body varied from
about 0.52 to 0.93 seconds under contention. Affinity plus the smaller V8 pool did not reduce the
ratio or process wall time reproducibly. The audio cases also passed all six runs; their constrained
medians were higher, with small samples and substantial host contention. These measurements do not
support changing the runner or the tests.

The previously identified ceilings remain intact: the affected streaming file's 20-second test
ceiling and the affected slow-test runner ceiling are unchanged. A controlled timeout-induced
failure was not run; this documentation-only change did not exercise a timeout guard. Search,
selection, duration and end-to-end timing cases were not measured because there was no identified
reproducible timing failure for those categories to replay. The full end-to-end suite was not
available in this worktree because its dependency install is absent. No CI gate was run or cloned.

The requested Windows Git Bash `pnpm test:affected` command exited 1. It selected 44 test files and
reported 568 tests: 560 passed, 5 failed and 3 skipped. The failures were
`scripts/ci/silent-processes.test.ts`, `scripts/ci/untranslated-text.test.ts`,
`scripts/genre-pilot/compare-radio.test.ts`, `scripts/perf/seedFiles.test.ts`, and the queue capture
replay test, which explicitly could not resolve `@wave/core` because this worktree has no
`node_modules`. The other four failure causes were not present in the retained command output and
are unknown. The run also reported 10 test files over their warning ceilings; `scripts/ci/gate.test.ts`
took 316.5 seconds against its 20-second ceiling. These timings came from the host's concurrently
loaded Windows test environment and are not part of the controlled Linux comparison. The warning
does not change any ceiling. No package typecheck applies to documentation and JSONL-only changes.

## Limits and rollback

This is a synthetic CPU contention replay in WSL2, not the gate's actual parallel job mix. It does
not identify how much of the observed slowdown came from the eight replay workers, unrelated host
load, or the Windows-mounted worktree. There is no proven runner fix to roll back. If a later
experiment changes affinity, pool size, concurrency or test ceilings, revert that change unless
three or more matched trials on the same merged tree show a repeatable improvement, retain every
existing ceiling, and a deliberately slowed test still fails at its existing limit.
