---
name: implement-spec
description: Implement an approved spec and its tickets on one integration branch and land it on main.
---

The tickets are a task graph: those whose blockers are closed form the frontier. Briefs point at the spec, tickets and commits instead of restating them. Notes, briefs and reports go in your scratchpad, outside the repo. Put these two rules in every brief:

- The repo's scripts start hidden and silent, and `scripts/ci/silent-processes.ts` keeps them so. A command you type yourself is yours to keep that way: no browser, player or file opener, and an emulator only through `weakEmulator.ts` or with `-no-window -no-audio`.
- No emulator session before merge. Tests prove behaviour; UI is judged against the canvas screenshots approved with the spec.

## Ownership at startup and handoff

The coordinator owns planning, review, integration and delivery. Delegate implementation, measurements, QA, conflict resolution and fixes, including review, gate and post-merge fixes. Keep a named owner on each job even when only one can run at a time.

Before any ticket work on a new run or a resume, including a provider switch, run `scripts/spec-owner.sh start <integration> <coordinator-id>`. This prints the prior assignments and reports and starts a new confirmation round. Compare them with the harness's actual jobs, `scripts/lane.sh list`, the branches and the saved reports. The records live in Git's common directory on this machine. On another machine, reconstruct them from the handoff and verify the original jobs first.

- Preserve live jobs and their output. Confirm the same owner without launching a second job. If a job stopped, resume it or assign a replacement in the same lane with its edits, commits, logs and completed measurements. A quota limit or missing provider leaves the work waiting for a delegate. Continue independent coordination and report the blocker.
- For each job, record `scripts/spec-owner.sh assign <integration> <ticket-branch> <delegate-id>` at launch or reconfirmation. Use distinct harness names or session IDs, including your own for the coordinator. For a measurement or QA job without a branch, use a distinct key such as `qa/123-player`. Run `scripts/spec-owner.sh list <integration>` and compare the coordinator, run, delegate and pending or reported commit with the actual assignments before proceeding. Include the owners in progress reports and handoffs.
- Check each delegate's report and evidence, then run `scripts/spec-owner.sh report <integration> <ticket-branch> <delegate-id> <full-sha>` for the pushed commit or the tested candidate. Reconfirm existing completed reports after a handoff when their evidence still applies. Before gating, check each required measurement and QA result against its tested commit with `scripts/spec-owner.sh check <integration> <job-key> <full-sha>`. A changed candidate needs a fresh assessment.
- Only when the user explicitly assigns a job to the coordinator, record `scripts/spec-owner.sh direct <integration> <ticket-branch> "<user instruction>"` instead of `assign` and report with the coordinator ID. The script checks recorded names and commits. It cannot authenticate an agent or user instruction. Never invent either.

## Steps

1. Read the spec and tickets. Name the tickets only a person or a device can close and leave them out. Weigh each ticket and post the first progress report. If the request names multiple tickets that ship in one release, state that route up front: one integration branch, one review, one final gate and one PR. Preserve the native blocker graph and each ticket's separate branch and commits. For independent releases, keep their branches, reviews, gates and PRs separate.
2. `git fetch origin`, then `scripts/lane.sh take <feat|fix>/<spec>-<slug>` makes the integration branch from `origin/main` in a lane of its own. Only merges touch that lane.
3. For each frontier ticket whose blockers have landed on the integration branch, `scripts/lane.sh take <feat|fix>/<ticket>-<slug> <integration>` and launch a named implementer in the background in the lane it prints, at most 7 at once. A dependent ticket starts from the latest integration tip. The implementer follows the `tdd` skill, runs `pnpm test:affected` and the typecheck of each package it touched, reports each exit code, commits, merges the integration tip into its branch and pushes before reporting.
4. Check and record the report, then run `scripts/merge-ticket.sh <ticket> <integration> "<message>"` in the background. Exit 0 pushed: release the ticket's lane (`scripts/lane.sh release <lane>`), launch only the tickets it unblocked, post a progress report. Exit 2 is a conflict: assign a merger in the ticket's lane with the `resolving-merge-conflicts` skill, then merge again. On exit 1 delegate a typecheck fix or retry a lost push race. Exit 64 requires checking the lane and assignment. A new commit needs a new report. Unrelated manual integrations outside this skill can use `--non-spec` only on branches without spec records.
5. Once every code ticket is merged, run the `matt-code-review` skill on the integration branch and compare the UI with the spec's canvas screenshots. Assign the fixes to named subagents in batches of about equal effort, findings on the same code in one batch, each run and merged as in steps 3 and 4.
6. Apply the merge rule in `AGENTS.md` to the entire reviewed diff. For an eligible phone UI fix, use the lane checks and require green PR CI in step 7. Otherwise run `scripts/gate.sh <integration>`. Delegate each fix and rerun the gate until it passes. Retry a transient failure on an unchanged commit with the same command so successful units can be reused. Reserve `--again` for an explicitly fresh comparison. A failed gate blocks the PR. A queued gate that finds the integration branch moved exits 4 without running; gate the new tip. Gate reuse is valid only for the same integration commit merged with the same `origin/main` commit.
7. For a shared release, open one PR into `main`: use the patch-note line as its title, include `pt-BR: ...`, one `Closes #<spec>` line, and one `Closes #<ticket>` line for every implementation ticket. Keep ticket commits traceable in the integration history. For independent releases, open a PR per release. Follow the same merge rule, including any lockfile autofix, and use a merge commit.
8. Watch the push run on `main` through its exit (`gh run watch <id> --exit-status`, in the background). This chat owns delivery. If it fails, delegate the fix through steps 3 to 7 on a `fix/` branch.
9. `scripts/lane.sh release` every lane this run took, the integration lane included.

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

Post it after step 1, whenever an implementer finishes or a merge lands, and when code review starts, in exactly this shape:

```markdown
**Progress:** 0 of 10 tickets are done. Running:
- #356 Shared YouTube Music search allowance and app log (owner: search-worker)
Next: #358 and #361 after #356, then code review.

### 50% concluído (5/9 issues)
```

A ticket is done once merged to the integration branch. The percentage weighs tickets by size and difficulty (merged in full, running by the share its lane shows done, blocked as nothing) and holds back about 10% for review and landing, so it reaches 100% only once the PR merges. Report only the number.
