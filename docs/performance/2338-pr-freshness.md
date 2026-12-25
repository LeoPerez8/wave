# When a PR needs another run (#2338)

> Superseded on 2026-12-25 by #2915: see the merge rule in `AGENTS.md`.

Changes checks the open PR, destination, mergeability, head and base before
selecting work. If already obsolete, the run avoids static checks, five test
shards and any selected Canvas, Android bundle, native and desktop jobs.
Secret scan and React Doctor can already be running. A current run pays an
extra PR lookup, plus a comparison if the base moved. PR checks repeats the
same check after the jobs finish. A race after admission still needs the
final merge-time comparison. Only a verified documentation advance is exempt.

## Replay on 16 December 2026

For each historical branch, `git merge-tree --write-tree <base> <old-head>`
reproduced the tree of the refreshed head. Both bases had changed phone
code as well as the version. The first changed the Graveyard screen and
the second changed action sheets and Core strings.

| Final run                                                           | Old head  | Tested base | Refreshed head | Tree      | Changes end to PR checks end (UTC) |
| ------------------------------------------------------------------- | --------- | ----------- | -------------- | --------- | ---------------------------------- |
| [#2329](https://github.com/LeoPerez8/wave/actions/runs/49730964697) | 7f50e3b7d | 16f409258   | a0d278e5f      | 60f75c64c | 06:01:29 to 06:07:33               |
| [#2332](https://github.com/LeoPerez8/wave/actions/runs/49739975987) | 06e790924 | f4bb682cb   | e52e35733      | fce0f475b | 07:03:32 to 07:12:39               |

Both final runs were necessary for their pushed heads. The observed 6m04s
and 9m07s intervals illustrate the remaining work at risk if a stale run
reaches job selection. Neither is a measured saving. The earlier event
bases are unconfirmed. A green event already testing the current base
can stand even when the branch itself is behind. Pushing a refresh in
that case would create a new head and require another complete validation.
Matching trees alone never authorize a different head or base.
