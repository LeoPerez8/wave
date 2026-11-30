# #1572 Home kept in the window, unseen, while another tab shows

Ticket #1572, part of spec #1568. Branch `feat/1572-home-overlay-weak`, based on
`feat/1599-navigation-from-lift`.

**No measurement in this doc.** The emulator comparison the ticket asks for didn't run: see
[Why nothing was measured](#why-nothing-was-measured). The weak phone's default stays `freeze`,
and `home-overlay` ships as a Settings › Developer choice so the Xiaomi can compare it through
#1566's setting. Both the emulator criterion and the Xiaomi criterion are unverified.

## What changed

- **Core.** `TabScreens` gains `overlayHome`. `parseTabScreens` reads `home-overlay` and
  `home-detach`, and attached modes (`overlay`, `keep`) drop it, since every tab already stays in
  the window there. `overlaidTab(screens, tab)` answers whether a tab stays attached and laid out
  while hidden: every tab under `overlay`, and Home alone under `home-overlay`.
  `describeTabScreens` writes it, so the log's start line names it:
  `Hidden tabs: detach,display-none,freeze,home-overlay,retain=5 (…)`.
- **Developer choice.** `home-overlay` (Home as Overlay, other tabs as Default) joins Settings ›
  Developer › Hidden tabs. It applies from the next start, like the other choices.
- **The tab renderer** (`apps/mobile/src/chrome/tabScreens.tsx`). Under `home-overlay`, a hidden
  Home stays in the native `ScreenContainer` with activity state 1 (attached, below the top
  screen), isn't frozen, and is laid out absolutely like `overlay`'s tabs. The other tabs keep
  activity state 0, detach and freeze as before.
  - The native screen can't take `pointerEvents`, so Home's content sits in a cover view.
  - While Home is hidden, that view is at opacity 0, takes no touches
    (`pointerEvents="none"`) and is hidden from TalkBack (`no-hide-descendants`,
    `accessibilityElementsHidden`).
  - The cover view is there whether Home shows or not, so showing Home doesn't remount it.
  - Routes follow the tab order with Home first, so keeping Home attached never forces the
    container to detach and reattach a tab after it.
- **Paused work.** A screen's sight follows navigation focus (`lib/screenSight.ts`), not the
  native state, so Home's paused work stays paused while it's hidden in the window.
- **Tests.**
  - `packages/core/src/tabScreens.test.ts` covers parsing, `overlaidTab`, the description, the
    Developer choice and the start line.
  - `apps/mobile/src/chrome/tabRenders.test.ts` covers four things:
    - the hidden Home's props and its cover view;
    - Home staying unfrozen while the other tabs freeze;
    - a switch rendering nothing;
    - nested routes, a push and a re-tap's pop under `home-overlay`.
  - `perf/memoryGuards.test.ts` holds the renderer's `freezeOnBlur` and `activityState` rules. It
    still holds `freeze` as the weak default.

## Why nothing was measured

The plan was to build a perf bundle of this branch and repack it onto `wave-1569c.apk`, a build
with #1569's native first frame and the same native code as this branch. The repack was built, from this branch while it still sat on
`feat/1577-cheaper-computations` (with #1580 and #1582); the branch now sits on
`feat/1599-navigation-from-lift` and no measured build carries that base.
It would then run on a weak-profile emulator (`emulator-5572`): `tab-switch` three times each
under `freeze`, `thaw` and `home-overlay`, plus 0.93.0's perf APK from #1574. For each run it
would read four things:

- the native first frame of each return to Home, from `wave.log`;
- UI frames missed;
- the RenderThread's time per frame while Library shows (`dumpsys gfxinfo framestats`, scrolling
  Library);
- total PSS.

On 2026-11-29 the PC couldn't run that comparison:

- **Seven weak emulators were running.** Six of them were pinned to the same two logical CPUs
  (mask `0x14`, `weakEmulator.ts`'s fixed choice). Moving this instance to free CPUs (`0x1400`)
  didn't help.
- **The host was out of memory:** 1.1 GB free of 31.9 GB, paging about 15,000 pages a second.
- **Inside the guest**, system apps and Wave hit ANRs at launch:
  - `Process … failed to complete startup`, then `bg anr`, which killed Wave;
  - `Input dispatching timed out … FocusEvent`;
  - `UiAutomation` timed out connecting, so `perf.ts` found no tab bar
    (`Couldn't find {"desc":"Library"} on screen`).
- **It happened every time.** Across three boots and four runs, no `tab-switch` step ran. The one
  partial reading, 395 ms of RenderThread time per frame on Library under `freeze`, says how
  starved the instance was, not how a mode behaves.

So no step is reported as slower or faster than 0.93.0 here.

## The default

The ticket makes `home-overlay` the weak phone's default only if it wins the comparison. It
wasn't compared, so `WEAK_PHONE_TAB_SCREENS` keeps `freeze` and a strong phone keeps its own
default. The other tabs keep `freeze` in either case.

To decide, compare `freeze`, `thaw` and `home-overlay` on a return to Home in either place:

- on the Xiaomi, through Settings › Developer › Hidden tabs, once a `ti` release has this change;
- on a weak emulator, once the PC has memory to spare.

If `home-overlay` wins, setting `overlayHome: true` in `WEAK_PHONE_TAB_SCREENS` makes it the
default. The start line names it, and `memoryGuards.test.ts`'s weak-default test needs the same
change.
