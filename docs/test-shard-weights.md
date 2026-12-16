# Test shard weights

Every run of `scripts/ci/run-tests.ts` records each test file's elapsed time. The runner prints the
slowest files, and `--times` prints all files. These measurements are diagnostics only: elapsed
time never makes a successful test run fail or warn.

CI balances its five test shards using `scripts/ci/test-shard-weights.json`. A listed file weighs
its historical time in seconds; an unlisted file gets a small default weight. These values affect
only shard assignment. A `// ci: heavy` file starts a shard that no other heavy file joins, then
light files fill it toward the other shards' load.

Update weights when measurements show the shard balance can improve. They have no pass/fail
threshold. Test failures, missing timing evidence, job timeouts and explicit performance
assertions remain enforced independently.
