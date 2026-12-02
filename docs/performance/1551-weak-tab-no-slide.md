# #1551 A tapped tab shows at once with simple effects: no slide, no motion line

Ticket #1551, part of spec #1549. Branch `feat/1551-weak-tab-no-slide`, based on
`feat/1549-weak-phone` at `e0a590ed3` (Wave 0.98.1-ti).

**Nothing here was measured on a phone or on the emulator.** No phone was connected, and the
emulator build didn't run (see "Not measured"). The numbers come from the owner's next exported
Xiaomi log on a `ti` release ("What the phone log should show", below).

## What changed

- `apps/mobile/src/chrome/tabEntry.ts`: `useTabEntry` reads the session's phone effects
  (`usePhoneEffects`; since #1653 the measured verdict, `measuredVerdict`, so the owner's Full
  glass no longer brings the slide back on a phone measured weak). With `simple`, `enter` sets the tab at rest on the UI thread (fully opaque,
  no offset) and takes over any entry still waiting for its first frame. It starts no timing, asks
  for no UI frame and marks no motion (`timingMotionStarted`), and it ends the tab switch's timing
  in the commit that shows the tab. The timing session settles at the latest of the first frame,
  the content and that end (`timingSession.ts`), so the switch still settles once the tab is
  drawn, as a switch with no entry (launch, link, Back) always has. With `full` effects, whether
  measured or set by the owner's Full glass, the slide is unchanged (#1536). Reduce motion still
  fades on such a phone, and doesn't on one drawing the simple effects.
- With no motion marked, Core's `missedFramesLine` writes no `; its motion missed …` clause, so the
  `Tab to … missed N frames` line names no motion for these switches. If the switch misses no
  frames, there is no line at all.
- Appearance's notice on a phone judged weak (Core's catalogue, `fullGlass.simplified` and
  `simplifiedFullOn`) in English and pt-BR, and `docs/spec.md` (Fluidity's simple effects and the
  frame-lane paragraph) now list the tab slide among what the simple effects leave out.
  The music crossfade is untouched.

## Tests

- `apps/mobile/src/chrome/tabEntry.test.ts`: with simple effects, a tapped tab's first frame is
  the final one, through three UI frames: no timing started, no motion marked, the switch's timing
  ended. Simple effects with reduce motion don't fade either. The existing tests, with full
  effects, keep the strong phone's slide, its side, its fade under reduce motion and its timing.
  Red before the change: the two new tests failed and the existing seven passed.
- `packages/core/src/phoneEffects.test.ts`: the two notices in both languages.
- `pnpm --filter @wave/mobile test`: 1,530 pass, 1 fail. The failure is
  `reactCommitHook.test.ts`' "Metro puts the polyfill before every module", which fails the same
  way on the base commit on this Windows PC. `pnpm --filter @wave/core test`: 6,765 pass.
  `pnpm typecheck` and `scripts/check-guards.sh` pass.

## Numbers

| Result                                        | Label    | Value                       |
| --------------------------------------------- | -------- | --------------------------- |
| Tab switch response / first frame, simple     | Xiaomi   | **unverified** (no phone)   |
| `Tab to …` lines with a motion clause, simple | Xiaomi   | **unverified** (no phone)   |
| Tab switch slide kept, full effects           | S24+     | **unverified** (no phone)   |
| Tab switch, simple effects                    | emulator | **not measured** (no build) |

For comparison, #1536's emulator runs with simple effects (`docs/performance/1536-slide-after-first-frame.md`,
AVD `wave-run-903`) had the slide missing 5 / 5 UI frames (median / p90) on a warm `tab-switch`,
with a settle of 559 / 609 ms. That was before this change, on another build, so it is no
baseline for one.

## What the phone log should show

On the first `ti` release with this change, the Xiaomi's exported log (it logs
`Phone effects: simple`):

- No `Tab to … ; its motion missed …` clause. A `Tab to … missed N frames (…; UI)` line can still
  appear when the tab's first frame is late; with no slide in the switch, N should be lower.
- `Speed since …`: the tab kind's settle close to its first frame, about one slide (280 ms) and its
  two waiting frames sooner than in 0.98.1-ti's log. Its first frame and response should be
  unchanged; a move there comes from #1550's or #1553's work, not this ticket.
- With the owner's Full glass on (`Phone effects: full (turned on by the owner)`), the slide and
  its motion clause come back.
- If the phone is connected through #1550's setup, record its `tab-switch` numbers here, labelled
  Xiaomi.

## Not measured, and negative results

- **Emulator: not measured.** I took the shared Gradle lock after 58 minutes of waiting, and the
  x86_64 perf build stopped at once: this PC's shell has no JDK on its PATH and no `JAVA_HOME`.
  Siblings #1553 and #1558 found the native build also fails under this long worktree path (ninja
  "still dirty", Skia's CMake configure), so a short-path worktree would need its own install and
  build. I released the lock without running anything on the emulator.
- **Xiaomi and S24+: unverified**, as no phone was connected.
