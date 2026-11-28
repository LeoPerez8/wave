# #1556 Home's carousels recycle their cells and keep covers decoded

Ticket #1556, part of spec #1549. Branch `feat/1556-lighter-home-carousels`, based on
`feat/1549-weak-phone` at `e0a590ed3` (0.98.1-ti), merged with it at `2b0f86209` (#1552, #1553,
#1558).

**No emulator, Xiaomi or S24+ number is in this doc.** The emulator build failed on the PC (see
"Emulator run: not built" below), and no phone was connected for this run. #1550's traces of the
Xiaomi don't exist yet, so the order below comes from the code and the spec's log numbers. The
counts under "What a return to Home lays out" are worked out from the code and the layout, not
measured.

## The phone's numbers before (owners' logs, from the spec)

| Step                               | Xiaomi, before #1528 | Xiaomi, 0.98.1-ti | S24+, before (≤ 0.94) | S24+, 0.98.0-ti |
| ---------------------------------- | -------------------- | ----------------- | --------------------- | --------------- |
| Longest UI gap on a return to Home | 150–180 ms           | 416–516 ms        | 80 ms (max 225)       | 81 ms (max 138) |

Library, a lighter tree, didn't move between the two Xiaomi logs. The spec reads this as the cost
of showing Home again growing with Home's size since #1535's `thaw`: sections, cover carousels and
covers.

## What changed

- **Home's cover rows recycle.** `CoverRow recycled` is a horizontal Legend List (`recycleItems`)
  instead of a `ScrollView` whose `StagedSections` mounted every tile over the frames after the
  first. It mounts the tiles in the window plus Legend List's 250 dp draw distance, and a tile
  scrolled off becomes the one scrolling on (the same component given new props, so its native
  views are reused). Home's rows that use it: Recently played, the album and artist shelves
  (`HomeSections`), the playlist and community playlist rows (`HomeSection`), New releases and
  Upcoming shows. The row keeps its edge-to-edge margin, padding and gutter (Legend List reads
  `gap` from `contentContainerStyle`) and sizes its height to its tallest tile.
- **Covers stay decoded in memory.** `Artwork` and `ArtistImage` ask expo-image for `memory-disk`
  caching. Its default, `disk`, calls Glide's `skipMemoryCache(true)` (expo-image 58,
  `ExpoImageViewWrapper.kt`), so every tile mounted or recycled, and every cover re-attached on a
  tab shown again, decoded its file again. Glide already decodes at the view's size (its view
  target), and local covers are asked for at their drawn pixel size (`artworkUri(…, pixels)`).
  `content://` covers stay memory-only as before. Glide's memory cache is bounded by the device,
  so this holds a screen or two of covers, not every cover seen.
- **No cover flashes on recycle.** Each `Image` already sets `recyclingKey` to its URI, and the
  sharper-cover overlay is keyed by its address. Tile state that belonged to an item was checked:
  an online artist's photo already compares its artist name, and a release tile's busy flag now
  belongs to the release it was pressed on. New releases reports every release to Home's
  selection from the row rather than each tile, so Select All still takes releases off screen.

Left as they were: Discover mixes and the other mix rows (`PullRefreshRow`, a Reanimated scroll
view with its pull-to-refresh gesture and a crossfade per place), the Magic Queue carousel (paged,
one page a screen), and the skeleton row. They are short rows; whether they and the sections below
the fold must shrink too is for #1550's traces to say.

## What a return to Home lays out (worked out, not measured)

A tile is `COVER_ROW_TILE` = 152 dp wide, with a 16 dp gutter and a 24 dp margin, so a tile
starts every 168 dp. On a 393 dp-wide window, three tiles show (the third peeking in) and the
draw distance adds one, so a recycled row holds **about 4 tiles**, however long it is. Before, a
row held **every tile** once its staging was done: up to `HOME_COMMUNITY_PLAYLISTS` = 20 on the
community playlist row, and every played album, artist, playlist and release on the others. Each
tile is a card (pressable, cover, title and detail lines), each a handful of native views, and
with `thaw` (#1535) each of them is attached and laid out again when Home shows.

## Emulator run: not built

The x86_64 release build (`scripts/emulator-apk.sh`) of this branch failed on the PC (Windows),
28 November, on Windows' path limits, as #1558's did:

1. Under the worktree's path, CMake's configure of `react-native-worklets` and
   `react-native-screens`: object paths over CMake's 250 characters, then `ninja: error: mkdir`.
2. With a Gradle init script putting each module's CMake staging directory under `C:/cx`
   (`android.externalNativeBuild.cmake.buildStagingDirectory`), worktree untouched: object files
   embed the full source path, so `worklets` still passed 260 characters
   (`Filename longer than 260 characters`).
3. With pnpm's virtual store moved to `C:/v6` (`npm_config_virtual_store_dir`, a re-link of about
   a minute) every library built, but the app module's codegen for Reanimated has a relative
   object path of 284 characters by itself
   (`rnreanimated_autolinked_build/…/ComponentDescriptors.cpp.o`).

A build needs a checkout at a short path (a short worktree with its own install, #1483's notes), or
Windows long paths enabled for ninja. The worktree was set back to pnpm's default layout after.

The plan for the measurement, once built: one Gradle build of this branch, then its JS and the
base's JS repacked into that same APK (`~/.wave/repack-js.sh` pointed at it), so before and after
differ only in JS. On a seeded `wave-marquee` (`scripts/perf/seed.ts`; the seed has no covers, so
it shows the view count and layout, not decoding), five rounds of: Home shown, Library shown, back
to Home, each 5 s apart, reading the process's `Views:` from `dumpsys meminfo` at each, and the
return's frames from `dumpsys gfxinfo framestats` (longest frame, and the longest UI-thread part:
traversal plus draw).

## Criteria

| Criterion                                                                                                      | State                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home's carousels scroll, recycle and show the same covers as before, with no cover flashing on recycle         | Code: the same tiles, keys, styles and gutter; covers keep their `recyclingKey`; per-item tile state checked (above). **Unverified on a device**: no emulator or phone run.                                                                                                                                                                                                           |
| Home's native view count while hidden and on a return drops, measured                                          | **Unverified**: worked out above (about 4 tiles a row against every tile), not measured. The emulator build failed; the measurement plan is above.                                                                                                                                                                                                                                    |
| On the Xiaomi, the longest UI gap on a return to Home drops from ~430 ms (and below 150–180 ms); S24+ no worse | **Unverified**: no Xiaomi or S24+ run. Read it from the owners' next exported logs on the `ti` release that carries this: the longest UI gap on each return to Home.                                                                                                                                                                                                                  |
| A test or guard keeps Home's carousels from mounting every item again                                          | Done: `apps/mobile/src/perf/homeCarousels.test.ts`. It fails when a Home carousel uses a plain or `staged` `CoverRow` or a horizontal `ScrollView` of its own, when `CoverRow`'s recycled list isn't a horizontal `recycleItems` Legend List, when a release tile registers itself to the selection or keeps a busy flag of its own, and when a cover's image skips the memory cache. |
