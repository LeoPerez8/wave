# #3487 A list row's icons in one native view

Opening Songs made about 305 native views, 130 of them for 31 icons (#3390). With the rows' icons in
one view each, first draw on the emulator fell from 113 to 29 ms, and no pixel changed. A phone hasn't
been measured.

## The icons of rows

react-native-svg mounts a view for the icon, one for its group and one per path, and each icon paints
its own bitmap. The rows' icon (`rowIcon`) is one view, over a bitmap shared by every icon of its
drawing, size and colour.

| Where                                | Icon (dp)                                     | Colours                       | How many                | Views before |
| ------------------------------------ | --------------------------------------------- | ----------------------------- | ----------------------- | -----------: |
| Song row                             | downloaded 14, star 14                        | accent, highlight, disabled   | up to one of each a row |       3 each |
| Song row, file missing               | file off 18                                   | tertiary                      | one a row               |            4 |
| Lead row without a cover             | cloud 30, or the placeholder; the marks above | secondary                     | one a list              |            5 |
| Cover placeholder                    | music, a quarter of the cover                 | tertiary                      | one a cover without art |            6 |
| Artist without a letter              | person, a third of the image                  | secondary                     | rare                    |          3–4 |
| Selection, rows and tiles            | circle 24, checked circle 24                  | tertiary or secondary, accent | one a row               |            3 |
| Playlist row and tile                | pin 13, people 13                             | accent, secondary             | up to one of each       |         5, 3 |
| Playlist row, arranging and a song's | grip 20                                       | secondary                     | one a row               |            3 |
| Playlists list                       | dots 24                                       | the button's                  | one a row               |           3+ |
| Add to Playlist                      | check 20                                      | secondary                     | one a marked row        |            3 |
| Song tile (Home and shelves)         | play, half its disc                           | foreground                    | one a tile              |            3 |
| Queue, Up Next                       | close 20, handle 20                           | the button's, secondary       | one of each a row       |        4, 3+ |
| Playlist recommendations             | plus 24, close 24                             | the button's, disabled        | one of each a row       |            4 |
| Recent searches                      | search 20, close 24                           | secondary                     | one of each a row       |        3+, 4 |
| Lyrics results                       | filled play 12                                | the button's, disabled        | one a timed row         |            3 |
| Genre rows                           | chevron 20, turning in its wrapper            | accent                        | one a family            |            3 |

Each is one view now. Movement, fades and the accessibility label belong to the wrapper or the row's
button, which didn't change. Icons have no label of their own, don't grow with the font and don't
mirror, before and after.

Left alone: the Library page's entries (six, with a path view of their own), the icon behind a swipe
(made on the first touch), menus, Settings, Stats, party, headers and the tab bar. They aren't
repeated by a list's rows.

What a row mounts in the desktop test, where react-native-svg's parts are counted as one element each:

| Row                                            | Icon views before | Now | Elements before | Now |
| ---------------------------------------------- | ----------------: | --: | --------------: | --: |
| Playlist's song row: downloaded, star and grip |                 9 |   3 |              31 |  28 |
| Playlist row with its grip                     |                 3 |   1 |              17 |  16 |

## Why this one

| Option                                         | Views an icon | Why not                                                                                                     |
| ---------------------------------------------- | ------------: | ----------------------------------------------------------------------------------------------------------- |
| **Native view over shared bitmaps** (chosen)   |             1 | One small view class. Paths come from Tabler at run time, so no asset and no second copy of a drawing       |
| A tinted image per size and density            |             1 | The Redmi draws at 2.75×, which has no density bucket: Android would rescale the image and its edges change |
| A shared vector drawable                       |             1 | Android's path parser rounds arcs its own way, and every icon would exist twice                             |
| The same paths straight on the screen's canvas |             1 | The GPU's antialiasing isn't the bitmap's that react-native-svg draws                                       |
| A cache in front of react-native-svg           |    3 and more | Saves the painting and keeps the views and their JS                                                         |
| One patch for every Tabler icon                |             1 | Changes every screen at once, and the lockfile with it                                                      |

The bitmap is painted by react-native-svg's own parser and view box, from a class in its package. Any
other version of it stops Gradle before an APK exists, with the steps to take (`wave-native`'s
`build.gradle`); a changed signature then fails Kotlin's compilation, and changed drawing fails
`IconPainterTest` in the gate.

The cache, whose keys are the paths, stroke, colour, size in pixels and density:

- holds 2 MB at most, and a 14 dp mark at 2.75× takes 6 KB. It ignores memory warnings: emptying it would
  free little, since a view on screen holds its bitmap anyway, and cost a repaint;
- takes a new colour or density as a new key, and the old one leaves as the least used. The font scale
  isn't in the key, because icons don't follow it;
- is read from `onDraw`, on the main thread alone, so no look is painted twice at once. A look is painted
  once, and again only if 2 MB of others pushed it out.

A binary without the view keeps Tabler's icons, so an update over the air changes nothing there.

## Pixels

The tolerance is 0: one step of one channel in one pixel is a failure. It was set before comparing.

`IconPainterTest` mounts react-native-svg's real views under Robolectric's native graphics and compares
them with the new bitmap: five icons, seven sizes (12 to 30 dp), four colours (one translucent), at
2.75×, 3× and 3.5×. It passes on a desktop, and a stroke 1% wider fails it.

The screen check shows every icon, size and colour token above, old on the left and new on the right, at
440 and 480 dpi, light and dark. On 2 January 2027 it passed on the emulator: 8 screens, 374,372 drawn
pixels, 0 off, and the same again at font scale 2. Songs itself, base against this branch, had 0 pixels
off below the status bar (440 dpi, dark). To repeat it:

1. Build this branch with `EXPO_PUBLIC_WAVE_PERF=1` and `scripts/emulator-apk.sh <serial>`.
2. Take the emulator's turn with `scratch` (`docs/agents/emulator-checks.md` › Device), install, open
   Wave once, answer what it asks, and leave its theme following the system.
3. `node scripts/perf/rowIcons.ts <serial> <new directory>` prints each page's pixels off and ends with
   PASS or FAIL. It puts the density and the night mode back.

Not checked on a screen: a custom accent, and what a still can't show: a download ending and a star appearing in Songs, selection's
checks, a pin in Playlists, and a genre family's chevron.

## Views in Songs

Counted from the window's view tree, Songs at rest with 19 rows mounted:

|                        | Base | Now |
| ---------------------- | ---: | --: |
| The rows' 57 icons     |  228 |  57 |
| The screen's other 7   |   31 |  31 |
| The whole Songs screen |  575 | 404 |
| The whole window       |  890 | 709 |

The other seven are the header's, Find's, Sort's, Play's and Shuffle's, each there once. So of the 31
icons of #3390's opening about 24 are covered, and its 130 views become about 55. That is worked out from
this count, not counted in the opening itself.

## The A/B

2 January 2027, emulator, fast profile, 280 songs, Find pinned, dark. Three JS bundles on one native
build: the merge base c451b5b2e, this branch at a2fee57af, and the base again as the control. Ten openings
of Songs a launch, each with one fling; 4 launches a side, 2 a side for the control. The rules were written
before the data. One opening of 120 was discarded, from the PC's load record alone.

The seed favours the change: every song has a star, a download mark and no cover, so a row has 12 icon views.
A row with a cover has 6, and one without a star 3.

Medians, in ms:

| Metric                                  | Base | This branch | Change |       p | Control's change |
| --------------------------------------- | ---: | ----------: | -----: | ------: | ---------------: |
| First draw (primary)                    |  113 |          29 |    −84 | < 0.001 |     +62 (p 0.23) |
| Lift to first frame with rows (primary) |  296 |         234 |    −62 | < 0.001 |     −50 (p 0.42) |
| Same, by the frame that draws the rows  |  435 |         289 |   −146 | < 0.001 |     +35 (p 0.26) |

- **First draw is faster.** Every launch of this branch (15 to 34 ms) is below every launch of the base,
  control included (64 to 153 ms). The base is in two groups, near 65 and near 145 ms, which is why the
  control moves so much; as a percentage its change is as large as this one's.
- **The second primary passes the rule, but not firmly.** Without the base's slowest launch it is −26 ms,
  less than the control's. Its definition was also wrong: it took the frame that mounts the rows, and in 54 of 79 openings the next frame is the one that draws them. The third line corrects that. It was added after
  seeing the data, so it supports the result and doesn't prove it.
- The fling had 15% of its frames late on the base and 11% here in the second block, and 12% on both sides of
  the control. In the first block it was 45% against 12%, mostly from one base launch that was slow throughout (69%).
- Memory after a launch: PSS 444 to 461 MB against 468 to 499, native heap 204 to 211 against 225 to 245.

The suspicion in #3390 holds on this emulator and seed: the icons were most of that first draw.
