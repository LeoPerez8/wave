# Cross-platform tree verification (#2282)

The shadow integration gate is experimental evidence only. It does not replace the mandatory
local gate, grant merge authority, or alter release signing. It compares a candidate merged with
one exact `main` commit on Windows and Linux. Both platforms must produce the same Git tree.

## Run and inspect a pre-merge comparison

From the ticket lane, fetch and record the exact inputs:

```sh
git fetch origin main feat/2282-tree
git rev-parse feat/2282-tree origin/main
```

Dispatch the shadow workflow with those exact SHAs (the candidate must be available on the
selected branch):

```sh
gh workflow run shadow-gate.yml --ref feat/2282-tree \
  -f candidate_sha=<candidate-sha> -f main_sha=<main-sha>
gh run watch --exit-status
```

Download the `shadow-gate-evidence-*` artifact from that run. The `Compare shadow evidence`
step succeeds only when source, Linux and Windows succeeded; both observed the pinned candidate
and `main`; both produced the same valid merged tree; and a fresh candidate/main check after the
platform jobs still matches the pinned inputs. A changed `main`, changed candidate, missing
platform result, cancellation, or different tree is a failure. Do not reuse evidence from another
candidate, base, tree, or run.

Immediately before merging the ticket into its integration branch, fetch and compare the
candidate and `main` again:

```sh
git fetch origin main feat/2282-tree feat/2280-validation
git rev-parse feat/2282-tree
git rev-parse origin/feat/2282-tree
git rev-parse origin/main
git rev-parse feat/2280-validation
```

The candidate must still equal the SHA dispatched, `origin/main` must still equal the tested
base, and the integration branch must be at its current intended tip. If either tested input has
advanced, dispatch a fresh comparison and rerun the mandatory local gate against the same pair.
Then merge `feat/2280-validation` into `feat/2282-tree` with the repo's ticket merge procedure;
push only the ticket branch. Keep every required check, time ceiling, retry rule and signing
boundary in force.

## Test advancement by stage

1. Before platform checks, the source job records candidate and `main` once.
2. Each platform verifies those exact SHAs, merges the pinned base and reports its merged tree.
3. After both platforms finish, the comparator fetches `main` again and checks the candidate and
   base against the pinned inputs, then rejects mismatched trees or incomplete results.
4. Immediately before the ticket merge, repeat the SHA comparison above. Any advancement sends
   the candidate back through the affected checks and both-platform comparison; no prior proof is
   reused.

Full test runs and runs that select every suite because a global input changed acquire the shared
`WaveNeon2280Tests` OS mutex. Windows uses a named system mutex; Linux uses a host-wide `flock`.
Selection, sharding, thresholds and retry policy are unchanged.
