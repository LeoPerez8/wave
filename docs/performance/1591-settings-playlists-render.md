# #1591 Settings and Playlists render once, cheaply, when they open

Ticket #1591, part of #1577. Branch `feat/1591-settings-playlists-render`.

## Causes

Found by reading the renders with render-span probes (a local patch, not on the branch) and the
Hermes profile figures in the ticket.

Playlists, first visit:

- The list mounted in stages (#1440): two playlists a frame until a screen and a half of rows was
  there. Each stage rendered the list again, about 17 renders for the 60-playlist seed. This was
  most of the ~11 renders of 70–90 ms that the ticket measured on the Xiaomi.
- `onLayout` set the viewport in state and the header's `onLayout` set the list's top in state, so
  each one rendered the list once more after the first frame, even when the window of rows it
  worked out was the same.
- Each cell called `useThemeColor` twice (the lifted fill and the grip), plus
  `useWindowDimensions` and `useReducedMotion`. These are per-row costs that every stage paid
  again for the rows already there.

Settings:

- Each `SettingsPageRow` read the glyph tone with `useThemeColor`, and each `Hairline` read the
  theme even when it drew no overlay. About 12 rows and their hairlines each paid for a theme read.
  The probe measured `SettingsRow` at a mean of 9.1 ms (n = 72, max 143 ms) on the emulator, which
  matches the 108–149 ms `SettingsRows` span on the Xiaomi.

## Change

- `useListDrag` mounts the first window in one render. The layout and header layout write to a ref
  and move the window through one `setShown` updater, which returns the previous state when the
  window hasn't changed, so React skips the render. The first window assumes the list fills the
  screen, so it mounts too many rows, never too few, and the layout that follows changes nothing.
- `ArrangeablePlaylists` works out the cells' look (lifted fill, grip, title height) once per list
  and hands it to every cell. Reduce Motion is read once, in `DragState`. Cells call no theme or
  window hook.
- Settings reads the glyph tone once for the list and passes it to each row. `Hairline` reads the
  theme only in the overlay variant that uses it.
- Tests: `listDrag.test.ts` renders the list through the render harness and checks that the first
  mount renders once with rows 0–19, that layout and header layout render nothing more, and that a
  taller list widens the window.

## Emulator runs

These are emulator results, not phone results. Setup: the same machine, the weak AVD profile
(`docs/agents/emulator-checks.md`), inside a `weak-slot` session that has its own CPUs.

Builds:

- 0.93.0: the perf build from the release.
- Before: the integration branch at `140fefc89`, repacked from the kept APK.
- After: this branch at `038d73099`, repacked from the kept APK.

The repacked builds aren't perf builds, so the runner gives only the burst and frame columns for
them, with no response or first-frame times. Before and after both carry the render-span probe
patch, which logs every probed render.

Method: seed the database, launch once and wait until Wave's log has been quiet for 90 s, then
snapshot the database and the key-value store. Each build restores that snapshot and sets the weak
effects verdict before running `perf.ts run --scenario tab-first` and
`--scenario push-settings`, with `--launch-settle 45000`.

### Validity

The only session that finished (session 2) ran on an empty Library: 2 songs and 0 playlists. Its
seed was written with `seed.ts --local`, which builds the files and the database but pushes neither
to the device. Its numbers don't say anything about Playlists, which had no rows to render, and
they can't be compared with the 3,000-song runs of other tickets.

A third session (session 3) seeded the 3,000-song Library (60 playlists) and pushed it to the
device. After the first launch it waited the full 10 minutes without Wave's log going quiet, then
took the snapshot. On every restored launch of before and after, the runner couldn't find the
Library or Settings tab on screen ("Couldn't find {"desc":"Library"} on screen"), so neither build
gave a step. Wave's log shows only Home, the player and the Now Playing sheet rendering, with JS
blocks of 120–480 ms in `PlayerView`. The likeliest cause is the seed's saved queue putting the
player over the tab bar on the weak profile, but that isn't confirmed. The 0.93.0 run was cut by the
session's 58-minute limit. So the comparison on the 3,000-song Library is **unverified** on the
emulator. The Xiaomi criterion (SettingsRows and
ArrangeablePlaylists under 30 ms each) is **unverified**: no phone was reachable.

### Session 2 on an empty Library (mean / p90)

| Step               | 0.93.0 burst ms |  Before burst ms | 0.93.0 late | Before late | 0.93.0 frame p90 | Before frame p90 |
| ------------------ | --------------: | ---------------: | ----------: | ----------: | ---------------: | ---------------: |
| tab-first          |  -1356.4 / 1311 |   441.9 / 1095.8 |         97% |         93% |           600 ms |           350 ms |
| push-settings push |    945.5 / 1406 |  1270.5 / 2587.8 |         88% |         92% |           300 ms |           450 ms |
| push-settings pop  |  -5411 / 1421.9 | -4296.4 / 2757.6 |         97% |         98% |           350 ms |           500 ms |

A negative burst mean means one iteration's burst ended before the touch was recorded; the p90 is
the figure to read. The after build was not measured: session 2 hit its 58-minute cut while
installing it.

**Slower than 0.93.0:** on this empty Library, the before build (the integration branch, without
this change) has a higher push-settings burst p90 than 0.93.0 (2587.8 against 1406 ms for the push,
2757.6 against 1421.9 ms for the pop) and a higher frame p90 (450 and 500 against 300 and 350 ms).
Part of that may come from the probe logging that only before carries. This change was not
measured against 0.93.0, so whether it is slower is unknown.

Render spans in before (probes on, empty Library, one session): `SettingsScreen` mean 67.3 ms,
max 268.1 (n = 12); `SettingsRows` mean 121.6 ms, max 262.7 (n = 6); `SettingsRow` mean 9.1 ms,
max 143.1 (n = 72).

## Still to do

Run the three builds on the 3,000-song seed (seed without `--local`, or push the `--local` output),
find out first why the tab bar wasn't found after a restored launch, and count the Playlists renders
on the first visit. Then check on the Xiaomi, with the `ti`
release, that SettingsRows and ArrangeablePlaylists stay under 30 ms.
