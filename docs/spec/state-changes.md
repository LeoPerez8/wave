# State changes

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections. The rules every
change follows are Visible state changes in [touch-and-motion.md](touch-and-motion.md).

## Shared controls and rows (#3307)

- Text, icons and colours that change trade places in a
  fade, and a button eases to its new label's width. A mark that comes and goes (a check, a pin, a
  dot) opens and closes its own space. Counts that keep ticking fade once and then change plainly,
  so a number stays readable while it runs. A bar glides forward and goes back at once, since going
  back means a new run. A new theme never sets off these fades.
- A recycled row shows its next item's state at once, and what a screen first draws is simply there.
  A row that isn't changing costs no more to mount than one with no motion.
- Covers: a downloaded picture fades in as it loads. One kept on the phone is drawn from the first
  frame, because a fade there would make every scroll flicker. A picture found later for something
  already on screen fades over its placeholder, and a playlist's next mosaic fades over the last.
- A setting's slider stays under the finger during a drag, and slides to a tapped, spoken or reset
  step. Rows step aside for a dragged one, which settles into its place before the order is saved.
  No other row can be picked up while it settles.

## Theme, history and Stats changes (#3246)

- Choosing a theme colour starts a radial reveal at the selected swatch. The new theme reaches the app's surfaces and controls; artwork keeps its original colours. Swatch marks change with a short crossfade.
- A Look moving between Applied, Changed and Published changes its state mark and label in place. Conditional YouTube Music settings open and close with their contents and surrounding rows easing into the available space; the switch and account actions respond immediately.
- Listening History keeps its rows in one continuous list across midnight. The date heading that follows the visible day changes in place, and moving to another date keeps the list attached to its chosen day while the visible month label changes in place.
- When Stats changes period, keep rank numbers at their positions. Entries present in both periods move to their new ranks; newcomers fade in and departures fade out. Keep the ranking's existing tie order and chart. Discovery rankings follow the same movement when their tabs or expansion change.
- Discovery expansion and collapse ease the list height and move visible rows into place. Discovery charts and Habits and Taste summaries arriving after a read fade into the space already reserved for them. Preserve focus, reading position and the entry under the finger through each change.

## DJ and smart playlists (#3315)

- **Similar artists come out from behind the one tapped.** The owner's own idea, so each suggestion
  shows whose it is. The tap rings the artist and opens the places at once. Up to three circles then
  leave from behind that portrait, one after the other, slide to their places and show their names,
  while the rest of the grid slides to make room.
  - Late ones come out when they arrive, from the same artist, into the places held for them. While
    the grid is being scrolled or still gliding they wait for it to stop, because places nobody fills
    close up and would move the grid under the finger.
  - They leave once. Unselecting an artist keeps the ones it brought, so nothing slides back, and a
    grid drawn again (from Jam, or DJ reopened) shows them in place. A tap on one still on its way
    selects it and opens its own from behind it.
  - An artist added from the search has no place on screen before it's added, so its similar artists
    fade in.
- DJ's header and bottom bar fade as the search opens and closes. Search's button closes its space in
  Jam. Play fades between its disabled, ready and starting looks, and its count opens beside it.
- Results that stay as the search is typed slide to their new places.
- A smart playlist's old list dims while new rules are worked out and brightens as the new one takes
  its place. A first answer fades in.
- In the rules editor, rules, groups and the second year open and close their own space. Filtering a
  rule's values slides the ones that stay; scrolling them never animates.

## Now Playing, party requests and sharing (#3309)

The cover, title and artist are the song, so a screen that shows the same song receives them instead
of drawing them again. A right-to-left or two-line title fades instead, since a copy travels by its
left edge.

- **Player to Lyrics.** The three fly to Lyrics' header and back, and the verses rise after them.
- **Player to Queue.** A finger turns these pages, so the player's own parts move with the pages'
  position. A copy drawn from the app's code would trail the finger.
- **Player to Share Song.** The three land on the card, the Story grows from behind the cover and the
  destinations rise one after another. Close gives them back, unless the song changed: then the
  sheet fades. Sharing any other song, or from another screen, fades too. From a menu the cover
  doesn't wait for the menu to go down, because a tap acts at once.
- **An accepted party request** goes down to its song's row and turns into it on the way. A place out
  of sight takes it to the edge of the list, where it fades. Scrolling or dragging ends the flight
  and shows the row. One accepted by a swipe has already left sideways, so its song fades in.
- An image being shared never holds a change half way: colours and copies land before it's drawn.
- A destination that can say why it's disabled keeps that line's room, so the answer moves nothing.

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

## Appearance, Looks and Downloads (#3316)

- **A Look.** The tapped card grows until it is the whole app, already in the Look's colours: its
  picture gives way to the app inside it on the way. Cancel takes the app back into the card where
  it is by then, and a tap or Cancel during either turns it round from where it is. Trying another
  Look grows from its own card.
  - It is one still picture of the old colours over the live app, as the theme colour's reveal is,
    so the app is never drawn twice in full. The app inside the card shows at its own size.
  - With the card out of sight (scrolled away, another page, Now Playing over it), and for Apply from
    a menu, the colours spread from the finger instead. Apply on the bar changes no colour, so
    nothing moves.
- Light, Dark and System, a theme colour and Reset to Defaults spread from the finger too, also after
  the question about the app icon. A Look or theme that the Wave account changes is simply there.
- The preview bar slides up and away once, never fading, since its glass blurs again on every frame.
- The colour picker's markers stay under a dragging finger and glide to a colour typed or pasted, the
  hue's the short way round its ring.
- The colour at the top of pages fades as it turns on, off or to the other kind.
- **Downloads keeps its rows still while anything downloads**: with songs ending every few seconds the
  list would never rest. Only what changes inside a row fades. With nothing downloading, rows close
  up as failed songs leave.
- Failures fade in when they're shown and out as they go. One scrolled to is simply there.
- A download let go glides to its place before the order changes. None can be lifted meanwhile.
