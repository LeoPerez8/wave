# #1550 Traces on the weak reference phone

Ticket #1550, part of spec #1549. Branch `feat/1550-weak-phone-traces`, based on
`feat/1549-weak-phone`.

**Every number here is a Xiaomi result.** It comes from the Xiaomi 25118PC98G (Android 15,
"Phone effects: simple") running the installed `ti` release, Wave 0.98.1-ti (versionCode 9801,
`speed-profile`), with its owner's Library: 735 songs, 334 artists, 518 albums, 76 playlists. The
traces were taken on 28 November 2026 between 17:50 and 17:58. No emulator or S24+ number is in
this doc.

The traced-step table is in `results/1550-xiaomi-steps.txt`. The scripts that drove the steps and
read the traces are in `results/1550-tools/`. The `.pftrace` files (16 to 28 MB each) aren't in
the repo.

## How the steps were driven

MIUI refuses injected touches (`adb shell input` fails with `INJECT_EVENTS`) until the owner turns
on Developer options › USB debugging (Security settings). That toggle wasn't on, so no step was a
tap. Each step was a link to Wave's own route instead, sent as a VIEW intent. The router navigates
as it does for any `wave://` link (`library/systemPath.ts`), and nothing Wave holds changes:

```sh
am start -a android.intent.action.VIEW -d 'wave:///library' dev.leoperez.wave
```

The routes were `/` (Home), `/library`, `/playlists`, `/settings` and `/settings/appearance`, 3 s
apart. Three traces (x1 to x3) and the control trace hold 9 returns to Home (6 from Library, 3 from
Playlists), 6 switches to Library, 3 to Playlists, 3 pushes to Settings and 3 to Appearance. A control trace (c1)
sent links to the route already showing. Before each step the driver checked that Wave was in
front. No `deliverInputEvent` reached Wave in any trace, so no touch of the owner's got in. Each
window starts at Wave's `activityNewIntent`.

**What a link adds that a tap doesn't.** Delivering the intent pauses and resumes Wave's activity
(`performPause`, `activityNewIntent`, `performResume`, about 10 ms on the UI thread). On Home, a
link to Home itself, which navigates nowhere, then kept the JS thread busy for about 620 ms, and on
Library about 300 ms. That is Wave's own work on returning to the foreground. So the JS time of a
link step isn't the JS time of a tap, and the time before a step's first mount includes it. The
UI-thread and RenderThread work that follows the mount is the step's own: the controls drew no
frame over 2 ms.

The long-press menu needs a held finger, which no intent gives, so it wasn't traced (below).

## Return to Home: what takes the UI gap

This is the ~430 ms UI gap the 0.98.1 log shows. All 9 returns are the same: a single
`Choreographer#doFrame` of **477 to 656 ms** (median 527 ms, Xiaomi) holds the UI thread. The new
Home is drawn 754 to 906 ms after the link and 506 to 700 ms after its first mount.

| Part of that frame (Xiaomi, 9 returns)                                            | ms         |
| --------------------------------------------------------------------------------- | ---------- |
| `IntBufferBatchMountItem::mountInstructions::UPDATE_PROPS`, 14 to 22 instructions | 190 to 265 |
| `Record View#draw()`, re-recording Home's display lists                           | 245 to 341 |
| of which `ReactTextView.onDraw`, 343 text views each time                         | 109 to 122 |
| `syncAndDrawFrame` waiting on the RenderThread                                    | 24 to 40   |
| `UPDATE_LAYOUT` (layout)                                                          | 0 to 4     |

In the first 1.5 s the UI thread runs 525 to 633 ms and the RenderThread 98 to 121 ms.

