# #1608 On simple effects, a push and a pop show the new screen at once

Ticket #1608, part of spec #1599. Branch `feat/1608-simple-effects-fade`, based on
`feat/1599-navigation-from-lift` at `140fefc89`.

**These are emulator results, not phone results.** The Xiaomi criterion is unverified: no phone
was measured.

## What changed

- Core's `stackTransition(effects)` (`packages/core/src/stackTransition.ts`) picks a stack's push
  and pop animation from the effects in use. Full effects get the default slide (an empty object).
  Simple effects get `{ animation: "none" }`, and every stack's screen options
  (`apps/mobile/src/chrome/tabScreens.tsx`, `useStackScreenOptions`) spread that in. It reads
  `usePhoneEffects()`, so turning on Full glass brings the slide back during the session.
- Why "none" and not a short fade: on Android, react-native-screens 4.28's `fade` uses
  `rns_fade_in`/`rns_fade_out`, fixed at 150 ms, and `animationDuration` changes nothing there
  (`setTransitionDuration` does nothing on Android). 150 ms is more than the 80 ms the ticket
  allows, so the spec's other option, no animation, is what simple effects get. Stack
  `transitionStart` and `transitionEnd` still fire with `none`, so push and pop timing still
  settles.
- Appearance's notice on a phone judged weak (`fullGlass.simplified` and `simplifiedFullOn`, in
  English and pt-BR) and `docs/spec.md` › Fluidity now list screen slides with tab slides.

## How it was measured

- **Emulator:** `wave-marquee, weak profile: 2 cores on 2 host CPUs, GPU swiftshader_indirect,
4096 MB` (`scripts/perf/weakEmulator.ts`), Android 15. The whole session (boot, install,
  measure, shutdown) ran inside `~/.wave/weak-slot.sh`, slot 1, so no other instance shared its
  host CPUs.
- **#1600's lift timing line is not on the integration branch yet**, so these numbers come from
  the existing perf runner (`scripts/perf/perf.ts run`, `--launch-settle 15000`) and from the
  app log's `Push to … / Pop to … missed N frames (…; UI)` lines.
- **Builds:** JS repacked onto one native base (Wave 0.99.0), so the native code is the same in
  all three. Each APK's version name reads 0.99.0-ti.
  - **0.93.0:** #1574's perf bundle of `v0.93.0`.
  - **Before:** `e412fc437`, main just before `140fefc89`. It carries no commit from
    `feat/1577-cheaper-computations` (#1580, #1582 and the rest).
  - **After:** this change at `05597e978`, before the rebase onto `140fefc89`. The rebase adds
    #1616 (the emulator boots hidden), #1615 (the lyrics-zoom spec), a release bump and #1598 (JS
    timers keep firing with the screen off; download part files). None of those touches a push or a
    pop.
- **Same Library and settings for each build:** a `seed.ts` Library (3,000 songs, 60 playlists,
  12,000 plays) written over each install. The stored verdict was set to `simple`, and every run
  logged `phoneEffects.effects: simple`.
- **Steps:** `push-settings` (Home › Settings and back) and `push-library` (Library › Albums and
  back), 10 iterations each, after Wave had sat 60 s on Home.
- **Columns:** First frame and Response are the runner's median / p90. Long tasks is the runner's
  count over the 10 steps. UI frames missed and Longest UI gap come from the log's `UI` lines,
  median / max. The runner's Settle column came out negative for several steps (its burst
  window), so it is left out.

Times are in ms.

### Push: Home › Settings

| Build  | First frame (JS) |   Response | Long tasks | UI frames missed (log) | Longest UI gap (log) |
| ------ | ---------------: | ---------: | ---------: | ---------------------: | -------------------: |
| 0.93.0 |        252 / 807 | 806 / 1085 |        123 |                12 / 15 |            483 / 983 |
| Before |        237 / 289 |  444 / 629 |        110 |                11 / 17 |            250 / 567 |
| After  |        153 / 388 |  452 / 683 |         96 |                  6 / 9 |            150 / 283 |

