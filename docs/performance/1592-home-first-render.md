# #1592 Home's first render at a cold start stops loading every icon

Ticket #1592, part of spec #1577. Branch `feat/1592-home-first-render`, based on the integration
branch `feat/1577-cheaper-computations` at `813a8b163`.

## What the time is spent on

Every Xiaomi session since 0.85 logs one block of 600 ms to 1.8 s "by rendering
HomeSection(upcoming-shows)" right after the first mount (967 ms on 1.0.0-ti). Two things are in
that name:

- **The name is the first timed section, not that section's work.** A `useRenderCost` span runs
  from a section's render to its commit's layout effects. In one commit the first section's span
  covers every sibling React renders after it, so the block log (`renderWithin` in Core's
  `jsBlocks.ts`) puts Home's whole first commit down to whichever timed item began first. On the
  emulator the same block is named `HomeScreen`, `HomeSection(new-releases)` or
  `HomeSection(upcoming-shows)` from one cold start to the next.
- **Module initialisation is a large part of that commit.** With inline requires (#727) a module
  loads where one of its imports is first read, so the first render that draws an icon, a list or
  a Core helper pays for loading it. Timed separately (below), the commit before Home's first
  content ran 0.8 to 0.9 s of module factories, about 7,000 of them, and **about 0.5 s of that was
  `@tabler/icons-react-native` loading all 6,239 of its icons**. Its entry does
  `import * as index from './icons/index.mjs'`, so reading any one icon from the package evaluates
  every icon module, each building its SVG component. Wave draws 105 icons.

The rest of that commit is React rendering and committing Home's first stage (and, in the timing
build, the profiling overhead); module loads other than Tabler's were spread thin (Legend List
about 0.1 s, Core about 0.1 s, expo-router and Effect less), with no single large table built at
import.

### How it was timed

`apps/mobile/moduleInitTiming.js`, a Metro polyfill added by `metro.config.js` only when a perf
bundle is built with `EXPO_PUBLIC_WAVE_PERF=1 EXPO_PUBLIC_WAVE_PERF_MODULES=1`, wraps every
module's factory. It keeps, per module, when it began and how long it took with and without the
modules it loaded meanwhile, plus React's commit times, and prints them to logcat
(`adb logcat -d -s ReactNativeJS:V`, lines `WaveModuleInit {json}`) every 15 s for 90 s.
`WAVE_MODULE_IDS=<file.json>` makes Metro write each module id's path. A parser that sums them per
package and per commit gap is `C:/w/1577-1592-out/modules.mjs <ids.json> <run dir>` on the PC.
A single module's own time is noisy (garbage collection lands in whichever factory runs); sum by
package.

## What changed

- Every icon is a default import of its own module: `import IconX from
"@tabler/icons-react-native/IconX"`, in the 85 files that drew icons. Type imports (`Icon`) stay
  on the package's entry. The bundle now holds 105 icon modules instead of 6,238, and the x86_64
  APK is 6.2 MB smaller.
- The package's export map sends those subpaths to declaration files it doesn't ship
  (`dist/icons/<Icon>.d.ts`; they are in `dist/icons/icons/`), so `src/tablerIcons.d.ts` declares
  them as `Icon`.
- `.oxlintrc.json` rejects value imports from `@tabler/icons-react-native` (type imports allowed),
  in `src/overlay` too, so the whole set can't come back.
- Tests that stubbed the package's entry stub each icon with `iconStubs({ IconX: "host" })`
  (`src/perf/reactCompilerBuilds.ts`, re-exported by `renderHarness.ts`).

Results equal today's: the same icon components, from the same files, render the same views.

## Emulator results

These are emulator results on `wave-marquee`, weak profile (2 cores on 2 host CPUs, GPU
`swiftshader_indirect`, 4096 MB), my own instance `emulator-5592` inside `weak-slot-fifo.sh`
(slot 3). The Xiaomi wasn't measured, so the "no startup block over 300 ms named after a Home
section" criterion is unverified.

