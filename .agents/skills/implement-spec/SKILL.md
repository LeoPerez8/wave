---
name: implement-spec
description: Implement an approved spec and its tickets and land each ticket on main as soon as it passes review and checks.
---

The tickets are a task graph: those whose blockers are closed form the frontier. Briefs point at the spec, tickets and commits instead of restating them. Notes, briefs and reports go in your scratchpad, outside the repo. Put these rules in every brief:

- The repo's scripts start hidden and silent, and `scripts/ci/silent-processes.ts` keeps them so. A command you type yourself is yours to keep that way: no browser, player or file opener, and an emulator only through `scripts/perf/emulator.ts` or with `-no-window -no-audio`.
- No emulator session before merge. Tests prove behaviour; UI is judged against the canvas screenshots approved with the spec.
- If the ticket changes canvas scenarios, run `scripts/ci/check.sh canvas` and report its exit code before opening the PR.
- A PR never waits for measurement. After the relevant `ti` release, the coordinator opens a separate ticket for the emulator A/B and field logs. File a fix ticket for each regression it finds.

## Ownership at startup and handoff

The coordinator owns planning, review, integration and delivery. Delegate implementation, measurements, QA, conflict resolution and fixes, including review, PR CI and post-merge fixes. Keep a named owner on each job even when only one can run at a time.

For an independent ticket, use its branch as both `<integration>` and `<ticket-branch>` in the ownership commands. Only explicitly shared releases use a separate integration branch.

Before any ticket work on a new run or a resume, including a provider switch, run `scripts/spec-owner.sh start <integration> <coordinator-id>`. This prints the prior assignments and reports and starts a new confirmation round. Compare them with the harness's actual jobs, `scripts/lane.sh list`, the branches and the saved reports. The records live in Git's common directory on this machine. On another machine, reconstruct them from the handoff and verify the original jobs first.

- Preserve live jobs and their output. Confirm the same owner without launching a second job. If a job stopped, resume it or assign a replacement in the same lane with its edits, commits, logs and completed measurements. A quota limit or missing provider leaves the work waiting for a delegate. Continue independent coordination and report the blocker.
- For each job, record `scripts/spec-owner.sh assign <integration> <ticket-branch> <delegate-id>` at launch or reconfirmation. Use distinct harness names or session IDs, including your own for the coordinator. For a measurement or QA job without a branch, use a distinct key such as `qa/123-player`. Run `scripts/spec-owner.sh list <integration>` and compare the coordinator, run, delegate and pending or reported commit with the actual assignments before proceeding. Include the owners in progress reports and handoffs.
- Check each delegate's report and evidence, then run `scripts/spec-owner.sh report <integration> <ticket-branch> <delegate-id> <full-sha>` for the pushed commit or the tested candidate. Reconfirm existing completed reports after a handoff when their evidence still applies. Before opening the PR, check each required QA result against its tested commit with `scripts/spec-owner.sh check <integration> <job-key> <full-sha>`. A changed candidate needs a fresh assessment. Verify measurement evidence against the released commit on the measurement ticket.
- Only when the user explicitly assigns a job to the coordinator, record `scripts/spec-owner.sh direct <integration> <ticket-branch> "<user instruction>"` instead of `assign` and report with the coordinator ID. The script checks recorded names and commits. It cannot authenticate an agent or user instruction. Never invent either.

## Steps

