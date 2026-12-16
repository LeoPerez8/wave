# Gate timing under local load (#2272)

> Historical measurements: #2313 later removed per-file duration ceilings and their timing-only
> failures. Explicit performance assertions and job timeouts remain enforced.

## Result

No runner change is justified by this experiment. Three matched trials per variant passed all
audio and ranking cases, and four-CPU affinity with `--v8-pool-size=1` did not consistently improve results across workloads. Under the replayed load it was slower on the streaming cases and had a similar Core ranking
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

| Workload                          | Variant         | Median (range) |              Process wall median (range) |         CPU seconds median (range) |
| --------------------------------- | --------------- | -------------: | ---------------------------------------: | ---------------------------------: |
| Core listening ranking            | Default         |  831 (581–862) |                      29.60 (18.05–46.22) |                   4.34 (3.92–6.73) |
| Core listening ranking            | 4 CPUs + pool 1 |  837 (518–926) |                      40.41 (38.72–44.71) |                   7.60 (7.48–8.98) |
| Streaming: lined-up YT song       | Default         |     76 (66–91) | 1.45 (0.90–1.57) across audio invocation | 0.37 (0.34–0.45) across invocation |
| Streaming: lined-up YT song       | 4 CPUs + pool 1 |    87 (85–138) | 1.49 (1.07–1.97) across audio invocation | 0.67 (0.52–0.83) across invocation |
| Streaming: Buffer new list        | Default         |  247 (241–247) | 1.45 (0.90–1.57) across audio invocation | 0.37 (0.34–0.45) across invocation |
| Streaming: Buffer new list        | 4 CPUs + pool 1 |  257 (248–263) | 1.49 (1.07–1.97) across audio invocation | 0.67 (0.52–0.83) across invocation |
| Streaming: Buffer missing address | Default         |  161 (161–164) | 1.45 (0.90–1.57) across audio invocation | 0.37 (0.34–0.45) across invocation |
| Streaming: Buffer missing address | 4 CPUs + pool 1 |  188 (170–189) | 1.49 (1.07–1.97) across audio invocation | 0.67 (0.52–0.83) across invocation |

The Core ratio assertion stayed green in all six runs, even though the ranking body varied from
about 0.52 to 0.93 seconds under contention. Affinity plus the smaller V8 pool did not reduce the
ratio or process wall time reproducibly. The audio cases also passed all six runs; their constrained
medians were higher, with small samples and substantial host contention. These measurements do not
support changing the runner or the tests.

## Search, selection and duration guards

A second experiment used the same Core sources at afada7caf in WSL on the Windows mount.
Run Node 24 with test concurrency one and the pattern `keeps up with typing|select all copes`
on the search and selection test files together. Each pair used the same files and alternated
the first variant. No extra load workers were added. Cache state was uncontrolled and repeated
reads could be warm. The raw rows include one-minute guest load and available memory at launch.
The first block compared defaults with both settings (CPUs 0-3 and V8 pool size one).
The second compared each setting alone under substantially lower host load.
Times below are medians (range) for three direct invocations per row, with no gate queue.
CPU seconds sum user and system time for child processes.

| Variant | Passed |                 Search ms |          Selection ms |              Wall s |              CPU s |
| ------- | -----: | ------------------------: | --------------------: | ------------------: | -----------------: |
| default |    2/3 | 2533.77 (1062.16-4128.50) | 226.48 (31.27-262.33) | 51.03 (33.10-73.16) |  9.04 (7.48-10.80) |
| both    |    3/3 | 1570.39 (1360.04-1806.02) |   75.14 (42.54-91.41) | 21.84 (20.44-36.12) | 11.19 (9.41-13.20) |
| pool 1  |    3/3 |    935.55 (748.71-940.78) |   37.00 (33.19-40.59) | 10.60 (10.44-10.75) |   6.53 (6.23-6.55) |
| 4 CPUs  |    3/3 | 1062.47 (1035.00-1233.93) |   63.35 (31.04-78.82) | 12.10 (11.85-12.54) |   7.90 (7.49-8.34) |

Both assertions failed on the second default run. The measured test body includes fixture
setup outside the timed assertion, so the exit status determines a failure. The combined
settings passed all three runs but consumed more median CPU. Guest load ranged from 31.69
to 55.79 in the first block and 9.71 to 17.74 in the second. The smaller pool alone is worth
retesting at matched high load. These samples cannot establish a general improvement.

For a negative control, a copy of the selection test passed to Node through stdin waited
250 ms immediately after starting the timer. Only the 200 ms assertion failed (exit 1).
The runner's timeViolations function also rejected a measured 5113 ms delay against the
unmodified 5000 ms selection file ceiling, with timesFail enabled for shard 1/5.
The historical desktop smoke failure was YT navigation (240 s timeout, 60 s worker
teardown timeout). The focused experiment did not recreate the graphical desktop suite.
The ordinary gate retains that coverage.

## Limits and rollback

This is a synthetic CPU contention replay in WSL2, not the gate's actual parallel job mix. It does
not identify how much of the observed slowdown came from the eight replay workers, unrelated host
load, or the Windows-mounted worktree. There is no proven runner fix to roll back. If a later
experiment changes affinity, pool size, concurrency or test ceilings, revert that change unless
three or more matched trials on the same merged tree show a repeatable improvement, retain every
existing ceiling, and a deliberately slowed test still fails at its existing limit.
