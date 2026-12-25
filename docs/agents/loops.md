# Loops

A loop measures one thing about Wave on a schedule and improves it over time (#2778). Its prompt
only names the loop; this page has the rules for all of them. A program makes the decision, so
two agents with the same data do the same thing.

There are two roles:

- **The round** is the scheduled chat. It measures, decides and hands work over. It never edits code.
- **The worker** is a separate chat the round starts, in its own lane, for one ticket.

## The round

From an up-to-date main checkout (`scripts/lane.sh main`), run:

```sh
node scripts/loops/round.ts <loop>
```

It measures, decides, adds the round to the history and prints it as JSON.

**If `observing` is true, act on nothing.** Report what `action` says the round would do, with the
score, the coverage and what `unread` and `notes` hold, and stop. Otherwise do what `action` says:

| `action`  | Do                                                                                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nothing` | Stop. If `reason` is an open PR, report its state. If it is a failed or mixed measurement, a pause or a damaged attempt, report that.                   |
| `fix-now` | Start work under the `emergency` rule in the result. If `openPrs` has a PR for the same limit, continue that one. Then do the `alarm` row for the rest. |
| `alarm`   | Do "An alarm" below for each line of `alarmsReached`, today.                                                                                            |
| `cover`   | Start work that makes `item` measurable. `uncovered` says why it isn't.                                                                                 |
| `improve` | Start work on `item`, and only on it.                                                                                                                   |

If the command itself fails, report the error and stop. Don't decide by hand.

The program takes the first of these that applies:

1. The stop switch is on: nothing.
2. A hard limit is reached, even in a paused loop or a failed measurement: fix now.
3. An alarm is reached, even in a paused loop, with a loop PR open, or in a failed or mixed
   measurement: alarm. An alarm waits only while its own number can't be judged, and `unjudged` says
   why. Another number's problem never holds it back.
4. An attempt couldn't be read, or GitHub couldn't: nothing.
5. The loop is paused: nothing. It still measures every night.
6. A loop PR is open: nothing.
7. The measurement failed, mixes versions or lacks the metric of a hard limit or an alarm: nothing.
   The score is null and the coverage 0.
8. Coverage fell since the last good measurement: cover the item that stopped being covered.
9. The uncovered weight is above the weighted gap of the problem row 10 would pick: cover the
   largest gap.
10. A problem is outside the noise, or has shown for three rounds in a row: improve the worst.
    An item's own `rounds` takes the place of both. A night that couldn't judge the item is skipped:
    it neither counts nor starts the row again.
11. Nothing.

**`unread` comes first in your report.** It names each hard limit or alarm whose number is missing,
and `reason` opens with it whatever the action is. Nobody knows whether that limit is reached, so
say so to the owner. Don't call the day fine.

`notes` holds what stands behind the numbers. Report what is unusual in it.

`damaged` names each record that couldn't be read, and why. A history line is skipped, so report it
and go on. An attempt stops all new work and every loop merge until its comment, or its line in
`attempts.jsonl`, is corrected: do that and run the command again. When GitHub couldn't be read,
run it again later. With a hard limit reached, `openPrs` may then miss a PR, so look for one with
`gh pr list --label loop` before starting work.

To start work, open one ticket, or update the open one for the same item, and start one worker
on it. The ticket must stand alone: the item, the numbers that may be published, the ideas in
`tried`, and the bar to pass. That bar is a gain above the definition's `score.noise` with no
guard metric worse by more than its own noise.

**Starting a worker** is the same for `fix-now`, `alarm`, `cover` and `improve`: launch one new
top-level chat with `t3_thread_launch` in this project, full access, in a worktree based on
`origin/main` (`startFromOrigin`). The scheduled task's prompt names the account, model and effort.
Title it like the ticket, with its number, and link the ticket to it with `link_issue`. Its message:

> Use the implement skill on GitHub issue #<n>, then follow "The worker" in docs/agents/loops.md.
> The loop is <loop> and this round's action is <action>. <`emergency` or `acceptance`, word for
> word, when the action is `fix-now` or `alarm`.> Reply to the owner in Brazilian Portuguese.

When a round reaches both a hard limit and an alarm, each worker gets its own ticket's kind and
rule.

### An alarm

Each alarm has one ticket, whether or not another PR of the loop is open:

- **No open ticket for it:** open one and start a worker on it. The ticket has today's number and
  the earlier nights' where they may be published, the alarm, and `acceptance` word for word, as its
  bar.
- **An open ticket:** add one comment a day with today's number.
- **An open ticket whose fix has merged and is live,** with the alarm still reached since: say in the
  comment that the fix didn't hold, and start a new worker on the same ticket.

A line in `limitsReached` gets no alarm ticket: the `emergency` rule covers it.

Always give the score with its coverage: "91, valid for 82% of use", never "91". List what
`uncovered` holds and why.

## Limits

- One open PR per loop, besides those of a hard limit or an alarm, and one loop PR merging at a
  time across all loops: check `gh pr list --label loop` before merging.
- One round a night. A second run on the same UTC day replaces the first in the counts.
- Two hours for the round and its worker together, or fewer if `hours` says so. When time runs
  out, push what is done, record it and stop. The worker of a hard limit goes on until the cost has
  stopped.
- After three rounds in a row that tried something without a gain, the loop pauses. A round counts
  when its attempt was discarded, rejected or reverted, and when it said `cover` or `improve` and
  no attempt was recorded before the next one. A round with nothing to do, or one that only
  observed, never counts. An alarm's round counts only if its attempt was discarded, rejected or
  reverted. A merged PR (`accepted` or `corrected`) restarts the count. A paused loop still measures and still acts on
  a hard limit or an alarm. Only the owner resumes it: `node scripts/loops/round.ts <loop> --resume`.
- Speed measurements use the existing one-at-a-time queue (`docs/agents/emulator-checks.md`).

**To stop every loop,** create the file `~/.wave/loops/STOP` (`STOP.txt` works too). Rounds then do nothing and no loop
merges. Delete it to start them again. A worker checks for it before opening or merging a PR.

## The worker

- Follow `AGENTS.md` as for any ticket.
- Put the `loop` label on every PR you open, when you open it (`gh pr create --label loop`), whoever
  will merge it. The one-PR limits and the trust count only see labelled PRs.
- Make one change per round. Discard it when the gain isn't above the noise, and don't repeat an
  idea in `tried`.
- An agent that didn't write the change reviews it.
- A change to a measurement, inventory, weight or threshold ships alone, with no optimization in
  the PR, and the owner merges it. A loop never removes an inventory item or lowers a weight on
  its own.
- Ask who merges, on the reviewed commit:

  ```sh
  git diff --name-only --no-renames origin/main...HEAD | node scripts/loops/round.ts <loop> --merge
  ```

  `owner` means leave the PR open for the owner. `loop` means you may merge it under the merge
  rule in `AGENTS.md`, if the change is of the kind `reason` allows. If it isn't, the owner merges.

The program gives `loop` only after the owner accepts ten different PRs in a row without a
correction. A PR counts once, and only if GitHub has it as merged with the `loop` label. A revert
takes the trust away and restarts the count. Sign-in, data migrations, native dependencies, signing
and release, CI and the repo's tooling, and the loops' own files always need the owner: `PROTECTED`
in `scripts/loops/decide.ts` has the paths, and a new file of these kinds that it misses goes there. The one exception is the backend
watch's billing rule, written in its definition's `emergency` and `acceptance`: the worker of a hard
limit or an alarm merges its own PR once the merge rule in `AGENTS.md` is met, and deploys it.

## If the rule on `main` blocks a release

A GitHub ruleset may require `PR checks` on `main`. Its log line in the Version job is `Repository
rule violations found for refs/heads/main`. A loop never changes the rule: it tells the owner. To
turn it off, find its id and disable it:

```sh
gh api repos/LeoPerez8/wave/rulesets --jq '.[] | "\(.id) \(.name) \(.target) \(.enforcement)"'
gh api -X PUT repos/LeoPerez8/wave/rulesets/<id> -f enforcement=disabled
```

Take the one whose target is `branch`: `Release tags` protects the version tags and stays on. Then
re-run the failed jobs of the run on `main`. `enforcement=active` turns the rule on again.

## Recording attempts

Comment on the loop's tracking issue (`trackingIssue` in its definition) each time an attempt
changes state, with a block like this. Its date is the comment's own:

````md
```loop-attempt
{
  "item": "home",
  "idea": "What was tried, in one line",
  "result": "open",
  "pr": 123
}
```
````

| `result`    | When                                                                              |
| ----------- | --------------------------------------------------------------------------------- |
| `open`      | The PR was opened. Record it at once: it is what keeps a second PR from starting. |
| `accepted`  | It merged as the loop wrote it.                                                   |
| `corrected` | It merged after the owner asked for a change.                                     |
| `rejected`  | The owner closed it.                                                              |
| `discarded` | The loop gave up on it. Close its PR; `pr` is null if there was none.             |
| `reverted`  | It was reverted after merging, however long ago.                                  |

Record every round that tried something, even one that ended with nothing to show (`discarded`).
Add a comment for each change, and edit an old one only to correct a damaged block. At the start of a
round, compare the open attempts with their PRs on GitHub and record what changed
before running the command. Only comments from logins with write access to the repo are read.

A loop whose `trackingIssue` is null (security) keeps the same objects, one per line, in
`~/.wave/loops/<loop>/attempts.jsonl`, each with an `at`: the ISO time of the change.

## What may be published

The repo, its issues and its PRs are public.

- **May:** definitions, scripts, these rules, and results that say nothing about anyone's use: a
  percentage change, a test count, a CI time, coverage by item.
- **May not:** the history, raw reports, app log lines, anything that shows how somebody uses Wave,
  account names or ids, emails, device ids, or music.
- **Security findings** go only to the owner's private thread, never to an issue. Their fixes
  follow the security patch rule in `AGENTS.md`.

The history stays in `~/.wave/loops/<loop>/history.jsonl`, with each round's `metrics`. When unsure whether a number may be
published, leave it out and say it is in the history.

## Telling the owner

Shipped, discarded and waiting work goes in the weekly summary. Message the owner at once only when
money, data or access is at risk.

## Adding a loop

Each loop is a folder `scripts/loops/<loop>/` with two files. `scripts/loops/format.ts` has the
exact fields and refuses anything else.

**`definition.json`** says what the loop measures and may do:

- `score`: its name, which way is `better`, the `target` every item is held to, and the `noise`
  under which a difference may be chance.
- `coverage`: the samples, age in days and conditions (phones, networks) a measurement needs.
- `inventory`: everything that should be measured, weighted by real use. Give a rare but critical
  item a minimum weight. `justified` says why an item stays uncovered: it still lowers coverage,
  but the loop stops trying to cover it. Aim for about 95%. `minSamples` replaces the coverage's for
  one item, and `rounds` says how many rounds in a row must show its problem before one acts on it.
- `hardLimits` and `emergency`: metrics that must stay under `atLeast`, which is itself the limit,
  and what to do when one doesn't.
- `alarms`: metrics that start work the day they go over `above`. Put any number that can't wait for
  the rows below it here, not in the inventory's `rounds`.
- `acceptance`: the bar for a hard limit's or an alarm's ticket, copied word for word.
- `observing`: true while the loop should only say what it would do. Its rounds don't count towards
  the pause, also after it is removed.
- `guardMetrics`: what a change may not make worse.
- `paths`: what the loop may change. A folder ends in `/`.
- `autonomy`: `{"level": "owner"}` never merges on its own; `{"level": "earned", "mergeOnly": "…"}`
  may, for that kind of change. `ci-speed`, `development-quality` and `security`, by
  those names, are refused anything but `owner`.
- `limits`: `hours` (2 at most) and `roundsWithoutGain` (3).

**`measure.ts`** prints one JSON report, or `{"failed": "why"}`:

- `versions`: every version behind the items that count. An item whose own window mixes versions can
  be `unreliable` instead, so the others still count. More than one leads to no change, so start the window
  at the newest deploy.
- `items`: each with `name`, `value`, `samples`, `measuredAt` and `conditions`, plus `unreliable`
  with a reason when the number can't be trusted, and
  `share` (up to 1) when the measurement reached only part of the item: the rest is uncovered. A date in the future makes it unreliable too. An
  unmeasured item needs only its `name` and a null `value`. Include items seen in use or in the code that
  the inventory lacks, with their `weight` if known: they lower
  coverage until someone adds them.
- `metrics`: the numbers behind the hard limits and guard metrics, and any a ticket needs.
- `unjudged`: why the metric of a hard limit or an alarm can't be judged yet, by its name. Its alarm
  waits. A hard limit still judges any value in `metrics`, so leave the value out when it means
  nothing, such as a P99 of ten requests. A metric missing from both is `unread` and fails the
  measurement. Never report a number that couldn't be read as 0.
- `notes`, optional: what stands behind the numbers and what there was no time for. The round
  prints and keeps them.

Test `measure.ts` on recorded, invented input, with no network.

## The backend loop

`backend-speed` watches both Workers and the free tier. It starts with `observing` on: the older
daily watch runs beside it, and only that one opens tickets and chats. #2783 turns `observing` off
and retires the older watch.

- **Tickets** are titled "Free-tier watch: <metric> on <Worker/bucket>", for alarms too, so search the
  open ones for that title first. A day with an alarm or a hard limit also gets one short comment with
  the numbers on #2222.
- **An item's value is a percentage of its line,** so 100 is the line for all of them: the alarm for
  storage, operations and requests, 6 ms for a P99 and 10 ms for a slowest request (`CPU_LINE` in
  `report.ts`). A P99 over its line is worked on the first clean day in wave-sync and the second in a
  row in wave-updates, which has few requests. A slowest request over its line is worked on the
  third day in a row.
- **A Worker's window is clean** once a day has passed since its newest deploy. Until then its own
  P99 alarm waits and its items aren't judged. Its hard limits are, and so is the other Worker. When
  the deploys can't be read, the P99 alarm doesn't wait.
- **Storage** counts a bucket with no row for the newest day at its last known size. The notes give
  the date the size is from, and each bucket that is behind. A deleted bucket looks the same, so
  before deleting anything, check that the bucket still exists.
- **An outcome** other than success or a client that left is in the notes.
- The routes and jobs come from the Workers' code on each run (`workers.ts`), so a new one is
  uncovered at once. The PR that adds it also adds its line to the inventory, and a test asks for it.
- The weights of the routes are calls times CPU, rounded, from the `wrangler tail` samples in
  #2222, with 1 as the least. Cloudflare's analytics have no numbers by route, so each stays
  uncovered until #2837 makes the Workers report them. Remove the `justified` text then.

To compare it with the older watch, run the round soon after that one's daily run, then:

```sh
node scripts/loops/backend-speed/compare.ts
```

It prints each day both ran, with what each found and would do, and keeps that in
`~/.wave/loops/backend-speed/side-by-side.json`. `same` is null, and `notCompared` says why, when the
measurement failed, a Worker was deployed between the two runs, or the loop ran first: that day
doesn't count for or against the switch. `onlyNew` marks what the older watch never did: closing a
blind spot, and acting on requests over 10 ms for three nights in a row.

## CI quality

`scripts/loops/ci-quality/` puts small bugs in Core and the scripts, one at a time, and scores how
many the tests catch. Each is written in a disposable copy of the commit in the system's temporary
folder, which the round deletes. The next round deletes what a crash left. It starts with `observing`
on; #2785 turns that off.

- **The notes are the evidence:** each `Missed:` names a file, a line and the change no test
  noticed. The type checker and other packages' tests aren't run, so they may still catch it.
- **A bug counts as caught** only if its failing test then passes without it. Otherwise it isn't
  counted either way, and the notes name the test: `Bugs not counted:`. That test is flaky.
- **A bug that changes nothing** can't be caught. Add it to `equivalents` in `known.json`, copied
  from its note, with a `why` that shows it. Rounds skip it from then on. An entry whose line has
  changed stops matching, and one may match several bugs with the same code. The notes say both.
  The target is below 100% for those not found yet.
- **A test that can't run in a copy,** or is too slow to run for each bug, goes in `tests` in
  `known.json`. The files it reaches get no bug and stay uncovered.
- **The inventory's weights** count the merged `fix/` PRs that touched each kind of place. Where
  bugs can be injected, the kinds of bug share that weight by how often the code could have each.
  `node scripts/loops/ci-quality/measure.ts --inventory` prints it from today's history.
- **A false failure** is a CI job that failed and then passed on the same commit. A check on the PR
  itself, such as its base, can do that with nothing wrong in CI.
