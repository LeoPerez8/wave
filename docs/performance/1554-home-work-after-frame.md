# #1554 Home's work after its first frame: what a return to Home starts, and when

Ticket: #1554 (parent #1549). Branch `feat/1554-home-work-after-frame`, based on
`feat/1549-weak-phone` at `e0a590ed3` (Wave 0.98.1-ti).

## What changed

- **`sightAfterFrame`** (`apps/mobile/src/lib/sight.ts`): a screen's sight as its own work follows
  it. It goes out of sight at once, and back in sight only once the screen has drawn its first frame
  on its return: the frame after the first frame callback, since that callback runs before the frame
  paints. A screen left before that frame never comes back into it, and the frame it waited for is
  given up. `useDrawnScreenSight` (`apps/mobile/src/lib/screenSight.ts`) builds one on
  `requestAnimationFrame`.
- **Home's work gate** (`useHomeWorkSight`, `homeWork`): Home's mixes, the recommendation snapshot
  they read and the Magic Queue carousel's seeds, paused while Home is hidden, now resume once Home's
  first frame is drawn, not inside the switch.
- **Home's follow cards** (`useHomeFollow`): the visit read (`readHomeFollowForVisit`), the release
  check (`checkFollowReleases`), the refreshes and the minute clock follow the same sight, so a
  return reads and checks once Home is drawn.

What a return to Home renders is unchanged otherwise. The follow state keeps the cards it drew while
they are the same (#1439), so a return with nothing new renders no section from it, and Home's
screen and `HomeContent` aren't consumers of it. Leaving Home starts no read or check: the follow
state's `enter` returns before reading when Home is out of sight, as before.

## Tests (desktop, Node)

| Test                                                                                                    | Result |
| ------------------------------------------------------------------------------------------------------- | ------ |
| `lib/sight.test.ts`: the drawn sight comes back after the frame that draws it, leaves at once           | pass   |
| `lib/sight.test.ts`: a screen left before its first frame never comes into its drawn sight              | pass   |
| `home/homeWork.test.ts`: on a return to Home, its work waits for Home's first frame                     | pass   |
| `home/useHomeFollow.test.ts`: a return reads the follows and checks releases only after its first frame | pass   |
| `home/useHomeFollow.test.ts`: returning Home with nothing new doesn't draw the follow cards again       | pass   |

The three new behaviour tests failed before the change (the follow test: "nothing inside the
switch"). `pnpm --filter @wave/mobile test`: 1532 pass, 1 fail, `reactCommitHook.test.ts` ("Metro
puts the polyfill before every module"), which fails the same way on the base commit on this
Windows machine. `pnpm typecheck` and `scripts/check-guards.sh` pass.

## Emulator run

**Unverified, not run.** The emulator and Gradle are shared with the other #1549 agents, one build
at a time, and the shared build lock stayed held for the whole hour this ticket waited for it
(16:22 to 17:22 on 28 November). No APK of this branch was built, so no emulator numbers are
recorded. The run the first criterion asks for is still pending: an x86_64 build of this branch
(`scripts/emulator-apk.sh`) on `wave-marquee`, seeded with followed artists
(`node scripts/perf/seed.ts`, 5 follows by default), a play under way, then
`perf.ts emulator-check` (or `tab-switch` on a perf build), checking that no `JS blocked … by`
line from Home's follow reads, follow checks or `Home mix inputs` falls between a tap on Home and
the tab's first frame.

## Not measured

- **Xiaomi 25118PC98G**: unverified. No phone was connected. The ticket's numbers (`HomeContent`
  about 100 ms on a return, `index` 60–78 ms on leaving, `read release listening` 160–180 ms inside
  the switch) need the owner's exported log from a build with this change.
- **S24+**: unverified, for the same reason.
- **Renders of `HomeContent` and Home's screen on a return**: no test renders Home's whole screen.
  The follow state and Home's work gate no longer set state inside the switch; what Home's own
  Library queries read on a return (a play under way changes `readHomePlays`) still catches up
  when Home shows, since that is something that changed while it was hidden.
