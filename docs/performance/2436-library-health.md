# Library Health against `main`: not measured yet (#2436)

Emulator results, partial. The A/B on the fast profile did not run: on 20 December 2026 the PC
could not give a clean run (below), so no A/B numbers are published. What did run is the
recount's own timing line on B, from Wave's app log, labelled with the load it ran under.

## Builds

| Arm | Commit                                                                                                                                                                                                                 | APK                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| A   | `main` `aad79e2ff` (Release Wave 1.95.4-ti)                                                                                                                                                                            | `C:/w/apk-2436/perf-main-aad79e2ff.apk` |
| B   | `bfe217843`: the #2421 integration `4625f250d` plus this ticket's timing line `8e4a84558`, merged with `aad79e2ff` (one conflict, `apps/mobile/src/canvas/scenarios.tsx`'s imports, both kept), plus perf scripts only | `C:/w/apk-2436/perf-b-bfe217843.apk`    |

Both are perf builds (`scripts/perf/perf-apk.sh`) onto one kept x86_64 release APK built from
the merge `42566dfb8` (`C:/w/apk-2436/kept-42566dfb8.apk`, 9 min 26 s of Gradle). B's native
code is `main`'s plus Library Health's `MediaTrash` (Android's trash for duplicates); A's JS
calls a subset of it, so A runs on B's base.

The integration later merged the same `main` (`bd20c8a36`); what it has beyond B is canvas
states only (`3b0e9b11b`, `c9cb4c984`), so B is still the app it ships.

AVD `wave-marquee`, fast profile: 4 cores on 4 host CPUs, GPU host, 6144 MB, `emulator-5562`,
`--no-audio`. Library: `seed.ts --songs 2000 --duplicates 50 --normalize-off` (2,050 files,
1,500 albums, 900 artists, 60 playlists, 18,150 plays; every song in No Lyrics, 50 Duplicates
groups).

## Why the A/B stopped

- **System UI stopped responding** in the guest during the first probe run: a "System UI isn't
  responding" dialog covered Wave, so every scenario failed to find its first target.
- **The PC was saturated and its PowerShell hung.** `wmic` read 60–100% CPU, another session's
  emulator (`emulator-5574`) ran beside mine, and `powershell -Command 1` didn't start within
  60–170 s (about 20 PowerShell processes stuck at startup with no CPU time). `perf.ts ab` reads
  the PC's load through PowerShell (`hostLoad.ts`), so it could neither flag BUSY arms nor run.
- The device tools (`device_open`) would not start either ("Daemon registration ownership could
  not be verified"), so nothing was driven by hand.

One recount ran under that load: 5,719 ms instead of about 820 ms (table below), beside a
1.7 s "kept play totals" block. Numbers taken then would measure the PC.

## Recount timing on B (app log)

`LibraryHealth: Counted <n> songs after <cause> in <total> ms: index read …, counting … on JS,
rows …` is the line this ticket adds (`8e4a84558`). Read off-thread, the index and the lists'
rows also cost the JS thread the time to take the rows in, which the read log reports as
"held JS".

| When (UTC) | Cause   | Total ms | Index read | Counting on JS |  Rows | `count Library health` held JS | `read songs` held JS (2,050 rows) | PC                |
| ---------- | ------- | -------: | ---------: | -------------: | ----: | -----------------------------: | --------------------------------: | ----------------- |
| 19:42:37   | startup |      956 |        318 |             18 |   619 |                          90 ms |                            255 ms | quiet             |
| 19:42:58   | scan    |      811 |        197 |             14 |   599 |                          85 ms |                            263 ms | quiet             |
| 19:47:50   | startup |      846 |        197 |             14 |   635 |                              – |                                 – | quiet             |
| 19:48:18   | scan    |    5,719 |        692 |            111 | 4,916 |                         193 ms |                                 – | busy: not counted |
| 19:51:54   | startup |    1,259 |        505 |             21 |   733 |                         178 ms |                                 – | load rising       |
| 19:52:03   | scan    |      825 |        207 |             12 |   606 |                          84 ms |                            238 ms | quiet             |

On a quiet PC a recount of 2,050 songs takes about 810–960 ms from its free turn to the count
in memory. Core's counting is 12–18 ms of it; the rest is two reads off the JS thread. Taking
them in costs JS about 85 ms (the index) and 240–265 ms (No Lyrics' song rows: every song of
this seed), in slices.

Off the tap path, as far as this log shows: the count starts on a free turn (`whenFree`), and
in the quiet launches no JS block over 50 ms was named after Library Health. One 59 ms "Library
read replay" block fell inside the 1,259 ms count at 19:51:54. A tap timed during a recount
(the criterion's proof) was not measured.

Every launch counts twice: once at startup, while no scan runs yet, and again when the launch's
scan ends 9–28 s later. With a scan that changes nothing, the second count reads the
same Library again. Fixed in `fix/2421-scan-recount`: a scan's end counts only when the scan
changed the Library or nothing is counted yet.

## Not measured

- **The A/B** (Settings › Library, Library Health, No Lyrics, Duplicates; tab switch and start
  against `main`). The scenarios are ready: `push-settings-library`, `push-library-health`,
  `push-health-list`, `push-health-duplicates`, `scroll-health-list`.
- **The recount after a download or a Fix Songs run.** Downloads that count again are YT Music
  downloads (`songsLanded`), and Fix needs the phone online; the run had the network off. Both
  call the same count as the scan's.
- **A tap during a recount.**
- **Scrolling No Lyrics on the weak profile** (optional).

## Resuming

On a quiet PC (`adb devices` lists only yours, PowerShell starts):

```sh
node scripts/perf/emulator.ts --port 5562 --no-audio
adb -s emulator-5562 install -r C:/w/apk-2436/perf-b-bfe217843.apk
node scripts/perf/seed.ts --serial emulator-5562 --songs 2000 --duplicates 50 --normalize-off
node scripts/perf/perf.ts ab --serial emulator-5562 \
  --a C:/w/apk-2436/perf-main-aad79e2ff.apk --b C:/w/apk-2436/perf-b-bfe217843.apk \
  --a-label main-aad79e2ff --b-label health-bfe217843 \
  --scenario push-settings-library,tab-switch,warm-start --rounds 6
node scripts/perf/perf.ts run --serial emulator-5562 \
  --scenario push-library-health,push-health-list,push-health-duplicates --iterations 10
```

A lacks Library Health, so its pages get B's absolute numbers against the 50 ms rule (#1599).
Check the targets first with `--iterations 2`; the probe found none because of the dialog.

## Perf scripts changed here

- Every Settings scenario opened Settings from Home's ⋯ menu ("Home options"), which `main`
  replaced with a gear on Home's title (#1932), so `push-settings`, `push-appearance`,
  `push-empty` and `reference-taps` failed at their first tap on `main`. They now tap the gear
  (`{ desc: "Settings" }`). The #2421 branch still has the menu until it merges `main`.
- `seed.ts --duplicates <n>` and `--normalize-off` (`docs/agents/emulator-checks.md`).
