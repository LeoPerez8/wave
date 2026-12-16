# Selective PR checks against full validation (#2319)

## Matched inputs

On 16 December 2026 I used an isolated Linux copy of [b24f2727a](https://github.com/LeoPerez8/wave/commit/b24f2727ac6a194bfc5c5635756e23a2781bd211)
(tree `a9b38079a`, Node 24.22.2, pnpm 10.28.0, frozen install). For each
case I made a temporary head on that base and a two-parent merge with the base
first. Both modes saw the same merge tree. I ran `changes.sh` with that merge
and both parent SHAs, then compared `run-tests.ts --list` with and without
`--affected <base>` according to the PR selection. For both modes the five
shard lists combined exactly matched the unsharded list, including multiplicity.

| Change            | Failing / passing tree | PR files of 1,249 | Full / PR shard | Observed assertion failures in both modes |
| ----------------- | ---------------------- | ----------------: | --------------- | ----------------------------------------- |
| Home grid         | 3b4ef0533 / 646eee4b2  |                78 | 2 / 5           | 4 of 11, then 0                           |
| Core account name | 0a2b6b256 / 06d893809  |             1,102 | 3 / 4           | 2 of 8, then 0                            |
| Both packages     | f472b7f9c / 42b96c62e  |             1,249 | 3 / 3           | 2 of 8, then 0                            |

I changed the normal grid limit in `magicQueueGrid` from 3 to 2, then used
3.0 as a control. I changed `ACCOUNT_NAME_MAX_LENGTH` from 100 to 99, then
used 100.0. The two-package case always included the grid control. In each
mode I checked membership and ran the implicated test file with Node
(`homeOpening.test.ts` or `accountName.test.ts`). The table counts assertions
in those files. I also ran the real PR shard 5 through `check.sh tests` for
both Home cases. It failed on the four grid assertions and passed all 21 files
on the control. For the Core case, full shard 3 and PR shard 4 both caught the
two Core assertions and passed on the control (281 files in 104s and 256
in 112s respectively). The PR shard also caught two Sync account-name
failures. The full list assigned that file to shard 5. Running the file
separately reproduced both failures and passed all 11 tests on the control.
These are targeted executions, not complete runs of all five shards.

## Android bundle

On [706f382f8](https://github.com/LeoPerez8/wave/commit/706f382f8f7539283d83c52d9b9bec72f16bec17)
(tree `116cfb9a1`) the unchanged full Android bundle passed in 94 seconds.
Adding an import of a missing module to the mobile entry (tree `01b3f16f7`)
made both `check.sh android-bundle --full` and the PR invocation with
`GITHUB_ACTIONS=true` fail in 7 seconds with Metro's resolution error.
Replacing the import with a comment (tree `b4ffeb557`) passed prebuild,
Metro and Hermes in 133 and 111 seconds respectively. Load and cache state
varied. The selector correction below left these commands and bundle inputs
unchanged. Replaying selection on the corrected trees `ec5e87f4a` and
`d6bc047a0` retained the bundle and expanded both to the full matrix.

## Coverage and discrepancies

- The initial PR rule missed native compilation for a new Expo module.
  Prebuild also reads assets, the Settings launcher alias and Core exports
  for the Android manifest, resources and generated Kotlin. The new regression
  test failed on the module case before the fix. Unknown phone inputs outside
  source and the launcher alias now expand to full checks. Known native
  paths and Core select native compilation. Release selection is unchanged.
- The secret scan covers the commits above the pinned base through the
  integration. Static checks keep lint, formatting, Action pins, untrusted
  code and Fallow. Typechecking covers affected packages and dependents or
  all packages. React Doctor keeps full diagnostics and checks PR regressions.
- Home selects Canvas and the Android bundle. Core and both-package changes
  also select shared Kotlin, Android unit tests, debug compilation and both
  desktop systems. Desktop checks include Rust tests. The addon and JVM
  build precede smoke and performance checks on each system, plus Linux
  media controls. The hosted Windows smoke and performance checks exceed
  local coverage. APK inspection, signing, provenance, OTA, repack and
  publication stay on the separate release path.
- The selector, shared check and workflow suites passed 117 tests. Real Git
  fixtures reject the wrong merge and swapped or stale parents. The workflow
  steps with fixture API replies accept a current merge and reject conflicts,
  head changes, relevant base changes, autofix, missing or stale evidence,
  cancellation and failure. A complete documentation-only advance can pass.
  Confirm head and base again immediately before merging.

## Cost and rollback

[The baseline](2317-validation-baseline.md) found 148m22s of accumulated local
attempts for #2306 and at least 128m04s for #2261. The small fix already
qualifies under #2312. It gains a bundle check here. A broad change keeps
every test and can retire the duplicate local queue, leaving one set of
parallel PR jobs. These local trials isolate detection, with no hosted queue
or approval-to-APK interval. They cannot price the new critical path or
predict field savings. Keep #2276 open for actual attempts, failures, queue
and signed public delivery times.

The transition still requires the old full gate and a green hosted PR on
the final integration. Stop if the hosted run disagrees, omits required work
or cannot identify its source. If a relevant failure escapes after rollout,
pause merges, restore the pre-transition rule and tooling from the first
parent of the transition merge, recheck against current main and investigate
the smallest reproducer before switching back. Shadow results alone cannot
authorize a merge.

## Maintenance cost at retirement (#2320)

Against a9a16e8d6, `git diff --numstat` across #2316 shows 231 lines added and
1,066 removed in automation (835 fewer). Tests and fixtures (`*.test.ts` and
`test-repo.ts`) add 218 and remove 958 (740 fewer), including removal of the
two WSL-only suites. Markdown, including the skills and these reports, adds
258 and removes 49 (209 more). These are source line counts, including
comments and blanks. They measure maintenance surface, not time saved.
