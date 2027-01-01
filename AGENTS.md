# Working on Wave

Read `docs/spec.md` first: it holds the goal, the glossary and a map to one file per area under
`docs/spec/`, where the product decisions are. Then read the areas your task touches. The map also
finds a section cited by name. Before adding to the spec, read "What belongs in the spec" in
`docs/spec.md`. Work is tracked on GitHub
(`docs/agents/issue-tracker.md`); pick tickets whose blockers are closed. A spec is built
with the `implement-spec` skill (`.agents/skills/implement-spec/SKILL.md`). Review and ship each spec in one PR. Use the same workflow for tickets explicitly grouped into one release. Keep independent releases separate.

This file is the one set of instructions for every agent harness: Codex reads it as is, Claude
Code through `CLAUDE.md` and Gemini CLI through `.gemini/settings.json`. Skills live in
`.agents/skills` (Claude Code reads them through the `.claude/skills` link); call one with
`/<name>` in Claude Code or Gemini CLI and `$<name>` in Codex.

## Conventions

- Code, docs, issues, PRs and commits are in English. UI text comes from Core's catalogue
  (`packages/core/src/catalogue/`) in English and Brazilian Portuguese, with the glossary in
  `docs/spec.md` › Language; a PR that adds UI text adds both. The untranslated-text check fails
  on literal UI text (`docs/untranslated-text-check.md` exempts a log line or id).
- A screen is chosen by what it shows, never by where its data came from: one Album page, one
  Artist page and one Playlist page, each filled by any source through a reader. What a playlist
  allows comes from its model (Core's `playlistAbilities`) (`docs/spec.md` › Solution).
- Where Wave picks songs, the goal is fewer early skips and more music discovered. A change there
  says which of the two it should move and is checked against the app log (`docs/spec.md` › Goal).
- `main` is the only working branch. Branch from the newest `origin/main` as
  `fast/feat/<issue>-<slug>` (`fast/fix/<issue>-<slug>` for a bug fix), or without `fast/` in full
  mode, and land through a PR. Its title is the patch-note line, one line a user understands; its body has the same line as `pt-BR: …` and
  a `Closes #<issue>` line per ticket. Follow the delivery and merge rules below. When a `package.json` changes,
  first pull CI's lockfile autofix before merging. The push run on `main` is the build that counts, and
  the chat that merged fixes it when it fails.
- A spec for a request with UI attaches canvas screenshots of the proposed screens
  (`docs/canvas.md`), built on a branch in a lane, and the owner approves them with the spec.
  Review compares the result with them. Apply the merge rule below. The owner tests on the phone
  from the `ti` release.
- CI versions, tags and signs every release (`docs/spec.md` › Build and CI, › APK signing).
  Nobody bumps a version by hand except a major one, and nothing is published around CI's
  `UPDATES_SIGNING_KEY`. The phone's `main` channel gets a version by itself every Tuesday; at any
  other time only when the owner says so (`gh workflow run promote.yml`), and it waits for their
  approval. When the owner says not to promote this week, set the coming Tuesday's date (São Paulo):
  `gh variable set SKIP_PROMOTION_ON --body <YYYY-MM-DD>`. It skips only that date.
- Workers are deployed from the owner's machine before the app release that needs them. Changing
  a Worker: deploy it yourself, per `apps/sync/README.md` › Deploying. A provider key is a sync
  Worker secret; `EXPO_PUBLIC_*` is readable in every APK, so it holds no credential
  (`docs/spec.md` › Security).
- The repo is public. A PR that fixes a weakness uses a bug-fix branch, the title `Security patch`
  and the body line `pt-BR: Patch de segurança`; its commits, body and comments say what changed
  and leave out how it could be abused.
- Decision-heavy logic (queue, counted plays, search, sorting, scan reconciliation, LRC)
  goes in `packages/core`: **zero runtime dependencies**, erasable TypeScript only, `.ts`
  import extensions, tested through its public API with `node:test`.
- The app uses Effect for services, uniwind classes for styling (colour tokens in
  `apps/mobile/global.css`), and `useThemeColor` for native props that can't take a class.
- Speed work makes the computation itself cheaper; a cache, another thread or a gate counts only
  when it lowers the total work or takes it off the tap-to-pixel path. Navigation shows the new
  screen within 50 ms of the finger's lift (#1599). Measuring it is a ticket of its own: an A/B
  against `main` on the fast emulator profile (`perf.ts ab`, `docs/agents/emulator-checks.md`),
  reported as % change with spread and significance, then field logs after the `ti` release. The
  weak profile is optional, for seeing jank or blank screens.

## Agent runs

- All agents and lanes share one local Android emulator, `wave-marquee`. Before opening it,
  installing or testing, run `node scripts/perf/emulatorQueue.ts take` and wait for `ready`.
  Follow `docs/agents/emulator-checks.md` under Device for renew, handoff, shutdown and release.
  For seed, data resets or A/B reserve `scratch` instead. Never reset the signed-in profile or
  boot a second emulator. The Redmi stays with devq.

- In `implement-spec`, the coordinator plans, reviews, integrates and delivers. Delegate
  implementation, measurements, QA, conflict resolution and fixes to subagents.
- Work in a lane: `scripts/lane.sh take <branch> [<base>]` prints a permanent worktree under
  `C:/w` with its own install, and `scripts/lane.sh release <lane> <branch>` frees it once the
  branch has merged; it refuses a lane now on another branch or holding unpushed work. With 8 lanes taken, `take` opens a 9th and more (20 at most) only while the machine has
  room, and otherwise says which reading stopped it: wait or ask the owner, never get around it.
  `take` records your session as the lane's holder and reuses only an empty lane (nothing
  unpushed, and its holder gone or the branch it was taken for merged); `scripts/lane.sh list` shows each lane active, parked or
  empty. Commit and push before you stop: an empty lane can go to someone else, and `take` on
  your branch gets it back. The main checkout follows `main` (`scripts/lane.sh main`); read the
  current app there and edit nowhere but a lane. While working, run the
  tests of the files you change.
