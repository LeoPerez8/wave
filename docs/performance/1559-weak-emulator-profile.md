# #1559 An emulator that stands in for the weak phone

Ticket #1559, part of spec #1549. Branch `feat/1559-weak-emulator-profile`, based on
`feat/1549-weak-phone` at `e0a590ed3` (Release Wave 0.98.1-ti).

**No emulator or phone number was measured in this ticket's run.** The PC's emulator and Gradle
are shared, one build at a time, and another session held them for the whole 60 minutes this run
could wait. No phone was connected either. Every number below is copied from the owners' exported
logs in spec #1549, labelled with the phone it came from. The weak profile's column is still
empty.

## What changed

- **Seed** (`packages/client/src/db/referenceSeed.ts`, `scripts/perf/seed.ts`). It already had
  the reference phone's followed artists (5), history (12,000 plays over a year, a fifth of them
  streamed), playlists (60, 26,700 entries, the biggest 3,800) and known videos (20,500). It now
  adds what #1528's emulator runs lacked:
  - **Releases for the followed artists.** Each has 3 releases in the follow-release cache,
    checked at the seed's time: its first Library album and two singles matched on YT Music, all
    released inside the follow's window. Home's "New from artists you follow" row shows offline,
    and each return to Home runs `read release listening`. That read loads all 900 artists and
    filters them in JavaScript, the same work the Xiaomi does. A Follows check isn't due for
    12 hours, so nothing goes to Deezer. `--releases <n>` sets the count.
  - **A song that keeps playing.** The saved queue is the first 20 songs, paused at 0:00, so Wave
    opens with its mini player. Those 20 files hold every frame of silent 32 kbps audio (about
    1 MB for 4 minutes), so they play through. The other 2,980 stay about 1 KB. `--queue <n>`
    sets the count.
- **Runner** (`scripts/perf/runner.ts`, `perf.ts`). `run --playing` and `emulator-check --playing`
  open Now Playing, tap Play and close the sheet before each scenario's steps. Scenarios that
  play on their own (the soaks) and those that launch in their steps are left alone.
  `runner.playing` records it in the results, and `compare` warns when two runs differ
  ("Music playing: yes, then no.").
- **Weak profile** (`scripts/perf/weakEmulator.ts`). This boots a read-only AVD instance on its
  own port, with audio, `-cores 2`, 4 GB, `-gpu swiftshader_indirect`, and the emulator process
  pinned to 2 host CPUs (one per physical core, core 0 left free). It prints the label for
  results. See `docs/agents/emulator-checks.md` › The weak-phone profile.
- Tests: `referenceSeed.test.ts` (releases cached, Home's follow cards, a release the Library
  owns, the saved queue), `seedFiles.test.ts` (an audible file holds every frame),
  `runner.test.ts` (`--playing` plays and records it; without it the player stays paused),
  `results.test.ts` (the comparability warning), `weakEmulator.test.ts` (arguments, affinity
  mask, options).

## Numbers

| Step (median)                            | Xiaomi, before #1528 (log) | Xiaomi, 0.98.1-ti (log) | S24+, 0.98.0-ti (log) | Weak profile, 0.98.1 (emulator) |
| ---------------------------------------- | -------------------------- | ----------------------- | --------------------- | ------------------------------- |
| Tab switch: response / first frame       | 187 / 251 ms               | 251 / 300 ms            | 109 / 125 ms          | not measured                    |
| Push: response / first frame             | 314 / 367 ms               | 546 / 608 ms            | 170 / 183 ms          | not measured                    |
| Longest UI gap, return to Home           | 150–180 ms                 | 416–516 ms              | 81 ms (max 138)       | not measured                    |
| Longest UI gap, switch to Library        | –                          | 117–132 ms              | –                     | not measured                    |
| `read release listening` per Home return | –                          | 160–180 ms, 1 row       | –                     | not measured                    |

Seed size checks, from `node scripts/perf/seed.ts --local` on the PC with no device (a local
build, not a measurement of the app): 3,000 songs, 900 artists, 1,500 albums, 60 playlists with
26,700 entries, 20,500 known videos, 12,000 plays, 5 follows with 3 releases each, a queue of 20.
It wrote 62 MB of files and a 30.9 MB database in 81 s.

## Criteria

- [x] The seed includes followed artists, history, real-sized playlists, known videos, and a run
      can keep a song playing. Checked by tests. Playback on the emulator is unverified: no
      emulator ran.
- [ ] A weak-phone emulator profile is documented in `docs/agents/emulator-checks.md` with its
      numbers beside the Xiaomi's. The profile and the table are documented. **Unverified:** the
      emulator column is empty and the values aren't calibrated.
- [ ] On that profile, 0.98.1 shows the Xiaomi's regressions (a return to Home's UI gap well
      above a switch to Library's, and the `read release listening` block). **Unverified:** no
      emulator ran.
- [x] Results from it stay labelled as emulator results: `weakEmulator.ts` prints the label, and
      both docs require it.

## To finish it

Under the emulator lock, on 0.98.1 (`scripts/emulator-apk.sh`, a plain release build like the
owners', so the app log's WaveTiming lines compare with theirs):

```sh
node scripts/perf/weakEmulator.ts --avd wave-marquee --port 5560
adb -s emulator-5560 install -r apps/mobile/android/app/build/outputs/apk/release/app-release.apk
node scripts/perf/seed.ts --serial emulator-5560
adb -s emulator-5560 shell 'svc wifi disable; svc data disable'
# dismiss the "Open song links in Wave" dialog, then:
node scripts/perf/perf.ts run --serial emulator-5560 --scenario tab-switch,push-settings \
  --playing --label 1559-weak --commit e0a590ed3
```

Read the app log (`files/logs/wave.log`, through root) for `Slow tab`, the `Speed since` summary,
`Tab to / missed … (longest gap …; UI)` against `Tab to /library missed …`, and
`JS blocked … by read release listening`. Move `--host-cpus` (1 to 3) and `--gpu` until the tab
and push medians sit near the Xiaomi's 0.98.1 numbers. Then record the values in `WEAK_PROFILE`
and in both tables, labelled as emulator results with the AVD and commit.