### Pop: Settings › Home

| Build  | First frame (JS) |  Response | Long tasks | UI frames missed (log) | Longest UI gap (log) |
| ------ | ---------------: | --------: | ---------: | ---------------------: | -------------------: |
| 0.93.0 |        213 / 436 | 238 / 395 |        139 |                 8 / 12 |           483 / 1900 |
| Before |        172 / 385 | 121 / 308 |        134 |                 8 / 11 |            283 / 583 |
| After  |        129 / 239 | 173 / 292 |        109 |                  5 / 6 |            283 / 700 |

### Push: Library › Albums

| Build  | First frame (JS) |   Response | Long tasks | UI frames missed (log) | Longest UI gap (log) |
| ------ | ---------------: | ---------: | ---------: | ---------------------: | -------------------: |
| 0.93.0 |         72 / 100 |  582 / 695 |        111 |                11 / 16 |            325 / 617 |
| Before |        174 / 392 | 737 / 1597 |        128 |                12 / 17 |           350 / 1100 |
| After  |         93 / 153 |  519 / 735 |        114 |                 7 / 15 |           258 / 1100 |

### Pop: Albums › Library

| Build  | First frame (JS) |  Response | Long tasks | UI frames missed (log) | Longest UI gap (log) |
| ------ | ---------------: | --------: | ---------: | ---------------------: | -------------------: |
| 0.93.0 |        233 / 713 | 173 / 268 |         78 |                 7 / 12 |            250 / 550 |
| Before |       359 / 1497 | 206 / 968 |        131 |                 8 / 13 |            250 / 725 |
| After  |        360 / 653 | 232 / 597 |         90 |                  4 / 5 |            217 / 553 |

## What it shows

- With no slide, the UI thread drops about half as many frames on every push and pop. The log's
  median missed frames go from 11–12 to 6–7 on a push, and from 8 to 4–5 on a pop. Their longest
  gaps are as long or shorter in all four steps. This is the cost the slide added on top of
  drawing the new screen.
- Home › Settings and back beats 0.93.0 in every column. Against the build before, its first frames
  and dropped frames are better, and its response is the same on the push (452 against 444) and
  52 ms slower at the median on the pop (173 against 121), though its p90 is better.

## Slower than 0.93.0

- **Library › Albums, first frame:** 93 / 153 after against 72 / 100 on 0.93.0, so 21 ms slower
  at the median and 53 ms at p90. The change itself halves it from the build before (174 / 392).
  What's left is older than #1608.
- **Albums › Library (the pop), first frame median:** 360 against 233 on 0.93.0, so 127 ms
  slower. Its p90 is better (653 against 713). The median is the same as before the change (359),
  so the pop's first frame comes from the screen under it, not from the animation.
- **Albums › Library, response:** 232 / 597 against 173 / 268, so 59 ms slower at the median.
- **Long tasks:** Library › Albums and back has a few more on each step than 0.93.0 (114 against
  111 on the push, 90 against 78 on the pop). The Settings steps have fewer.

Two builds the emulator ran one after the other still differ from run to run. #1574's two
0.93.0 runs of the Settings push differed by 200 ms at the median first frame. A gap of 20–60 ms
in one run is within that, but each step above is still stated plainly. All of these are on the
Library route and were there before this change. They're for #1574's bisect, not for removing
the slide.

## Not measured

- **The Xiaomi:** unverified. The owner's next exported log on a `ti` release that includes this
  change should show `Push to …` and `Pop to …` lines with about half the missed frames of 1.0.x
  on the same routes.
- **#1600's lift timing line:** not on the integration branch when this was measured.
- **Full effects and Full glass:** not measured. They keep the slide and run no new code.

Raw results on the PC, not in the repo: `C:/w/1577-1608-out/runs/{v0930,before,after}/`
(`push-settings.jsonl`, `push-library.jsonl`, the runner's tables and `wave.log`).
