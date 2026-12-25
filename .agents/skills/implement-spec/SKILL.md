---
name: implement-spec
description: Implement an approved spec on one integration branch, review it as a whole and ship it in one PR.
---

The tickets are a task graph: those whose blockers are closed form the frontier. Briefs point at the spec, tickets and commits instead of restating them. Notes, briefs and reports go in your scratchpad, outside the repo. Put these rules in every brief:

- The repo's scripts start hidden and silent, and `scripts/ci/silent-processes.ts` keeps them so. A command you type yourself is yours to keep that way: no browser, player or file opener, and an emulator only through `scripts/perf/emulator.ts` or with `-no-window -no-audio`.
- No emulator session before merge. Tests prove behaviour; UI is judged against the canvas screenshots approved with the spec.
- If the ticket changes canvas scenarios, run `scripts/ci/check.sh canvas` and report its exit code before opening the PR.
- A PR never waits for measurement. After the relevant `ti` release, the emulator A/B and field logs run in a separate ticket. File a fix ticket for each regression it finds.

## Steps

1. Read the spec and tickets. Identify human or device follow-ups and leave them out of implementation. Weigh the tickets and post the first progress report. Treat each spec as one release with one integration branch, one review of the combined changes and one PR. Preserve the blocker graph and separate ticket commits.
2. Run `git fetch origin`. Take a merge-only integration lane from `origin/main` with `scripts/lane.sh take <feat|fix>/<spec>-<slug>` and push the integration branch. For each ready ticket, take a lane with `scripts/lane.sh take <feat|fix>/<ticket>-<slug> <integration>`. A blocker within the spec is satisfied when it lands on the integration branch.
3. Launch a fresh implementer in each ready ticket lane in the background, at most 7 at once. Follow the `tdd` skill. Fetch and merge the latest integration branch, run `pnpm test:affected origin/<integration>` (see `docs/performance/2340-local-tests.md`), typecheck each touched package, commit, push and report the SHA and each exit code.
4. Verify the results against the ticket tip. Run `scripts/merge-ticket.sh <ticket> <integration> "<message>"` in the background. On exit 0, release the ticket lane (`scripts/lane.sh release <lane> <ticket branch>`), report progress and start newly unblocked tickets. On exit 2, delegate conflict resolution in the ticket lane with the `resolving-merge-conflicts` skill. On exit 1, delegate a typecheck fix or retry a lost push race. On exit 64, check the arguments and lane. Recheck changed commits before retrying.
5. Once all implementation tickets are integrated, run `matt-code-review` on the full integration branch. Compare the UI with the approved canvas screenshots. Group related findings and delegate each batch in its own lane. Repeat steps 3 through 5 for fixes.
6. Verify the reviewed integration commit and QA results. Open one PR into `main` with the patch-note line as its title, `pt-BR: ...` and one `Closes #<ticket>` per implementation ticket. The **Close finished parents** workflow closes the spec when its last sub-issue closes, so never close it by hand. Before merging, open a sub-issue of the spec for each follow-up still owed: a human or device check, an unmet criterion, the measurement ticket for a speed criterion.
7. Apply the merge rule in `AGENTS.md`. Collect PR failures together and delegate fixes through steps 3 to 5. Recheck the candidate after any change, including autofix. Require successful `PR checks` on the reviewed head and tested base and recheck both immediately before the merge commit.
8. Watch the push run on `main` through its exit (`gh run watch <id> --exit-status`, in the background). After publication, start the measurement ticket, if there is one. This chat owns delivery. If it fails, delegate the fix on a `fix/` branch with review and checks.
9. Release the integration lane after merge. Leave any lane that refuses release.

## Subagents

A subagent is Claude or Codex, whichever fits; neither comes first.

- **Claude:** in T3, the native Agent tool with model `opus` (`claude-opus-5-5`), never Fable.
- **Codex:** a background Bash command, and its report is the `-o` file:

  ```bash
  codex exec -m gpt-6-luna -C <lane> --dangerously-bypass-approvals-and-sandbox -o <scratch>/<ticket>-report.md - < <scratch>/<ticket>-prompt.md
  ```

  Always pass `-m gpt-6-luna`; the login refuses the config's default model. Codex has no Skill tool, so the prompt names each skill's file.

- **Claude from Codex or Gemini CLI:** a background `claude -p --model opus --dangerously-skip-permissions < <scratch>/<ticket>-prompt.md > <scratch>/<ticket>-report.md` run in the lane.

Wait on a subagent or command through its exit, never on a line in its log.

## Progress report

Use the [shared progress generator](progress.md) after step 1, when an implementer finishes, when a merge lands, at review and main status changes. Count tickets when integrated. Mark main done only after the spec PR merges.

Report the weighted percentage separately. Weight tickets by size and difficulty, credit running work only for verified progress and give blocked work no credit. Reserve about 10% for review and landing. Reach 100% only once the spec PR merges.
