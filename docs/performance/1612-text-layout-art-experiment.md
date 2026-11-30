# #1612: prepared text layout, hidden-trait flags and a shipped ART profile

One experimental full build turned on React Native's `enablePreparedTextLayout` and
`useTraitHiddenOnAndroid` and shipped a baseline ART profile recorded from navigation. **None of
the three is kept:** the text-layout flag measured slower, the hidden-trait flag hides Wave's tabs
from accessibility, and the profile gave no clear gain. What stays is the profile tooling fix
that made the capture work at all (below).

**All numbers are emulator results** (weak profile, `wave-marquee`: 2 cores, 4 GB, swiftshader),
not the Xiaomi. The Xiaomi wasn't reachable, so its criterion is unverified. #1600's lift timing
line wasn't on the integration branch when this was measured, so every trace comes from the
existing perf runner (`perf.ts run`, scenarios `tab-first`, `tab-switch`, `push-settings`,
`--compile baseline`, launch settle 15 s).

## How it was measured

The flags were tried without a rebuild per state: the experiment build's `MainApplication` read
them from `files/rn-flags` and logged them (`WaveFlags rn-flags: '…'`), so each state ran on the
same APK. The plugin that set them at prebuild (commit d0bee03e9) is removed again; it's the
starting point for a later flag experiment.

| Build | Base                                                                                      | Minified | Wave profile                               |
| ----- | ----------------------------------------------------------------------------------------- | -------- | ------------------------------------------ |
| b1    | #1577 computations branch (11a023e7c) + the flag plugin (17ab49670)                       | no       | no                                         |
| b2    | integration branch `feat/1599-navigation-from-lift` (140fefc89) + this branch (06944ecdd) | yes      | no                                         |
| b3    | b2                                                                                        | yes      | yes, captured from b1 on the weak emulator |

b1 holds #1580/#1582 from the computations branch, so its numbers are a rough reading next to b2's.
b2 with no flags is the integration branch as it is today.

The host was heavily loaded the whole time (other agents' emulators and Gradle builds; the guest's
load average sat between 12 and 27 on 2 cores). Sessions differ a lot from each other, so compare
builds only within a session. Four sessions gave nothing usable: ANR dialogs from the launcher
and System UI covered the screen (fixed with `settings put global hide_error_dialogs 1`), a
`system_server` crash ended one, and in two my own seeding step created Wave's key-value database
as root before Wave opened it, so Wave couldn't start.

Cells are the JS first frame in ms, median / p90 (nearest rank); per-destination split as in #1574.
"First visit" is `tab-first`; "to …" are `tab-switch` steps; push and pop are `push-settings`.

## Prepared text layout: slower, dropped

| Session | Build, flags | First visit | to Library | to Playlists | to Home     | push       | pop        |
| ------- | ------------ | ----------- | ---------- | ------------ | ----------- | ---------- | ---------- |
| A       | b1, none     | 201 / 414   | 94 / 112   | 110 / 156    | 196 / 300   | 128 / 1590 | 111 / 425  |
| A       | b1, text     | 620 / 2252  | 795 / 1082 | 870 / 1713   | 1006 / 1758 | 729 / 885  | 647 / 1295 |

Every step was several times slower with the flag. In session P (b2) the text-layout run's first
visit took 18.8 s median (n = 4) before `system_server` crashed; that session was overloaded, but
it points the same way.

## Hidden traits: hides the tabs from accessibility, dropped

With `useTraitHiddenOnAndroid` on, the runner couldn't find `Library` or `Settings` by their
accessibility description, in all three sessions where the run without flags found them (A twice,
D once). A UI dump with the flag on shows Wave in front with no content descriptions at all. That's
a behaviour change (TalkBack would lose the same nodes), so it wasn't timed further.

## Wave's ART profile: no clear gain, not shipped

