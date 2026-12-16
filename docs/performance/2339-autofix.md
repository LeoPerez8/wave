# Formatting only what a PR changed (#2339)

The Autofix job ran `pnpm fmt` on every PR, formatting the whole repository to fix the few
files the PR touched. It now runs the same command on the files the PR changed since it
branched from its base (`scripts/ci/autofix.sh`). A change to a formatter input (a
`package.json`, the lockfile, Prettier's config or plugins, `.editorconfig` or a `.gitignore`)
or more than 100 changed files still formats everything, and Static still checks the format of
the whole integration, so a file the selective run misses still fails the PR.

On the #2334 selection, the 12 files its branch changed since its merge-base with `main`,
formatting them took 3.5 s against 62 s for the whole repository, both measured locally.

Remeasured on 16 December 2026 in lane 4 (16 CPUs, other agents' jobs running), Prettier
3.9.10 with `--write` on an already formatted tree, one run after the other:

| Files                      | Runs                |
| -------------------------- | ------------------- |
| The 12 files of #2334      | 4.5 s, 2.7 s, 2.5 s |
| The whole repository (`.`) | 55.6 s, 57.2 s      |

Not measured: the job on a CI runner, the install before formatting, the wait for a runner and
the Apply autofix push, which are the same either way. The merge-base lookup adds a shallow
fetch of the base and, for a branch far behind, one deepening fetch per 100 commits, not timed.
A PR that changes a manifest or the lockfile, as a dependency change does, formats
everything and saves nothing.
