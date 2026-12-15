# Local gate and pre-merge check

Run the local gate for the exact branch tip before it lands:

```sh
scripts/gate.sh <branch>
```

The gate checks the candidate merged with `origin/main` on WSL and Windows and records a local
passing proof in the repository's common Git directory only after both sides pass and the refs
still match. The proof binds the branch, candidate commit, base commit and merged tree.

Immediately before merging that branch, run this from its clean lane:

```sh
node scripts/ci/gate-before-merge.ts <branch>
```

The check fetches the branch and `main`, verifies the passing local proof, compares local and
remote refs with the recorded candidate and base, and recomputes the merge tree. If any input
changed, rerun `scripts/gate.sh <branch>` and check again immediately before merging. A missing,
failed, or stale proof fails closed. This is part of the repository merge procedure for every
agent harness, including T3 Code and CLI agents.