- **APKs.** JS-only repacks onto the 0.99.0 base (`/c/w/b66`). Before is `813a8b163` (the
  integration branch before this ticket); after is `8c952c542` (this ticket, before merging
  `61287a608`). 0.93.0 is the 0.93.0 repack `/c/w/1574-out/v0930`. Probe builds are the same code
  with the timing polyfill.
- **Method.** `scripts/perf/seed.ts`, two launches offline (150 s and 90 s), then the database and
  key-value store were saved (the store was 12 KB, the same for every build). Before each cold
  start the seed was restored with a weak "simple" verdict, Wave started with `am start -W` and
  stayed on Home for 50 s. Builds interleaved in rounds. "First frame" and "content" are the
  `Slow screen /` line; "Home's first block" is the longest block named after HomeScreen or a Home
  section before content.

### Session 1 (30 November, 05:20–05:48): what the first commit spends

Three rounds; the probe is before's code with the timing polyfill. The probe's logcat lines were cut
at 4 KB, so about a fifth of its module entries were lost: the module figures are lower bounds.

| Cold start (median of 3) | 0.93.0 | Before (`813a8b163`) |
| ------------------------ | -----: | -------------------: |
| Home's first frame       | 426 ms |               736 ms |
| Home's content           |  6.2 s |                5.7 s |
| Home's first block       |  2.6 s |                2.8 s |

| Probe (before's code), the commit before Home's content |                    Run 1 |                    Run 2 |
| ------------------------------------------------------- | -----------------------: | -----------------------: |
| Gap since the previous commit                           |                    3.2 s |                    2.7 s |
| Module initialisation in it                             | ≥ 809 ms (7,351 modules) | ≥ 878 ms (7,041 modules) |
| of which `@tabler/icons-react-native`                   |                 ≥ 504 ms |                 ≥ 522 ms |

### Session 2 (30 November, 09:10–09:55): before and after

Three rounds of 0.93.0, before and after, then two of the probes (full lines this time). The
machine was much busier than in session 1: the same icon load took 8.9 s instead of 0.5 s, and
content times doubled. Read it for the direction, not the size. One 0.93.0 start never drew Home
within 50 s and is left out.

| Cold start (median) | 0.93.0 (2 runs) | Before (3) | After (3) |
| ------------------- | --------------: | ---------: | --------: |
| Home's first frame  |           1.7 s |      2.4 s |     2.3 s |
| Home's content      |          14.3 s |      9.6 s |     8.1 s |
| Home's first block  |           4.8 s |      4.9 s |     4.5 s |

| Probe, the commit before Home's content (run 1) | Before | After |
| ----------------------------------------------- | -----: | ----: |
| Modules loaded in the whole start               |  8,328 | 2,270 |
| Module initialisation in that commit            | 11.5 s | 1.2 s |
| of which `@tabler/icons-react-native`           |  8.9 s |     0 |

After loads no Tabler module beyond the icons drawn, and its startup loads 6,000 fewer modules. No
measured step was slower than 0.93.0 except Home's first frame: before and after both draw it
later than 0.93.0 (736 ms against 426 ms in session 1; 2.3–2.4 s against 1.7 s in session 2).
That predates this ticket (before is as late as after) and comes from the work before the first
mount, not from Home's first commit. It is a criterion of the family measurement to watch.

## For the family measurement

- Look at the first `Slow screen /: first frame …, content …` line after a cold start, and the
  "JS blocked … on / by rendering HomeScreen|HomeSection(…)" block just before it.
- Session scripts: `C:/w/1577-1592-out/session.sh` (boot, seed, interleaved rounds, shutdown; run
  inside `weak-slot-fifo.sh 5592`), `measure.sh` (one cold start), `seed.sh`; summaries with
  `startup.mjs <runs dir>` and, for probe builds, `modules.mjs`.
- On the Xiaomi: the 1.0.0-ti log's block was 967 ms; expect it to drop by the icon load's share.