- **The prop batch is the hidden tab coming back into the window.** By default (#1535) a hidden
  tab's `Screen` is detached (`enabled`, `activityState` 0) and `display: none`
  (`chrome/tabScreens.tsx`). Showing Home sends `activityState` 2 and `display: flex` in that
  small batch, and react-native-screens attaches Home's subtree to the window inside the prop
  setter. The UI thread is Running for the whole slice (190 of 190 ms, 239 of 257 ms), with no
  traced child and no lock wait. The trace has no Java sections inside the slice, so the attach
  is inferred from what the batch carries and from scaling. The same batch costs 40 to 54 ms when
  Library shows and 50 to 96 ms when Playlists shows. Wave held 13,401 live views
  (`dumpsys meminfo`).
- **The draw is every text view recorded again.** A view attached anew has no display list, so
  each return draws all 343 of Home's text views (`ReactTextView.onDraw` 343 times) and the rest
  of its tree.

The spec's suspects, for a return to Home:

| Suspect                             | Verdict on the Xiaomi                                                                                                                                       |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The hidden tabs' unfreezing (#1535) | **Confirmed, as re-attaching rather than unfreezing**: the attach in `UPDATE_PROPS` (190 to 265 ms) and the redraw that follows (245 to 341 ms) are the gap |
| Home's view count                   | **Confirmed** as what scales it: Home's batch costs 4 to 5 times Library's, 343 text views redrawn                                                          |
| Cover decoding on re-attach         | **Ruled out**: no `[ExpoImage] onResourceReady` or `decodeBitmap` in any return's first 1.5 s                                                               |
| Layout                              | **Ruled out**: `UPDATE_LAYOUT` 0 to 4 ms, `traversal` minus draw about 3 ms                                                                                 |
| The glass                           | **Minor in the gap** (the RenderThread wait is 24 to 40 ms), but see "Home afterwards"                                                                      |

**Home afterwards.** About 1.6 to 2.2 s after each return, Home draws a run of about 9 frames of
40 to 59 ms each. The UI thread sits in `syncAndDrawFrame`/`postAndWait` for the RenderThread,
which spends 48 ms a frame: `syncFrameState`/`prepareTree` 14 to 17 ms, plus three
`drawLayer [WaveGlassBackdrop]` offscreen layers of 945×157, 742×180 and 180×180 (the tab bar,
the mini player and the Search button) at 4.5 to 6 ms each. Those glass backdrop layers are drawn
although the phone uses simple effects. What animates in that run wasn't identified.

## Switch to Library, and to Playlists

- **To Library** (6): the longest frame was 84 to 110 ms (`UPDATE_PROPS` 40 to 54 ms, 22 to 40
  text views recorded), drawn 98 to 115 ms after the mount, and 1 to 5 frames were late. The
  UI thread ran 174 to 344 ms in 1.5 s.
- **To Playlists** (3): no single long frame (117 to 185 ms), but 11 to 13 late frames
  (525 to 677 ms in all). The tab appears to be built again: `createViewUnsafe` (a text input, `ExpoImage`
  views) and `[ExpoImage] onResourceReady` (26 to 40 ms) on the UI thread. The RenderThread ran
  347 to 441 ms in 1.5 s, the most of any step. With Home, Library and Playlists visited in turn,
  Playlists was probably not among the kept tabs (`TAB_SCREENS.retain`).

## Pushes: what holds the first frame

| Step (Xiaomi)             | Mount after the link | First frame drawn | Mount → first frame | Longest frame | Late frames in 1.5 s |
| ------------------------- | -------------------- | ----------------- | ------------------- | ------------- | -------------------- |
| Home › Settings (3)       | 385 to 650 ms        | 535 to 825 ms     | 138 to 184 ms       | 83 to 128 ms  | 12 to 14             |
| Settings › Appearance (3) | 520 to 981 ms        | 742 to 1,485 ms   | 215 to 504 ms       | 120 to 399 ms | 3 to 4               |

- **Before the mount, JS.** From the link to the screen's first mount, the JS thread runs
  without a break, and the UI thread gets the new screen's views in pieces
  (`MountItemDispatcher::premountViews`, 6 to 12 ms a frame from about +220 ms). Part of that JS
  time is the link's own (see above), so this trace can't say how long a tap's JS takes. #1555's
  and #1558's WaveTiming lines can.
- **Settings' first frame** is the mount (20 ms) and then one frame of 128 ms (x2) in which
  `Record View#draw()` takes 95 ms: Settings drawn for the first time. Its slide then runs at 30
  to 37 ms a frame for about 400 ms. Those frames are bound by the RenderThread: the UI thread
  waits 20 to 33 ms in `postAndWait`, and the RenderThread spends 33 ms a frame, half of it on
  `syncFrameState`/`prepareTree` (16 ms).
- **Appearance's first frame** is a 102 ms mount (`UPDATE_LAYOUT` 35 ms, `ReactTextView.onMeasure`
  and `Constructing StaticLayout` for its text) and then a 120 ms frame of `Record View#draw()`
  (102 ms). The first visit (x1) had a 399 ms frame, 155 ms of it `eglGetDisplay` and `open`: a
  GL context made on the UI thread on the first draw of something on that screen. Later visits
  didn't pay it.
- **Back to Home from Appearance** (3): 7 to 11 late frames and 427 to 728 ms of late frames in
  1.5 s, with no single long attach frame: no `UPDATE_PROPS` batch over 1 ms, so the pop doesn't
  re-attach Home the way a tab switch does.

## Long-press menu

**Not measured.** A long press needs a held finger, and MIUI refuses injected input without the
owner's toggle. With USB debugging (Security settings) on,
`node scripts/perf/perf.ts run --read-only --locale pt-BR --perfetto --scenario hold-song --song <name>`
records it (`docs/agents/weak-phone.md`).

## For the tickets these traces feed

- **#1557 (hidden tabs' mode):** the return to Home's gap is the attach in `UPDATE_PROPS` plus the
  full redraw it forces. A mode that leaves Home attached (`keep-layout`, or `attach`) should
  remove both. #1557's own comparison on the phone decides it.
- **#1556 (Home cheaper to show):** fewer mounted views is what shrinks both parts: the attach
  scales with Home's tree, and the redraw with its 343 text views. Covers weren't decoded again
  on a return, so decode-at-size and keeping covers across a hide won't show in this gap.
- **#1558 (push first frame):** Settings' and Appearance's first frames are their first draw,
  95 to 102 ms of `Record View#draw()`, plus Appearance's text measuring (35 ms `UPDATE_LAYOUT`).
  Settings' slide is RenderThread-bound at 33 ms a frame. Appearance's first visit also pays a
  155 ms GL context on the UI thread.
- **#1560 (long-press menu):** no trace. Its first frame wasn't measured.
- **Glass under simple effects:** three `WaveGlassBackdrop` offscreen layers are still drawn on
  every frame on the Xiaomi (about 15 ms of RenderThread a frame on Home).

## Not measured, and negative results

- The long-press menu (Xiaomi): above.
- JS-thread time per step from a touch: the link's own JS work (about 300 to 620 ms) is mixed in.
- What animates on Home 1.6 to 2.2 s after a return.
- The S24+ isn't connected. This ticket has no emulator numbers either.
- Wireless debugging turned itself off once during the session. The connect port changed, and the
  phone had to be paired again before the traces (`docs/agents/weak-phone.md`).
