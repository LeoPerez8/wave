# Repeated validation before PR admission (#2317)

These are two historical scopes on 15 December 2026, UTC. The replay uses the
rules at [a9a16e8d6](https://github.com/LeoPerez8/wave/tree/a9a16e8d6).
The observations overlap. They do not establish a speedup or selective coverage.

## What the owner waited for

| Scope                                                             | Approval to complete signed public ti APK | First commit to final merge  | Final merge to APK |
| ----------------------------------------------------------------- | ----------------------------------------- | ---------------------------- | ------------------ |
| Phone grid [#2306](https://github.com/LeoPerez8/wave/issues/2306) | Unknown approval time                     | 19:39:15–21:52:48 (2h13m33s) | 22m44s             |
| Launcher [#2261](https://github.com/LeoPerez8/wave/issues/2261)   | 02:35:17–06:26:18 (3h51m01s)              | 02:39:29–06:10:01 (3h30m32s) | 16m17s             |

For #2306, the [full build](https://github.com/LeoPerez8/wave/actions/runs/49656607416)
on main needed a second attempt after an NDK download failure. The
[release](https://github.com/LeoPerez8/wave/releases/tag/v1.74.3-ti) and completed
APK upload both show 22:15:32. The APK digest matches the signed digest in that
release's provenance for source eb0f56639. This is 2h36m17s from the commit.
Issue creation cannot establish authorization. For #2261 the
[field replay](2269-measure-delivery.md) records the two dependent merges,
intermediate release and final full build. Only v1.74.0-ti contains both tickets.

## What ran together

The three PR heads match their respective merge parents. All executed jobs succeeded.
The table uses the first Version log line and the last CI / Report log line, at
whole-second precision. The PR was open by the first timestamp. The exact opening
instant and runner queue are unknown. No other successful job logged later.
These windows exclude scheduling before Version and any final status propagation.

| PR / head                                                                     | Hosted log window          | Last report to merge |
| ----------------------------------------------------------------------------- | -------------------------- | -------------------- |
| [#2307](https://github.com/LeoPerez8/wave/actions/runs/49629995109) c2a07c935 | 19:40:09–19:48:30 (8m21s)  | 2h04m18s             |
| [#2264](https://github.com/LeoPerez8/wave/actions/runs/49449400570) 8e5dc0e1b | 02:45:29–03:03:24 (17m55s) | 2h14m15s             |
| [#2266](https://github.com/LeoPerez8/wave/actions/runs/49470495681) 853997614 | 05:22:59–05:39:19 (16m20s) | 30m42s               |

The local records below are a historical snapshot. In the
[gate at #2306](https://github.com/LeoPerez8/wave/blob/c2a07c935/scripts/gate.sh),
attempt directory creation precedes locking. Creation of its logs directory follows
queueing, fetch, merge and tool checks. The last write to the result approximates
Linux completion. Thus the first interval includes setup and only bounds queue
time from above, and the second includes install. Totals use subsecond metadata
rounded once. Windows duration, precise queue time and CPU cost remain unknown.

| Scope / head        | Attempt created | Logs created | Linux result | Outcome                                           |
| ------------------- | --------------- | ------------ | ------------ | ------------------------------------------------- |
| #2306 c2a07c935 / 1 | 19:39:58        | 20:07:44     | 20:36:35     | Desktop preload and Core search assertions failed |
| Same head / 2       | 20:39:10        | 21:03:55     | 21:30:00     | Core search catalog step timing assertion failed  |
| Same head / 3       | 21:30:08        | 21:50:21     | 22:11:02     | Passed after merge                                |
| #2261 37fb44b4b     | 02:42:19        | 02:42:23     | 03:07:50     | Superseded, passed                                |
| #2261 8e5dc0e1b     | 04:44:52        | 04:44:53     | 05:16:39     | Passed                                            |
| #2261 685e893e9     | 05:21:18        | 05:21:22     | 05:45:43     | Superseded, tests failed                          |
| #2261 853997614     | 05:22:44        | 05:45:46     | 06:09:05     | Passed                                            |

- **#2306** had three Linux attempts including two retries. Queue plus setup took
  about 72m44s and install plus validation 75m38s (148m22s combined). About
  18m15s fell after merge. The failures were explicit assertions. Removing the
  file duration ceiling in #2315 alone would not have prevented them.
- **#2261** had [seven local gates](https://github.com/LeoPerez8/wave/issues/2268).
  The [older gate](https://github.com/LeoPerez8/wave/blob/8e5dc0e1b/scripts/gate.sh)
  replaced a commit's previous directory on rerun. Four surviving records account
  for 23m10s of queue plus setup and 104m54s of install plus validation. Their
  summed 128m04s covers about 105m05s of distinct wall time because the later
  request waited alongside the earlier execution. Outcomes and timing of the
  other three are unknown. Never add hosted time to concurrent local time.

## Replaying the decision

For each merge above, feed its first-parent diff names to the
[impact selector](https://github.com/LeoPerez8/wave/blob/a9a16e8d6/scripts/ci/changes.ts).

- #2307 changed two regular phone source files, homeOpening.ts and its test.
  [#2312](https://github.com/LeoPerez8/wave/pull/2312) already allows affected
  tests, mobile typecheck and green PR checks. The selector includes Canvas and
  excludes native and desktop. Both failed Linux attempts used 42ea46a50.
  At 21:06:17 [#2309](https://github.com/LeoPerez8/wave/pull/2309) changed agent
  instructions and ticket tooling. The third used 3c206aea3. Merging that base
  with the head reproduces tree f46417d8c without conflict.
  If review and lane checks were ready at the last report, the historical
  opportunity was at most **2h04m18s** before merge. There is no demonstrated
  additional saving over #2312. The new bundle check and integration validation
  can cost time. Main's release retry remains separate.
- #2264 touched Core and native code. #2266 changed CI and plugins. Both select
  native, desktop and Canvas, with all packages selected for #2266. Neither
  qualifies for #2312. The first base stayed at 527751cc3. The second branch
  started at c21102917 and main advanced to 3bd967a6f (mobile package version)
  before its final head. Verify integration on that base. The two report-to-merge
  intervals are upper bounds on potential wait removed in those individual PRs.
  Their sum cannot predict one combined delivery. Historical green heads alone
  establish neither Android bundle success on hosted CI nor integrated coverage.

## After the switch

For each simple and broad comparison, record scope, approval, head, base,
integrated tree, merge and the later of public release and completed signed APK
upload containing that scope. Retain failures, superseded attempts, base refreshes,
reruns and missing outcomes. For each validation attempt report queue, setup and
execution separately where known. Sum attempt costs and compute the union of
intervals for elapsed wall time, separating any work after merge. Count parallel
runner minutes separately. Compare like inputs and build modes, identifying
controlled trials separately from field data. Leave [#2276](https://github.com/LeoPerez8/wave/issues/2276)
open for its field window.
