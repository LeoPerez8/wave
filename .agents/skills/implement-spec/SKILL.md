---
name: implement-spec
description: Implement an approved spec and its tickets on one integration branch and land it on main.
---

The tickets are a task graph: those whose blockers are closed form the frontier. Briefs point at the spec, tickets and commits instead of restating them. Notes, briefs and reports go in your scratchpad, outside the repo. Put these two rules in every brief:

- The repo's scripts start hidden and silent, and `scripts/ci/silent-processes.ts` keeps them so. A command you type yourself is yours to keep that way: no browser, player or file opener, and an emulator only through `weakEmulator.ts` or with `-no-window -no-audio`.
- No emulator session before merge. Tests prove behaviour; UI is judged against the canvas screenshots approved with the spec.

## Steps

1. Read the spec and tickets. Name the tickets only a person or a device can close and leave them out. Weigh each ticket and post the first progress report. If the request names multiple tickets that ship in one release, state that route up front: one integration branch, one review, one final gate and one PR. Preserve the native blocker graph and each ticket's separate branch and commits. For independent releases, keep their branches, reviews, gates and PRs separate.
2. `git fetch origin`, then `scripts/lane.sh take <feat|fix>/<spec>-<slug>` makes the integration branch from `origin/main` in a lane of its own. Only merges touch that lane.
3. For each frontier ticket, `scripts/lane.sh take <feat|fix>/<ticket>-<slug> <integration>` and launch an implementer in the background in the lane it prints, at most 7 at once. Only launch a ticket once all its blockers have landed on the integration branch; a dependent ticket then starts from the latest integration tip. The implementer follows the `tdd` skill, runs `pnpm test:affected` and the typecheck of each package it touched, reports each exit code, commits, and merges the integration tip into its branch before reporting.
4. When one exits, check its commits, then run `scripts/merge-ticket.sh <ticket> <integration> "<message>"` in the background. Exit 0 pushed: release the ticket's lane (`scripts/lane.sh release <lane>`), launch only the tickets it unblocked, post a progress report. Exit 2 is a conflict: send a merger to the ticket's lane with the `resolving-merge-conflicts` skill, then merge again. Exit 1 is a failed typecheck or a lost push race: fix it in the ticket's lane, or rerun.
5. Once every code ticket is merged, run the `matt-code-review` skill on the integration branch and compare the UI with the spec's canvas screenshots. Fix the findings in batches of about equal effort, findings on the same code in one batch, each run and merged as in steps 3 and 4.
6. `scripts/gate.sh <integration>`. Fix each failing job it names and run it again until it passes; retry a transient failure on an unchanged commit with the same command so successful units can be reused. Reserve `--again` for an explicitly fresh comparison. A failed gate blocks the PR. A queued gate that finds the integration branch moved exits 4 without running; gate the new tip. Gate reuse is valid only for the same integration commit merged with the same `origin/main` commit.
7. For a shared release, open one PR into `main`: use the patch-note line as its title, include `pt-BR: ...`, one `Closes #<spec>` line, and one `Closes #<ticket>` line for every implementation ticket. Keep ticket commits traceable in the integration history. For independent releases, open a PR per release. Merge with `gh pr merge <pr> --merge` without waiting for checks; when a `package.json` changed, first wait for CI's lockfile autofix commit and pull it.
8. Watch the push run on `main` through its exit (`gh run watch <id> --exit-status`, in the background). This chat owns it: if it fails, fix it through steps 3 to 7 on a `fix/` branch.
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
- #356 Shared YouTube Music search allowance and app log
Next: #358 and #361 after #356, then code review.

### 50% concluído (5/9 issues)
```

A ticket is done once merged to the integration branch. The percentage weighs tickets by size and difficulty (merged in full, running by the share its lane shows done, blocked as nothing) and holds back about 10% for review and landing, so it reaches 100% only once the PR merges. Report only the number.
