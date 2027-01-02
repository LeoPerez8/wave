# #3449 The timing lines of transitions

Lines in the app log, tag `WaveTiming`, level information. Each is written after the motion it times,
and names a page by its kind alone (`artist`, `playlist`, `album`, `recap`, `other`).
`scripts/research/field_timing.py` reads them and prints their medians and p90.

## A page opened by a flight

    Flight to artist page: left all drawn 171 ms after the tap, landed 120 ms, last image loaded 150 ms, heard 170 ms, moving 180 ms

Every number counts from the tap's handler. A moment that never came, or wasn't told, is left out.

| Part                | When                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------- |
| `left all drawn`    | JS sent the flight off with every copy drawn. `left late`: at its time limit, without some      |
| `gave up`           | It couldn't leave, and the page opened without it                                               |
| `landed`            | The page laid out the flight's destination                                                      |
| `last image loaded` | Native code sent the load event of the last image to be heard, among those the flight left with |
| `heard`             | JS ran that event's listener                                                                    |
| `moving`            | The UI thread started the copies. Left out when the flight didn't arrive (Back turned it round) |

`last image loaded` to `left` is what a takeoff that doesn't wait for JS could save. It is the time expo-image's
event was made on the main thread, just after the decode: a busy main thread delays it. A mosaic has it
too, except when its covers were drawn already.

A page left before its flight could leave writes nothing.

## Back with a flight home

    Flight home from playlist page: covered 95 ms after it left, released 111 ms, moving 128 ms

From the commit that removes the page. `covered`: the copies lie over the page, on the UI thread.
`released`: JS calls `releasePage`. `moving`: the UI thread moves them on. `covered` to `moving` is the
round trip. `already covered` means nothing had to be covered first: the copies were moving by then, and
only the page waited for JS.

A Back with no flight home, or whose flight couldn't leave, writes nothing.

## A swipe to a Queue that isn't ready

    Cold Queue swipe: opened, lifted after 180 ms, heard 42 ms later

Nothing follows the finger on such a swipe. It is `opened`, `stayed` on the player, or `superseded` by
another turn or by Now Playing closing. The first number runs from the swipe's start on the UI thread to the
lift, the second from there to JS.

## A slow Queue, from the lift

    Slow Queue to Queue from Now Playing: response 320 ms, first frame 361 ms, … from the touch); …; from the finger's lift at +312 ms: response 8 ms, first frame 49 ms

JS doesn't hear the lift of a swipe, so its line counts from the touch and includes the finger's travel.
Those numbers, their budget and the speed summary stay as they were, to compare with older logs. The
last part gives the same milestones from the lift. A swipe is still written as slow by its time from the
touch.

## The clock

All of it is Android's monotonic clock, in ms since boot, so times from the two threads and from native
code subtract directly:

- JS: `performance.now()` is React Native's `HighResTimeStamp::now()`, the steady clock.
- The UI thread: react-native-worklets' `performance.now()` is the steady clock too, with the same origin.
- A native event: its `timeStamp` is `SystemClock.uptimeMillis()`, in whole milliseconds.
