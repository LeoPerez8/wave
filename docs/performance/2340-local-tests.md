# Local tests of a ticket in a shared integration (#2340)

> Superseded on 2026-12-25 by #2915: see the merge rule in `AGENTS.md`.

An implementer ran `pnpm test:affected` against `origin/main` after branching from the
integration tip. Its selection held every test the tickets merged before it reach, which
their own lanes had already run and the reviewed candidate runs again. The `implement-spec`
skill now has the implementer run `pnpm test:affected origin/<integration>`: the tests its own
changes reach, including other tickets' tests that import them. The candidate still runs
`pnpm test:affected` against `origin/main`, and new commits still get their own run.

Measured on the #2285 ticket as it was pushed (0505b9ba1, the integration at bd203242e), on 16
CPUs, one run after the other in lane 5, with other agents' jobs light on the machine:

| Base                        | Changed files | Test files | Elapsed | Failures                      |
| --------------------------- | ------------: | ---------: | ------: | ----------------------------- |
| `origin/main` (1684caef3)   |             8 |        100 |   153 s | Expo export (`androidBundle`) |
| integration tip (bd203242e) |             2 |         66 |    88 s | none                          |

The 34 files dropped are the root's CI script tests of #2337, #2338 and #2339, which spawn Git
repositories. Beside them, the Expo export bundled in 133 s instead of about 40 s and exited
non-zero, the load failure seen in #2321; with the smaller selection it passed in 42 s.

A ticket that changes the catalogue reaches about 1,105 of 1,240 files whatever the base
(#2331's tickets and #2334), so there the change saves nothing: each such ticket and the
candidate still run the full selection.
