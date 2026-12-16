# Mixed phone PRs (#2337)

At 1684caef3 I replayed the first-parent diffs of the five merges with
`git diff --name-only --no-renames` and the PR selector. Counts use the
current checkout's Node test graph including POSIX files, with the same
scanner rules as the runner. This measures file selection, not execution time.

| PR or probe                               | Before | After | Desktop and native builds after |
| ----------------------------------------- | -----: | ----: | ------------------------------- |
| #2323 (884a9ec6b)                         |     66 |    66 | No                              |
| #2329 (a9a7582d9)                         |     68 |    68 | No                              |
| #2331 (74331f003)                         |  1,247 | 1,111 | Yes                             |
| #2332 (08adf4f1c)                         |  1,247 | 1,247 | Yes                             |
| #2334 (4c16af68b)                         |  1,247 | 1,111 | Yes                             |
| ArtistTabsList.tsx and artistTabs.test.ts |  1,247 |   110 | No                              |

Core's public entry changed in #2332, so the mixed PR stays full.
The other two shared changes keep typechecks for affected packages and
dependents, tests following imports, and package scanners for file access
and subprocesses. Desktop resolves strings through `catalogueOf` and the
phone's Expo plugins consume Core exports and generate Kotlin and resources.
A missing direct import of a particular helper cannot rule these consumers
out. Desktop finished after Canvas in the [#2334 run](https://github.com/LeoPerez8/wave/actions/runs/49754440903).
The replay saves aggregate test work but demonstrates no shorter critical path
for that PR.

Only Core test modules get the runtime exemption. The guard failed when I
temporarily re-exported `artistTabs.test.ts` from Core and passed after
restoring the entry. It checks literal imports, including dynamic imports,
requires and re-exports. No runtime loader discovers Core tests by convention.
If introducing computed loading of test modules, remove the exemption first.
The shared helper `testSyncClock.ts` still selects both builds, including
when deleted or moved to a test path. The PR diff includes the old name.
The phone bundle and Canvas still run for phone inputs. Release decisions
and signed APK validation are unchanged.