1. Read the spec and tickets. Name the tickets only a person or a device can close and leave them out. Weigh each ticket and post the first progress report. Run steps 2 through 9 once per release. Each ready implementation ticket gets its own release by default. Ship each to `main` as soon as review and checks pass, even when other spec tickets remain open. If the request groups multiple tickets into one release, state that route up front: one integration branch, one review and one PR with integration checks. Preserve the native blocker graph and each ticket's separate branch and commits. For independent releases, keep their branches, reviews and PRs separate.
2. Run `git fetch origin`. For an independent ticket, take one lane from `origin/main` with `scripts/lane.sh take <feat|fix>/<ticket>-<slug>`. For an explicitly shared release, first take a merge-only integration lane with `scripts/lane.sh take <feat|fix>/<spec>-<slug>`. As each ticket's blockers land on `main` or that integration branch, take its lane with `scripts/lane.sh take <feat|fix>/<ticket>-<slug> <integration>`.
3. Launch a named implementer in each ready ticket lane in the background, at most 7 at once. Follow the `tdd` skill. Fetch and merge the latest base, then run `pnpm test:affected origin/main` for an independent ticket or `pnpm test:affected origin/<integration>` for a shared release (see `docs/performance/2340-local-tests.md`). Typecheck each touched package, commit, push and report the SHA and each exit code.
4. Check and record the report. For an independent ticket, go straight to step 5. Only for a shared release, run `scripts/merge-ticket.sh <ticket> <integration> "<message>"` in the background. Exit 0 pushed: release the ticket's lane (`scripts/lane.sh release <lane> <ticket branch>`), launch only the tickets it unblocked within this shared release, post a progress report. Exit 2 is a conflict: assign a merger in the ticket's lane with the `resolving-merge-conflicts` skill, then merge again. On exit 1 delegate a typecheck fix or retry a lost push race. Exit 64 requires checking the lane and assignment. A new commit needs a new report. Unrelated manual integrations outside this skill can use `--non-spec` only on branches without spec records.
5. Run the `matt-code-review` skill on the pushed ticket branch immediately, or on the shared integration branch once all its code tickets land there. Compare the UI with the approved canvas screenshots. Delegate fixes in the same ticket lane for independent releases. For shared releases, group findings on the same code and assign each batch to a named subagent in its own lane. Repeat steps 3 through 5 for fixes.
6. Check the recorded evidence for the reviewed candidate. For a shared release, open one PR into `main` with the patch-note line as its title, `pt-BR: ...`, one `Closes #<ticket>` line per implementation ticket. Keep ticket commits traceable in the integration history. Otherwise open a PR from the ticket branch directly into `main` with the same bilingual patch note and its own `Closes #<ticket>` line. Close the spec only once all its criteria are met.
7. Apply the merge rule in `AGENTS.md`. Collect PR failures together and delegate fixes through steps 3 to 5. Check the new candidate after any change, including autofix. Require successful `PR checks` on the reviewed head and tested base and recheck the head and base immediately before the merge commit.
8. Watch the push run on `main` through its exit (`gh run watch <id> --exit-status`, in the background). After merge, start newly unblocked tickets from fresh `origin/main`. After publication, open the measurement ticket described in the brief for any speed criterion. This chat owns delivery. If it fails, delegate the fix through steps 3 to 7 on a `fix/` branch.
9. `scripts/lane.sh release <lane> <branch>` each remaining lane for this release. A refusal means someone else holds the lane now, or it holds unpushed work: leave it.

## Subagents

A subagent is Claude or Codex, whichever fits; neither comes first.

- **Claude:** in T3, the native Agent tool with model `opus` (`claude-opus-5-5`), never Fable.
- **Codex:** a background Bash command, and its report is the `-o` file:

  ```bash
  codex exec -m gpt-6-luna -C <lane> --dangerously-bypass-approvals-and-sandbox -o <scratch>/<ticket>-report.md - < <scratch>/<ticket>-prompt.md
  ```

  Always pass `-m gpt-6-luna`; the login refuses the config's default model. Codex has no Skill tool, so the prompt names each skill's file. A run that exits with the ticket unfinished resumes at once in the same lane: `codex exec -m gpt-6-luna -C <lane> --dangerously-bypass-approvals-and-sandbox -o <scratch>/<ticket>-report2.md resume <session id from the log's header> -`, with "Continue where you stopped and finish the ticket; nobody answers questions." on stdin.

- **Claude from Codex or Gemini CLI:** a background `claude -p --model opus --dangerously-skip-permissions < <scratch>/<ticket>-prompt.md > <scratch>/<ticket>-report.md` run in the lane.

Wait on a subagent or command through its exit, never on a line in its log.

## Progress report

Use the [shared progress generator](progress.md) after step 1, when an implementer finishes, when a merge lands, at review and main status changes. Count an independent ticket as done when it lands on `main`. For a shared release, count each ticket at integration and mark main done only after the shared PR merges. Keep the global and current release counts visible through review and landing.

Name the owner of each active ticket alongside the panel.
Report the weighted percentage separately. Weight tickets by size and difficulty, credit running work only for verified progress and give blocked work no credit. Reserve about 10% for review and landing. Reach 100% only once all planned PRs merge.