- Own Wave for the long run: fix what recurs in code, else in tooling or docs; what the next run
  needs goes in the repo.
- A scheduled round of a loop (#2778), or work a loop asked for: `docs/agents/loops.md`.
- Diagnosing a bug on a phone: its app log via `scripts/fetch-logs.sh <email>`. Building the app
  locally: `docs/agents/android-build-windows.md`.
- Subagents run on Claude Opus or Codex, never Fable.
- **Delivery: fast mode by default.** Branch under `fast/`, run the tests of the files you change,
  open the PR and merge it by the merge rule. The lane checks, the review and the gate come after
  the delivery: CI skips the gate, publishes the ti APK, then runs the whole gate on main by itself
  (a PR that changes CI or a full-mode area gets the gate before merging: `GATE_FIRST` in
  `scripts/ci/changes.ts`; a new file of those areas that it misses goes there).
  Meanwhile run the lane checks, review the merged commit and watch that run
  (`gh run list --workflow CI --event workflow_dispatch`). What they find goes in the next
  delivery, never holding this one; a failed gate opens one issue, which that delivery's PR closes.
  Tell the owner the result either way.
- **Full mode.** Use it for a database migration, sync, a Worker or signing (a bug there can lose
  data, and the next delivery doesn't bring it back), for a loop's PR, for a PR from a fork, and
  when the owner asks for it. Branch without `fast/`; the lane checks and the review come before
  the merge. A fast branch that turns out to touch one of these moves to a branch without `fast/`,
  in a new PR if one is already open.
- **Lane checks:** `pnpm test:affected`, the typecheck of each package you touched, `pnpm lint` and
  `pnpm fallow:check --base origin/main` (the PR's base). After a fast merge, they and the review compare with
  main before it: `pnpm test:affected <merge>^1`, `--base <merge>^1` and `<merge>^1` as the review's
  fixed point. Run them once per PR: in full
  mode, on the candidate you send to review. For a later commit (a review
  fix, a merge of main) run only the tests of the files it fixes: CI proves the rest. Never run whole
  suites (`pnpm test`) or Gradle in a lane to repeat what CI runs.
- **Merge rule (#2316), both modes.** CI selects work on the merge of the pinned base and head.
  Broad or uncertain impact requires full PR checks.
  - Require a successful `PR checks` and all applicable jobs on that integration. Missing,
    cancelled, stale, failing or unexpectedly skipped checks block merging; the gate jobs a
    `fast/` PR skips are expected. Collect independent failures and fix them together. Use Actions'
    **Re-run failed jobs** only for a transient failure on unchanged inputs.
  - Every new commit needs fresh PR CI and, in full mode, review. Pull any lockfile or formatting
    autofix. If the bot push starts no new run, close and reopen the PR to check the new head.
  - Immediately before merging, verify the open PR is mergeable and its head is the SHA that passed
    (in full mode, also the reviewed one). A PR that passed merges as it is even when main moved on
    since: don't merge main into it or test it again. Only a conflict needs main merged in and a new
    run. Merge with a merge commit pinned to that head, keeping GitHub's default first line: CI
    reads the `fast/` branch from it. The push to main validates and releases independently.
- `scripts/merge-ticket.sh` merges a ticket into the integration branch in that branch's lane.
  An agent resolves its conflicts.
- GitHub deletes a PR's branch when it merges. For branches merged without a PR of their own, such
  as tickets, run `node scripts/ci/merged-branches.ts` (a dry run), review its list, then pass it
  to `--delete`. Never delete them one by one.
- Every process an agent starts is hidden and silent.
- Plan and engineer with Matt Pocock's skills (grill, spec, tickets, TDD), vendored in
  `.agents/skills` (`pnpm mattpocock:update` refreshes them); critique UI against the spec's Apple
  Music direction with the `impeccable` skill (`.agents/skills/impeccable`, in the repo for every
  account; `pnpm impeccable:update` refreshes it and Claude Code's subagents for it, without its
  edit hooks).
- Before proposing design ideas, read `docs/design-ideas.md`: don't repeat a rejected idea, build
  on the accepted ones' patterns, and add each new round there with the owner's verdicts.
- Never hand-edit `pnpm-lock.yaml`: change `package.json` and push, and CI commits the lockfile
  and formatting back to the PR's branch.
- CI reports each job as a sticky PR comment (`<!-- wave-ci:… -->`) with the failing step's log
  tail: `gh api repos/LeoPerez8/wave/issues/<pr>/comments`.
