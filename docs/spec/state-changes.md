# State changes

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections. The rules every
change follows are Visible state changes in [touch-and-motion.md](touch-and-motion.md).

## Shared controls and rows (#3307)

- Text, icons and colours that change trade places in a
  fade, and a button eases to its new label's width. A mark that comes and goes (a check, a pin, a
  dot) opens and closes its own space. Counts that keep ticking fade once and then change plainly,
  so a number stays readable while it runs. A bar glides forward and goes back at once, since going
  back means a new run. A new theme never sets off these fades.
- A swap never shows a gap, a double or a first look (#3358). New content is out of sight from the
  commit that brings it, mounts once and stays as it lands. Pictures cover: the old one holds whole
  under the new one, so the ground never shows through. Words and glyphs of another shape hand over,
  the old ones almost gone as the new ones come. The same words in another ink, and a star that
  fills, change on what is already there.
- Genius's highlights reach lyrics on screen in one fade, behind words that are not drawn again. A
  line out of sight just has them.
- A recycled row shows its next item's state at once, and what a screen first draws is simply there.
  A row that isn't changing costs no more to mount than one with no motion.
- Covers: a downloaded picture fades in as it loads. One kept on the phone is drawn from the first
  frame, because a fade there would make every scroll flicker. A picture found later for something
  already on screen fades over its placeholder, and a playlist's next mosaic fades over the last.
- A setting's slider stays under the finger during a drag, and slides to a tapped, spoken or reset
  step. Rows step aside for a dragged one, which settles into its place before the order is saved.
  No other row can be picked up while it settles.

## Songs, their menu and playlists (#3311)

- **Held song.** Holding a song sends its cover, title and artist to the head of the menu as the card
  rises, and closing the card without choosing sends them home from wherever it was dragged. The menu
  never waits for them: its entries answer from the first frame. Choosing an entry ends the trip on
  the spot, since the entry may open another screen. A song scrolled out of its row, a dimmed one and
  Remove animations get the plain card.
- **Into a playlist.** The song is added on the tap, and the motion only shows it: the cover drops into
  the chosen playlist's mosaic, its count steps up and the card closes. Another tap anywhere closes the
  card at once and never adds the song twice. The card closes straight away for several songs, a song
  already there, an add that failed, and a cover not loaded in time.
- **Selection.** Check circles open from the held row outwards and close back towards it, over the few
  rows nearest, so a long screen isn't waited for. The mini player's glass becomes the bar of actions,
  which arrive one after another; with no song loaded the bar fades in. Leaving halfway runs the same
  motion back from where it was.
- **A song list's new order (#3330).** Choosing another order in Songs, a genre, Favorites or a
  playlist walks the rows in sight to their new places. When fewer than a third stay in sight, as in a
  long list, the old rows go down together and the first ones of the new order come in from above.
  - The owner's condition is that it costs nothing to the list: only rows in sight move, however many
    songs there are, the list sorts at once under them, and scrolling is never held. A finger that
    scrolls takes the leaving rows away.
  - Another order halfway starts from where each row is. An order that comes by itself, as release
    dates arrive, only fades in, and so does one with headings among the songs.
- **Rows in and out.** Find, a song removed and a few songs added slide the rows that stay; new ones fade in. More
  songs at once, as a scan or a sync brings, are another list and change at once.
- **The sort card's highlight (#3338).** One highlight slides to the choice touched, and the words
  change colour exactly where it passes. A finger can go on over the choices, with a tick for each. The
  list sorts once, as the finger lifts; lifted away from the card, nothing is sorted. A choice with a
  row of its own (Custom) keeps its check. A card long enough to scroll slides sideways only.
- A song that becomes unavailable changes its text's tone gradually and its cover at once: fading the
  cover would cost every row of every list an animated value.

## Now Playing, party requests and sharing (#3309)

The cover, title and artist are the song, so a screen that shows the same song receives them instead
of drawing them again. A right-to-left or two-line title fades instead, since a copy travels by its
left edge.

- **Player to Lyrics.** The three fly to Lyrics' header and back, and the verses rise after them.
- **Player to Queue.** A finger turns these pages, so the player's own cover moves with the pages'
  position. A copy drawn from the app's code would trail the finger.
  - Only the cover travels, whole over both pages (#3358). The words would cross it and the Queue's
    rows, text over text: the player's fade out early where they are, with the star, the chevron and
    the album, and the header's fade in where they stay once the cover has passed.
  - With a party's code over the cover nothing travels or fades: each page slides with its own.
- **Player to Share Song.** The three land on the card, the Story grows from behind the cover and the
  destinations rise one after another. Close gives them back, unless the song changed: then the
  sheet fades. Sharing any other song, or from another screen, fades too. From a menu the cover
  doesn't wait for the menu to go down, because a tap acts at once.
- **Player to its album.** From the album's name in the player, the cover shrinks into the album
  page's cover, the name becomes the title and the song drops into its row, while the player closes
  into the mini player with the same cover. The page comes with the rows the screen has room for,
  and what is still being read shows once the flight has landed: nothing renders on the way (#3358).
  - A song further down the list has its name go to the edge and fade there. The page never scrolls
    to it.
  - Everything leaves from where the closing player has it when the page is ready, not from where it
    rested at the tap. Back halfway sends it down to the mini player, and opening the player halfway
    takes it back there. Scrolling the page ends the flight.
  - A line flies only where the page shows the same words: an album's artist can differ from the
    song's.
- **An accepted party request** goes down to its song's row and turns into it on the way. A place out
  of sight takes it to the edge of the list, where it fades. Scrolling or dragging ends the flight
  and shows the row. One accepted by a swipe has already left sideways, so its song fades in.
- **A guest's request is a paper plane.** On the guest page, Request folds into a small plane that
  waits beside Waiting. When the host accepts, it flies to Your requests and the row shows its place
  in the queue. Each request has its own plane.
  - It folds at the tap, before the phone answers. A refused, expired or undelivered request unfolds
    into the button again, with no alarm: the bar and the message already say why.
  - An answer from while the page was in the background or offline is just there, and so is one for a
    row out of sight.
  - The plane is never the only sign: the state stays in words, and a screen reader hears the answer.
- An image being shared never holds a change half way: colours and copies land before it's drawn.
- A destination that can say why it's disabled keeps that line's room, so the answer moves nothing.

## The cover over a crossfade (#3340)

- **The cover turns on the beat.** When a song ends on its own with Crossfade or Smart Crossfade on, the
  player's cover gathers at the edge, creeps in on each beat and crosses the rest to end on one. The owner
  wants it always the same 2 s, so with little or no overlap it goes on over the new song's first moments.
  - It lands inside them, on the beat nearest the study's: usually 1 to 1.8 s in.
  - The beat is Smart Crossfade's own measurement. Without one, as with seconds chosen by hand, it keeps
    the study's pace.
  - With both off, and in any change made by hand, the cover keeps its ordinary change.
- Pausing holds it; a skip or a seek ends it quickly from there. The cover answers touches throughout.
- With Remove animations the covers still fade over the overlap, 2 s at most, because the sound changes
  gradually too.

## Mini player, tab bar, toasts and menus (#3310)

- The mini player's title and artist fade to the next song's when it changes by itself or from a
  button. A skip swipe already carries them, so they don't fade as well.
- With nothing left to play, the mini player sinks away with its last song, and a song that starts
  meanwhile raises it from where it is. Lists keep the room under their last row until the next
  screen: taking it back at once would jump whoever is reading the end of one.
- A newer toast comes in while the one it replaces fades away where it was. Only the newer one can
  be tapped.
- A menu row waiting for its read lights up in place as it settles, and its label fades if it settles
  to another action. A row that acts with the menu open (Shuffle, Repeat) fades its label too.
- After the tab bar is edited, its tabs slide to their new places and Search's pill fades. The pills
  themselves take their new size at once, because glass resized on every frame blurs again each time.
- On the tab card, one spinner runs through the check and the download. The version line fades as it
  changes, and the card eases to its height.
- In Recognize, Download, Cancel and Try Again are one row that changes in place, and the rows close
  up once it goes.

## The Queue (#3328)

- **The next song rises to the top.** The first row of Up Next lifts out and becomes the Queue's
  header, over the song leaving it, and the rows under it move up a place. It goes the same way when
  a song ends, is skipped, or that row is tapped. A jump further down, a step back and a list
  scrolled away from that row change the header as before, since nothing in sight became it.
- **A removed song's cover waits in the toast**, beside Undo, so what Undo brings back is in sight.
  Undo opens the row in its place and sends the cover home. Several at once are a stack of three,
  the first on top. A row out of sight takes its cover over the edge on its side.
  - Clear on Up Next keeps its plain toast: it empties the list, and three covers would say three songs.
- The queue changes at once and the motion follows it. Another skip or removal takes over from where
  the last one is, and scrolling the list shows its rows as they are.

## A held lyric (#3329)

- Holding a line with a Genius note lifts its words out of the lyrics to become the card's title, and
  the card opens around them. A note on several lines gathers them all. A line with several notes
  goes alone, since each note has its own fragment, quoted on the card.
- Closing sends the words back to their gap. The lyrics follow the song meanwhile, so they land where
  the line is by then, and the lyrics hold still only while they land. A line out of sight by then,
  or another song's lyrics, takes nothing back.
- Words travel above the growing card, never inside it, so none is cut. A card opened from More
  insights or by a screen reader has no line to lift and fades in.

## Held skip and the lyrics' edges (#3337)

- **Skip comet.** Each jump of a held Next or Previous lights a mark round the button and a trail runs
  to it. A full turn is one minute, and Previous turns the other way. The seconds stay above the
  button, since the finger hides part of the ring. With Remove animations the marks light with no trail.
- **Soft edges.** Lyrics lose strength near the header and the progress bar and stay sharp between
  them. It is a gradient, not a blur, which would be worked out again on every frame of a scroll. The
  sung line is never dimmed: a fade shrinks as that line nears it. The first line shows whole until
  the lyrics are scrolled.

## The opening (#3325)

- When Wave opens with a queue, the splash logo's two lines go down over Home, join, straighten and
  thicken into the mini player. Home is clear in the first 40% of the motion, sooner than with the
  fade, and takes touches throughout. The motion runs without JS, which is busiest then.
- The saved queue comes back later than Home shows. So Home keeps the mini player's place from its
  first frame, empty and untouchable, and the song fades in when it loads. A queue that doesn't come
  back lets the empty pill sink.
- The splash's fade stays whenever the logo has nowhere to land: nothing queued, Remove animations,
  a link, share or shortcut that opened Wave, another screen or Now Playing over Home, a mini player
  not laid out yet, or a splash and a Home that differ in light and dark. The first opening after the
  update that brings this also fades: no session has noted a queue yet.
- Another screen that comes over Home on the way takes the lines away in 120 ms.
- On Android 12 the splash can't follow the theme, so the lines leave in the shipped colours and take
  the pill's on the way. From Android 13 they leave in the icon's.
