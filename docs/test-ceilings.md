# Test time ceilings

Every run of `scripts/ci/run-tests.ts` (`pnpm test`, `pnpm test:affected`, each CI shard) times
each test file, from starting its process to its last test, and names each file that goes over its
ceiling, with its time and its ceiling. On CI (the `CI` variable set) and in a `--shard` run, such a
file fails the run:

```
Over their time ceiling (margin ×4), see docs/test-ceilings.md:
  scripts/ci/changes.test.ts: took 22.1 s, ceiling 20.0 s
```

A local run (`pnpm test`, `pnpm test:affected`) prints the same list as a warning and keeps its
exit code: the ceilings are CI's times, and a whole-repo run on a busy PC can take over twice as
long. Fix a file the warning names before its PR, since CI will fail it.

## The ceiling

- A file not on the list has a 5 s ceiling.
- A file on `scripts/ci/test-ceilings.json` has the time the list gives it, in seconds.
- A run multiplies every ceiling by a margin, 4 unless `--time-margin` says otherwise. So by
  default a file off the list fails at 20 s, and a listed file at four times its listed time.

The list holds every file that took over 5 s on CI's Linux runners when it was made, with the
longest time it took over four full runs, rounded up to the second. The times are CI's, not a
laptop's.

## Why the margin

Each CI shard runs every package's tests at once on 4 CPUs, so a file's time depends on what
shares the shard with it. Across four full runs of the same code, a file often took 1.5× and
sometimes over 2× the longest time the other three runs gave it, and a margin of 2 still failed
runs on noise, so it is 4. Without a margin, almost every
full run would fail on noise. The margin absorbs that, and it is the only thing that does: the
list holds measured times and never goes up to absorb noise or a slower machine. A slower machine
passes a larger margin, `--time-margin 6`; a quiet one can check against the list itself with
`--time-margin 1`.

## The list only goes down

A PR may lower an entry or delete it; do that when a file gets faster (`--times` prints every
file's time, and CI's log of a full run gives the numbers to use). Raising an entry, or adding a
file to the list, needs the owner's approval in the PR. A new slow test is made faster, split, or
moved to a cheaper level (a pure function in `packages/core` instead of a process or a database)
before it is listed.

## Shards

CI balances its five Tests shards by the same list: a listed file weighs its listed time, any other
file a small default. A file with a `// ci: heavy` line starts a shard no other heavy file joins
(the Android bundle export in `apps/mobile/scripts/canvas/androidBundle.test.ts`); light files then
fill that shard up to the others' level, on the CPUs the heavy file leaves free.

After a run, the runner prints the slowest files; `--times` prints every file's time.