Session D, b2 and b3 on the same boot, each compiled `speed-profile` from its own APK's profile
(as a sideload gets it: profileinstaller reported `INSTALL_SUCCESS`, 303 classes for b2's library
profile, 4255 classes / 12026 methods for b3's).

| Build             | First visit | to Library | to Playlists | to Home    | push       | pop       |
| ----------------- | ----------- | ---------- | ------------ | ---------- | ---------- | --------- |
| b2 (no profile)   | 936 / 1094  | 572 / 925  | 854 / 1008   | 470 / 1037 | 577 / 1436 | 402 / 764 |
| b3 (Wave profile) | 1013 / 1661 | 347 / 867  | 860 / 1560   | 705 / 1153 | 593 / 1167 | 367 / 557 |

Faster to Library and on pop, slower on the first visit, to Playlists' p90 and returning to Home.
On this host that's within the noise, and "keep only what measures better" doesn't hold for it.

The capture also missed part of the journey: the profile has the tabs, Settings and Search, but
not Songs, Now Playing, Queue, Close Now Playing or Back, because the seeded queue never reached
Now Playing in time on the weak emulator. A capture on a real phone (the #317 steps, S24+ or
Xiaomi) is the better next try, measured on the Xiaomi.

## Against 0.93.0

The 0.93.0 numbers are #1574's two sessions (v0930 / v0930b), on the same emulator profile but
not in these sessions. Today's integration branch (b2, no flags, session D) against them:

| Step         | b2 today   | 0.93.0 (v0930) | 0.93.0 (v0930b) |
| ------------ | ---------- | -------------- | --------------- |
| to Library   | 572 / 925  | 467 / 660      | 792 / 1497      |
| to Playlists | 854 / 1008 | 701 / 957      | 410 / 754       |
| to Home      | 470 / 1037 | 866 / 1572     | 1062 / 2013     |
| push         | 577 / 1436 | 579 / 1073     | 360 / 1157      |
| pop          | 402 / 764  | 481 / 870      | 446 / 631       |

**Slower than 0.93.0:** switching to Playlists (median and p90 above both 0.93.0 sessions) and
push's p90. To Library sits between the two 0.93.0 sessions. Returning to Home and pop are faster.
The host load in session D was higher than in #1574's, so this is a rough reading.

## Regenerating the profile

`node scripts/perf/perf.ts profile generate --apk <unminified release APK> --serial <s> --launch-settle 20000 --commit <sha>`,
with the build and check steps in `317-android-profiles.md` › Generating the profiles. Two fixes
here made it run on current builds: it now launches Wave by its launcher component (with several
launcher icons enabled, `am start -p` resolves nothing and the capture failed with
`Couldn't launch (null)`), and it takes `--launch-settle` like `perf.ts run`, waiting for a cold
launch that outlasts `am start -W`.

## Not verified

- The Xiaomi: not reachable (the address on file answers as a TV).
- #1600's timing line: not on the integration branch when measured.

## For the family measurement

This branch changes no app code, so the family session has nothing of #1612's to measure; it ran
its one emulator session (session D) for the experiment itself. To repeat a flag or profile try
there, the session scripts are kept outside the repo in `C:\w\1577-1612-out`: `session-d.sh` (boot
the weak emulator, install, seed, wait for Wave's key-value store, measure two builds and a flag
state, dump the UI, shut down), `measure.sh` (one build and flag state: restore the seed, set the
weak verdict and `files/rn-flags`, run `tab-first`, `tab-switch` and `push-settings` with
`--compile baseline`) and `dest.py` (the per-destination first frame, as in #1574). Run a session
inside `bash ~/.wave/weak-slot-fifo.sh <port> <command>`.

Two things that cost sessions here:

- Don't run `sqlite3` as root on `files/SQLite/ExpoSQLiteStorage` before Wave has created it. It
  leaves an empty root-owned file, Wave can't open its store, and it crashes at start
  (`Could not open database …ExpoSQLiteStorage`, then `Cannot read property 'ErrorBoundary'`).
- Set `settings put global hide_error_dialogs 1` after boot. On a loaded host, ANR dialogs from
  the launcher and System UI cover Wave and the runner can't find the tabs.
