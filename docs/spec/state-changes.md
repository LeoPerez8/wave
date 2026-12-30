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
- **A song list's rows.** A new order fades in, because nearly every row is elsewhere and movement would
  be noise. Find, a song removed and a few songs added slide the rows that stay; new ones fade in. More
  songs at once, as a scan or a sync brings, are another list and change at once.
- A song that becomes unavailable changes its text's tone gradually and its cover at once: fading the
  cover would cost every row of every list an animated value.

## Theme, history and Stats changes (#3246)

- Choosing a theme colour starts a radial reveal at the selected swatch. The new theme reaches the app's surfaces and controls; artwork keeps its original colours. Swatch marks change with a short crossfade.
- A Look moving between Applied, Changed and Published changes its state mark and label in place. Conditional YouTube Music settings open and close with their contents and surrounding rows easing into the available space; the switch and account actions respond immediately.
- Listening History keeps its rows in one continuous list across midnight. The date heading that follows the visible day changes in place, and moving to another date keeps the list attached to its chosen day while the visible month label changes in place.
- When Stats changes period, keep rank numbers at their positions. Entries present in both periods move to their new ranks; newcomers fade in and departures fade out. Keep the ranking's existing tie order and chart. Discovery rankings follow the same movement when their tabs or expansion change.
- Discovery expansion and collapse ease the list height and move visible rows into place. Discovery charts and Habits and Taste summaries arriving after a read fade into the space already reserved for them. Preserve focus, reading position and the entry under the finger through each change.
