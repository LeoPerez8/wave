# #1603 A tile or row starts building its screen when the finger rests on it

Not measured on a device. By the owner's decision of 30 November (emulator measurement per
family, not per ticket), the weak emulator session for this ticket was dequeued before it got a
slot. Every number criterion is **unverified** until the family session of
`feat/1599-navigation-from-lift` runs, and the Xiaomi criterion needs the `ti` release after
landing.

## What changed

- `Press` takes `onIntent` (`apps/mobile/src/motion/restIntent.ts`). It is called once the finger
  has stayed within 8 dp of where it went down for 40 ms (Core's `PREFETCH_ON_REST`,
  `restingStill`). What it returns runs if a scroll then takes the touch. A lift before 40 ms
  starts nothing: the tap's push follows anyway.
- Album and playlist tiles and rows call `prefetchAlbum` / `prefetchPlaylist`
  (`library/routes.ts`) there: on Home (Most played albums, the Playlists section, Recently
  played) and in Library (the album grid, the playlist list). Each sets the row the screen reads
  as it mounts, then calls `router.prefetch(href)`, a `PRELOAD` that expo-router applies in a
  transition.
- `lib/timingRouter.ts` runs every push and tab navigate through `navigateAdopting`
  (`lib/prefetchOnRest.ts`), which follows Core's keeper (`createPrefetchKeeper`):
  - a push to the kept href adopts it. If the build hasn't committed yet (no `routePreloaded`
    event), the push waits for the commit, up to 400 ms. An urgent push would throw away the
    transition's render and build the screen again;
  - any other navigation drops the kept screen first. A stack without `getId` would otherwise
    adopt a screen built for another item of the same route, with its `useState` from that item;
  - a scroll that takes the touch, or 4 s without a tap, drops it. Dropping sends `REMOVE_ROUTES` to
    the stack that preloaded it (Core's `prefetchedDrop`, which refuses when an open screen under
    the top has the same route name).
- A screen built ahead isn't focused, so whatever it does "on open" must wait for sight. The
  collaborative playlist's seen mark (`useCollaborativePage`) now waits for `sight.visible()`.
  Otherwise a rest followed by a scroll would clear the playlist's changed dot.

## Expected gain

From Home, `/library/album/<id>` preloads the root stack's `library` route (Library screens are
pushed over the tabs), so no frozen hidden tab is in the way. On a tap held `h` ms, the build
starts `h - 40` ms before the lift. The Xiaomi's holds are 60–130 ms (#1599), so 20–90 ms of a
150–400 ms build happen before the lift. A quick tap (held under 40 ms) behaves as before, apart
from one `setTimeout` per touch start on tiles that have `onIntent`.

## What the family session should look at

- **Scripted taps don't rest.** `adb shell input tap` holds about 1 ms, so nothing is prefetched.
  Hold with `adb shell input swipe X Y X Y 120` (a 120 ms hold in place).
- **Steps:** from Home, open a Library playlist tile and a Most played album tile, 6 times each
  with a 120 ms hold, Back after each. Then 4 quick taps as a control, which should equal the build
  before.
- **Log lines:**
  - the #1600 timing line `Slow push to /library/playlist/<id> …` and `… /library/album/<id> …`:
    `dispatch`, `first frame` and `settled` from the lift, and the `renders over 30 ms` offsets.
    Compare 0.93.0 counted from the touch, minus the 120 ms hold;
  - `WavePrefetch` lines: `Push to <href> adopted its built screen N ms after its build began`,
    `… waits for its build`, `… stopped waiting for its build` (the 400 ms cap was hit),
    `Dropped <href>: not opened`.
- **Ready scripts** in `C:/w/1577-1603-out/`:
  - `session.sh` (boot `wave-marquee` on port 5650, install, seed, then `measure.sh` for `after`,
    `before` and `v0930`);
  - `measure.sh` (restore the seed, set the weak verdict, find tiles by content-desc with
    `tile.py`, held and quick taps, copy `wave.log`);
  - `install.sh`, `seed.sh`;
  - repacks in `after/wave.apk` (22d422907) and `before/wave.apk` (c1a429b3d, the integration
    branch before this ticket), built with `EXPO_PUBLIC_WAVE_PERF=1`.

  Run it as `bash ~/.wave/weak-slot-fifo.sh 5650 timeout 3600 bash C:/w/1577-1603-out/session.sh`.
  Summarise with `python -I C:/w/1577-1600-out/routes.py runs/*/wave.log`.

- **Risks to check:** memory while a screen is kept (one screen, up to 4 s); the second
  `MiniPlayer` and `UpdatePill` that a preloaded `library` layout mounts; and whether a push
  that waits for its build is ever slower than the build before (look for `stopped waiting`).
