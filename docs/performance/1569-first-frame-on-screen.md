# #1569 A navigation's first frame, timed to the screen

Ticket #1569, part of spec #1568. Branch `feat/1569-native-first-frame`, based on
`feat/1568-weak-tab-switch`.

**Every number here is an emulator result.** It comes from the weak emulator profile (#1559):
`wave-marquee, weak profile: 2 cores on 2 host CPUs, GPU swiftshader_indirect, 4096 MB`
(`emulator-5560`), running x86_64 release builds of this branch made with
`scripts/emulator-apk.sh`'s steps, with the seeded reference Library, offline, "Phone effects: full
(not measured yet)" and hidden tabs `detach,display-none,thaw`. No Xiaomi number is in this doc:
the Xiaomi criterion stays unverified until the phone runs a `ti` release with this change.

## What changed

- **Native frame observer.** `wave-native`'s `AndroidFirstFrames` attaches a FrameMetrics listener
  to the activity's window when a navigation starts, and detaches once nothing waits for it. Each
  frame gives when the UI thread began it (intended vsync plus the unknown delay) and when it
  finished drawing (intended vsync plus the total duration), on `System.nanoTime`'s clock, which
  JS's `performance.now()` shares. `FirstFrames` (pure Kotlin, `FirstFramesTest`) answers each step
  with the first frame begun after its commit, or with nothing after 2 s.
- **The commit's time.** JS stamps the step's first commit that shows a tab (`TabShown` in
  `tabScreens.tsx`), a screen (`useScreenContent`) or a route (`FollowCurrentRoute`), in an
  insertion effect. Native counts from the first mount Fabric scheduled after that stamp
  (`UIManagerListener.didScheduleMountItems`, on the JS thread in Fabric's push model, the default
  in RN 0.88).
- **The log.** A slow tap's, slow screen's and long-press menu's line say
  `first frame 822 ms on screen (JS 358 ms)`: the frame on screen first, JS's
  `requestAnimationFrame` after the commit second. A frame Android didn't report leaves JS's
  number alone, written as before. The speed summary gives `first frame` (the frame on screen) and
  then `JS first frame`. Settling doesn't wait for the frame on screen; the step's record does, for
  up to 2 s.
- **Every slow render.** A navigation's line ends with each `useRenderCost` span over 30 ms in its
  window (Core's `SLOW_RENDER_MS`), in start order, with its offset from the touch:
  `renders over 30 ms: (tabs) 57 ms at +185 ms, tab:index 56 ms at +186 ms, HomeScreen …`.
- **Budgets and the emulator check.** `TIMING_BUDGETS` judge the frame on screen. The emulator
  check (`scripts/perf/emulatorCheck.ts`) reads the summary's first-frame p90, now the frame on
  screen, and reports the JS p90 beside it (`jsP90Ms`). The budget values didn't change.

## The log against Perfetto

`results/1569-tools/drive.sh` records one Perfetto trace while taps alternate Library and Home,
and marks each tap with the device's clock. `compare.py` pairs each `Slow tab` line with its tap.
The trace's first frame is the first UI frame that drew the tab's own text views (175 to 236 on
Home, 14 to 26 on Library), by its RenderThread frame's end, counted from the tap's first
`deliverInputEvent`. The full tables are in `results/1569-emulator-steps.txt`.

| Build                                                              | Returns to Home within one frame of the trace | Log minus trace, Home |
| ------------------------------------------------------------------ | --------------------------------------------- | --------------------- |
| JS `requestAnimationFrame`, as before this ticket (e6's JS column) | 0 of 9                                        | −244 to −1,157 ms     |
| Frame matched by its end after the layout effect (e2)              | 0 of 5                                        | −249 to −917 ms       |
| Frame begun after an insertion-effect stamp (e5)                   | 5 of 7                                        | 2 one frame late      |
| Counted from Fabric's scheduled mount (e6, this branch)            | **9 of 9**                                    | +1 to +4 ms under 1 s |

On e6, the five returns to Home under 1 s match to 1 to 4 ms; the four over 1 s match within the
log's 0.1 s rounding (1.1 s against 1,051 ms, 1.0 s against 987, 1.3 s against 1,274; 939 against
937). The frame on screen there had a median of 822 ms; JS's frame, 358 ms.

Library on e6: 5 of 9 switches match within 9 ms, and 4 come out one frame late (45 to 114 ms,
the next frame). Not explained yet: a frame that drew Library's text began before the mount Fabric
scheduled after the step's first stamp.

**Why two earlier matches failed.** With the tabs' animation running, a frame is always in flight.
Matching the first frame that _ended_ after the commit's layout effect picked that frame, which
began before the commit and couldn't draw it (on one return to Home, 253 ms against the commit's
475). Matching the first frame _begun_ after an insertion-effect stamp fixed most, but a tab can
show in a commit before the route's (two Home returns one frame late), and a tab switch's mutation
phase can outlast a frame, so a frame begun between the stamp and React handing the tree over
answered one frame early. Counting from Fabric's scheduled mount, after the step's first stamp,
fixed both.

## Limits

- These are emulator frames: SwiftShader draws on the CPU, so the emulator's frames are longer
  than the Xiaomi's and its JS faster (#1559).
- The commit's mount is taken from Fabric's push model. A commit Fabric mounts on the UI thread
  (a synchronous render) isn't counted; its step counts from JS's stamp.
- A long-press menu and Now Playing's surfaces have no insertion-effect stamp: they count from the
  layout effect, so a frame begun meanwhile can make them one frame late.
