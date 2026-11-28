# #1560 A long-press menu shows at once after its delay

Ticket #1560, part of spec #1549. Branch `feat/1560-long-press-at-once`, based on
`feat/1549-weak-phone`.

**No number in this doc is a measurement of the change.** The Xiaomi trace the ticket asked for
first couldn't be recorded (below), no local build could be made, and the S24+ isn't connected.
What this ticket cuts was chosen from the code path between the delay and the menu's first frame,
and the desktop tests check it.

## The trace on the Xiaomi: not recorded

On 28 November 2026 at 18:10 to 18:16, the Xiaomi 25118PC98G ran Wave 0.98.1-ti (`dumpsys package`).
The run was:

```sh
node scripts/perf/perf.ts run --read-only --locale pt-BR --serial 192.168.15.65:34345 --perfetto \
  --scenario hold-song --song "Adeus" --label xiaomi-1560-before \
  --meta phone=xiaomi-25118PC98G --meta wave=0.98.1-ti
```

It stopped at its first touch: `The phone refused an injected touch (INJECT_EVENTS)`. A bare
`adb shell input keyevent` was refused the same way (`SecurityException: Injecting input events
requires ... INJECT_EVENTS`), although `persist.security.adbinput` read `1`. Reconnecting ADB
(`adb reconnect`, then `adb connect` on the same port) didn't change it. So no long press could be
sent, no trace was recorded, and what holds the menu's first frame on the Xiaomi is still
unmeasured. The owner needs to check Developer options › USB debugging (Security settings) again.
MIUI may want it turned off and on, or the phone may need a fresh ADB authorisation after the toggle.

The phone was only read: the version, the resumed activity, `uiautomator dump` (to find a song
on Library › Songs) and `logcat -d`. One `wave:///library/songs` link was sent to reach Library ›
Songs, and Wave was left there. Before the link, the Settings app was in front.

## What holds the menu's first frame, from the code

From the delay elapsing to the menu's first frame (#1555's `longPressMenu` step), a long press on
a song row runs:

1. Pressability's long-press timer, on the JS thread. It is late by however long JS is busy.
2. `measurePressed` (`measureInWindow`), answered synchronously by Fabric.
3. The row's handler. On Library › Songs and a genre's songs, `openTrackActionsById` first reads
   the song's row (`songsWithIds`), one async SQLite read, because the paged list holds only what
   its rows show. Other lists open the menu at once.
4. `openOverlay`, then the host's `OverlayCard`: a hidden, unbounded layout of the card, then a
   re-render that places it where it settles. Then the frame is drawn, and the entrance (140 ms of
   fade and scale) starts in it.
5. That first frame draws the veil, the highlight's tint, the card's glass (an opaque `View` under
   simple effects, #1491) and the menu's entries.

What this ticket cuts:

- **The veil no longer rasterises a bitmap on the UI thread.** The veil was a `react-native-svg`
  `Svg` the size of the window, holding one even-odd path. On Android, `SvgView.onDraw` draws its
  content into a new `ARGB_8888` bitmap of the view's size (`drawOutput`,
  `Bitmap.createBitmap(width, height)`) the first time it's drawn, in software on the UI thread.
  The RenderThread then uploads it as a texture. A window-sized bitmap is about 10 MB on a
  1080×2400 screen, and a new one is made in every menu's first frame, because every menu
  mounts a new veil. The veil is now one plain `View`. With a highlighted row, the row's hole is
  the inside of that view's border: Core's `veilRing` gives the frame and a border wide enough to
  reach every corner of the window (`ceil(hypot(width, height))`). A border's inner corners round
  by its radius less its width, so the hole keeps the row's corner radius. With nothing
  highlighted, it's a plain view filling the window. Both are drawn by the RenderThread as one
  rounded-rect stroke or one rect. The veil's colour (the scrim at 25 %), its hole and the accent
  tint in it are as before.
- **One render places the card, not two.** The host read the veil's size and settled the heading
  in one layout effect, which re-rendered the card. A second layout effect then read the card's
  height, which re-rendered it again. Both happened before the first frame, and each re-render
  ran the card's whole subtree as written. The compiled build skips the menu's content, but the
  context consumers (`MenuChoices`, `CardHeading`) still re-render. Now the first effect also
  reads the card's height when the heading it settles is the one the hidden layout drew, which is
  the usual case. One render then places the card. Only when the measured veil changes the
  heading (edge-to-edge drawing that shows a row the window says is hidden) does the height wait
  for the heading's re-render, as before.

What it doesn't change: the hold delay, the entrance (its 140 ms fade and scale), the glass, the
menu's entries and highlight, slide to choose, and TalkBack. The veil's `Pressable`, which closes
the card, and the focus sent into the card are untouched. The Library › Songs row read (step 3)
stays: a menu needs the full song row. If the Xiaomi's trace shows the read waiting behind other
SQLite work, it's the next cut.

**The glass under simple effects.** #1550 saw three `drawLayer [WaveGlassBackdrop]` layers on
every frame on the Xiaomi under 0.98.1-ti. Under simple effects, `glassLayers` returns `opaque`
and `GlassSurface` draws a plain `View`, mounting no `NativeGlassView`, so no backdrop node should
exist. Those traces therefore suggest the traced session was drawing the full effects. Under
Core's `sessionEffects`, that happens when there's no weak verdict yet, when the weak verdict is
due for its re-check, or when Full glass is on. The phone's log no longer held the session's
`WaveEffects` line (`logcat -d`), so this is unconfirmed. The menu's own glass draws the same way.

## Numbers

| Where             | Result                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit tests (Node) | Core `overlayOrigin.test.ts`: `veilRing` for a row, a tile cut by the screen edge, a small hole's clamped corners, and no hole. App `overlay/overlayHost.test.ts`: the host draws no `Svg`; its ring view has the expected frame; a card with no origin dims the whole window; opening a menu takes 2 commits (was 3); a heading changed by the veil still places the card, in 3. |
| Emulator          | Unverified: not built. No local Android build has worked on this PC during spec #1549 (#1555, #1556, #1558: Windows path limits under the worktree path). A short-path worktree needs its own install and build, longer than the shared Gradle lock should be held.                                                                                                               |
| Xiaomi 25118PC98G | Unverified. Before: no trace (injected touches refused, above). After: pending the next `ti` release. The first WaveTiming `Long-press menu` lines (#1555) arrive with that release too, so the Xiaomi's first measured log and this change land together. Compare its lines with #1555's 100 ms budget.                                                                          |
| Galaxy S24+       | Unverified: not connected. The change removes work on every phone, so it can't make the S24+ slower, but that isn't measured.                                                                                                                                                                                                                                                     |

## Criteria

- [ ] On the Xiaomi, the time from the delay to the menu's first frame meets the budget (100 ms,
      #1555). Unverified: the phone refused injected touches, so there's no before trace, and the
      change reaches the phone with the next `ti`.
- [ ] The menu's entries, its highlight, slide to choose and TalkBack work as before. Checked in
      code and tests: only the veil's drawing and the number of placing renders changed. The
      highlight's tint, the veil's close button and the card's focus are untouched. Not checked on
      a device.
- [ ] The S24+ gets no slower. Unverified: not connected.
