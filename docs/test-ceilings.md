# Test time ceilings

Every run of `scripts/ci/run-tests.ts` (`pnpm test`, `pnpm test:affected`, each CI shard) times
each test file, from starting its process to its last test, and fails when a file goes over its
ceiling. The failure names the file, its time and its ceiling:

```
Over their time ceiling, see docs/test-ceilings.md:
  scripts/ci/changes.test.ts: took 6.1 s, ceiling 5.0 s
```

## The ceiling

- A file not on the list has a 5 s ceiling.
- A file on `scripts/ci/test-ceilings.json` has the time the list gives it, in seconds.

The list holds the files that were over 5 s on CI's Linux runners when it was made, each with its
measured time. The times are CI's, not a laptop's.

## The list only goes down

A PR may lower an entry or delete it; do that when a file gets faster. Raising an entry, or adding
a file to the list, needs the owner's approval in the PR. A new slow test is made faster, split,
or moved to a cheaper level (a pure function in `packages/core` instead of a process or a
database) before it is listed.

## Other machines

A local machine can be slower than CI. The runner then stretches every ceiling by a margin instead
of raising the list: `--time-margin 1.5` multiplies each ceiling by 1.5. The default is 1 on CI
(the `CI` variable is set) and 2 elsewhere.

## Shards

CI balances its five Tests shards by the same list: a listed file weighs its listed time, any other
file a small default. A file with a `// ci: heavy` line gets a shard of its own, for a file that
must not share one (the Android bundle export in `apps/mobile/scripts/canvas/androidBundle.test.ts`).

After a run, the runner prints the slowest files; `--times` prints every file's time.
