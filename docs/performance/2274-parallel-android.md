# Start unsigned Android work early (#2274)

## Change

`ci.yml` now starts the unsigned candidate in `android.yml` after the release source, version,
and change selection are known. That call has only `contents: read` and `actions: read`; it has no
release Environment and receives no inherited secrets. Native tests start with Checks and the unsigned candidate once source and change selection are known. The mobile workflow still waits for these tests, secret scan, patch notes and the candidate. It joins the first
call's Android status, source, build mode, APK and bundle digests, kept base, and update digest
before the release job can open its Environment. The release job downloads that call's APK and
checks it against the gate's provenance before signing.

The Canvas, tests, native tests, APK checks, and final artifact all refer to the same
`source_sha`. The Android candidate remains unsigned. A missing or unsuccessful candidate is
presented to release admission as failed/missing evidence. The independent desktop workflow,
release selection, versioning, notes, promotion, and tag handling remain outside the mobile build
call. A new full APK is first kept as a one-day candidate artifact; its persistent cache entry and
30-day fallback artifact are created only by the admitted release job after it verifies that the
candidate matches the checked APK digest, source, run, and native key.

## Matched schedule replay (simulation)

Input: job snapshots in the local `$env:TEMP/wave-2268-baseline/*.json` set. These are historical
GitHub job records, not runs of the new workflow. For each matched successful run, the baseline
readiness is the latest of Checks, native-test completion, and Android APK completion. The
simulation moves the observed Android job duration to the time both Release source and Changes
were complete, then takes the latest of that candidate completion, Checks, and native tests. It
assumes the candidate starts immediately when eligible and has unchanged duration. It does not
simulate public upload, contention, or signing, and it did not publish anything.

| Run                                                                       | APK path | Eligible (UTC) | Observed APK duration | Existing readiness | Simulated readiness | Simulated gain |
| ------------------------------------------------------------------------- | -------- | -------------- | --------------------: | ------------------ | ------------------- | -------------: |
| [49084705644](https://github.com/LeoPerez8/wave/actions/runs/49084705644) | Full     | 08:00:57       |                 9m30s | 08:15:56           | 08:10:40            |          5m16s |
| [49342396635](https://github.com/LeoPerez8/wave/actions/runs/49342396635) | Full     | 17:02:43       |                 9m56s | 17:18:45           | 17:12:39            |          6m06s |
| [49476942182](https://github.com/LeoPerez8/wave/actions/runs/49476942182) | Full     | 06:10:49       |                 8m58s | 06:25:33           | 06:19:47            |          5m46s |
| [49139794626](https://github.com/LeoPerez8/wave/actions/runs/49139794626) | Repack   | 17:21:11       |                 2m39s | 17:29:55           | 17:29:55            |          0m00s |
| [49333702787](https://github.com/LeoPerez8/wave/actions/runs/49333702787) | Repack   | 16:22:22       |                 3m00s | 16:31:33           | 16:31:33            |          0m00s |
| [49430986573](https://github.com/LeoPerez8/wave/actions/runs/49430986573) | Repack   | 00:39:45       |                 2m55s | 00:47:56           | 00:47:56            |          0m00s |

The three full-build pairs have a median simulated gain of **5m46s** (range 5m16s–6m06s).
The three repack pairs have a median of **0m00s** (range 0m00s–0m00s): in those runs native
tests ended after the simulated repack. This demonstrates overlap, but it does not predict a
release's full merge-to-APK result.

### Queue, cache, and failure costs

- In the old graph, Android started 5m04s–6m06s after source plus Changes were ready. That is
  dependency waiting, not measured runner queue. Queue time for the new job is unknown.
- The job steps identify full builds versus kept-APK repacks. Gradle, ccache, Metro, and launcher
  cache hit states are not included in the job snapshots, so their warmth is unknown. The model
  holds observed duration constant and gives no cold-cache claim.
- If later shared evidence fails, the unsigned candidate's observed wall time is wasted work:
  about 8m58s–9m56s for a full build and 2m39s–3m00s for a repack in these samples. Runner CPU
  time and actual wasted compute are unavailable. A future field report must count these failed
  candidates and actual cache conditions.

### Native-test wait replay

For the three repacks above, starting native tests after source and change selection makes **all required evidence ready 183s, 188s, and 189s earlier**, respectively, under zero runner queue and fixed observed job durations. These are the old native-test end times minus Checks completion at **17:26:52, 16:28:25, and 00:44:47 UTC**; in each replay the simulated APK and native tests finish before Checks, so Checks sets the latest evidence-ready time. The estimates use the three local job snapshots named in the table. They measure required-evidence readiness, not the native job's own finish time, APK delivery, or publication. If later evidence rejects the change, this schedule spends **181s, 186s, and 188s** of native runner time on the rejected source. Those are wall durations, not CPU measurements.

The field run [49656607416](https://github.com/LeoPerez8/wave/actions/runs/49656607416) was attempt 2 after a retry. It completed successfully with native tests from 22:04:16 to 22:06:19 UTC, while Checks completed at 22:00:22 and the Android candidate at 22:14:30. This is a separate field observation under the prior dependency graph, not a controlled measurement of the change.

## Field result and budget

The historical field release from merge #2266 at
06:10:01 UTC to public signed APK at 06:26:18 UTC took **16m17s**, missing the proposed 10-minute
merge-to-APK budget. Its workflow ended at 06:27:49 UTC. The schedule replay above is simulation
only and does not erase the historical miss. Roll back the early candidate start if a real release
shows a regression in merge-to-APK delivery or release admission reliability against the prior
workflow.

## Safeguard coverage

The existing release admission and verification checks remain the authority. They require the
same-source Checks, secret scan, native tests, notes, and Android success; validate full-build or
repack provenance; bind APK and bundle SHA-256 values; and verify the downloaded unsigned APK
before signing. Missing, failed, skipped, cancelled, or mismatched evidence is refused by the
release gate tests. No simulation release or publication was run.
