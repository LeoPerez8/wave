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

It measures, decides, adds the round to the history and prints it as JSON. Do what `action` says:

| `action`  | Do                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------- |
| `nothing` | Stop. If `reason` is an open PR, report its state. If it is a failed or mixed measurement, or a pause, report that. |
| `fix-now` | Start work under the `emergency` rule in the result. If `openPrs` has a PR for the same limit, continue that one.   |
| `cover`   | Start work that makes `item` measurable. `uncovered` says why it isn't.                                             |
| `improve` | Start work on `item`, and only on it.                                                                               |

If the command itself fails, report the error and stop. Don't decide by hand.

To start work, open one ticket, or update the open one for the same item, and start one worker
on it. The ticket must stand alone: the item, the numbers that may be published, the ideas in
`tried`, and the bar to pass. That bar is a gain above the definition's `score.noise` with no
guard metric worse by more than its own noise.

Always give the score with its coverage: "91, valid for 82% of use", never "91". List what
`uncovered` holds and why.

## Limits

- One open PR per loop, and one loop PR merging at a time across all loops: check
  `gh pr list --label loop` before merging.
- One round a night. A second run on the same UTC day replaces the first in the counts.
- Two hours for the round and its worker together, or fewer if `hours` says so. When time runs
  out, push what is done, record it and stop.
- After three rounds without a gain the loop pauses. A round with nothing to do counts, and so
  does an attempt that was discarded, rejected or reverted. An accepted one restarts the count.
  Only the owner resumes a loop: `node scripts/loops/round.ts <loop> --resume`. A definition with
  `roundsWithoutGain: null` never pauses; that is for a loop that also guards a hard limit.
- Speed measurements use the existing one-at-a-time queue (`docs/agents/emulator-checks.md`).

**To stop every loop,** create the file `~/.wave/loops/STOP`. Rounds then do nothing and no loop
merges. Delete it to start them again. A worker checks for it before opening or merging a PR.

## The worker

- Follow `AGENTS.md` as for any ticket, and label the PR `loop`.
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

The program gives `loop` only after the owner accepts ten PRs in a row without a correction. A
revert takes it away and restarts the count. Sign-in, data migrations, native dependencies,
signing, CI and the loops' own files always need the owner. The one exception is the backend
watch's billing rule, written in its definition's `emergency`.

## Recording attempts

Comment on the loop's tracking issue (`trackingIssue` in its definition) each time an attempt
changes state, with a block like this:

````md
```loop-attempt
{
  "at": "2026-01-31T04:00:00Z",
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

Add a comment for each change and don't edit an old one: `at` is when that change happened. At
the start of a round, compare the open attempts with their PRs on GitHub and record what changed
before running the command. Only comments from logins with write access to the repo are read.

A loop whose `trackingIssue` is null (security) keeps the same objects, one per line, in
`~/.wave/loops/<loop>/attempts.jsonl`.

## What may be published

The repo, its issues and its PRs are public.

- **May:** definitions, scripts, these rules, and results that say nothing about anyone's use: a
  percentage change, a test count, a CI time, coverage by item.
- **May not:** the history, raw reports, app log lines, anything that shows how somebody uses Wave,
  account names or ids, emails, device ids, or music.
- **Security findings** go only to the owner's private thread, never to an issue. Their fixes
  follow the security patch rule in `AGENTS.md`.

The history stays in `~/.wave/loops/<loop>/history.jsonl`. When unsure whether a number may be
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
  but the loop stops trying to cover it. Aim for about 95%.
- `hardLimits` and `emergency`: metrics that must not go above a number, and what to do then.
- `guardMetrics`: what a change may not make worse.
- `paths`: what the loop may change. A folder ends in `/`.
- `autonomy`: `{"level": "owner"}` never merges on its own; `{"level": "earned", "mergeOnly": "…"}`
  may, for that kind of change. CI speed, development quality and security are always `owner`.
- `limits`: `hours` (2 at most) and `roundsWithoutGain` (3).

**`measure.ts`** prints one JSON report, or `{"failed": "why"}`:

- `versions`: every version in the window. More than one leads to no change, so start the window
  at the newest deploy.
- `items`: each with `name`, `value`, `samples`, `measuredAt` and `conditions`, plus `unreliable`
  with a reason when the number can't be trusted. Include items seen in use or in the code that
  the inventory lacks, with their `weight` if known and a null `value` if unmeasured: they lower
  coverage until someone adds them.
- `metrics`: the numbers behind the hard limits and guard metrics.

Test `measure.ts` on recorded, invented input, with no network.
