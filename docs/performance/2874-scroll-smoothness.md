# #2874 How smooth scrolling is, in the speed summary

    scroll 12 (10 measured) lost median 2 ms/s p90 9 ms/s, 3 over 5 ms/s, longest gap 80 ms; scroll on /songs 8 lost median …

A scroll's number is the time it lost to late frames for each second its list moved, so short and long
scrolls compare, and so do 60, 90 and 120 Hz. A frame is late at over 1.5 display intervals, as in every
other line, and loses what passed beyond one interval. 5 ms/s is a proposed budget.

## How it is measured

1. Android tells a window once per frame that something in it scrolled (`OnScrollChangedListener`).
   `AndroidScrollRuns` listens to the activity's window, so no list, screen or prop changes, and native
   lists count too.
2. Each of those frames asks for the time of the next, through one callback object used over and over. When nothing
   moved, nothing asks: no frame callback, timer or thread runs.
3. 100 ms with nothing moving ends a run. Its five numbers go in an array for 256 runs.
4. JS notes when a finger began to scroll and on which screen, as it already counted it. It asks for
   the runs when it writes the summary, and Core joins the two (`scrollRuns.ts`).

A finger at rest has no next frame to time, so it loses nothing. There is no line per scroll.

## Against the version in #3147

Its measured CPU cost has these probable causes, read from its code, not profiled one by one:

| #3147                                                                     | Here                                            |
| ------------------------------------------------------------------------- | ----------------------------------------------- |
| A FrameMetrics listener, which wakes a second thread for every frame      | The frame's own time, on the UI thread          |
| A scroll listener on each list, which put boxed numbers in a shared queue | One listener on the window, numbers in an array |
| A delayed message removed and posted again on each frame                  | The next movement's time says if the run ended  |
| An `onMomentumScrollEnd` on every list, which turns on its native events  | No prop                                         |
| A view looked up and a native call for each drag                          | One number kept in JS                           |

## What it doesn't say

- **Blank rows.** A frame can be on time and show an empty row.
- **The GPU.** Only the UI thread's frames are timed, so one the RenderThread or the GPU finished late is unseen
  unless it holds the next one up.
- **Lists in a window of their own**, such as a dialog. Their scrolls count as unmeasured.
- **A scroll begun while the last one still glides.** It joins that one's run and counts as unmeasured.
- Movement with no finger (lyrics following the song) is left out. Within 3 s of a scroll it is counted as that scroll's.

A scroll that moved for under 100 ms is unmeasured too. A build without the native part says nothing of scrolls.

## Cost

`TransitionFrames.kt` now reads the display's rate once per transition and again only when a gap doesn't
fit it, where it read it on every frame. The scroll's own cost needs the A/B against `main` on the fast emulator
profile (#2874), which hasn't run. Don't merge before it shows no cost.
