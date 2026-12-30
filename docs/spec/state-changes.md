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

## Artist, album and playlist pages (#3312)

- **The portrait becomes the artist page.** The portrait tapped in a list grows into the page's top
  photo and the name grows into its place, while the page under them fades in. Back takes them home.
  - Only with the artist's picture already on the phone. One still online and an initial open the page
    as before: the tap never waits for a picture.
  - Such a page fades in instead of sliding, because a slide would carry the list off under the
    photo. In Library › Artists the rows above and below part. They are gone by the time Android's
    own fade hides the list, since a slower step would never be seen.
- **Accepting an invite puts you among the members.** Once the service confirms, the bar folds into
  your picture, which rises to your place on the members line. A failure
  leaves the whole bar. The playlist's page takes the preview's place only after you land.
  - Motion never reorders members: the owner stays first and you land last, in the place the
    playlist's page keeps for you. With more members than fit, you land on the last circle and fade
    away there, as the names count you in.
- Songs, albums and artists that reach an open page from online fade in, in their place. What the
  phone already had is there at once, and so are the results of a search as it's typed.
- Rows close up around a song removed from a playlist and open for one put back. With the suggestions
  in sight they don't, because the page holds the suggestions still. A playlist longer than 500 songs
  isn't compared for new ones.
- An artist's tabs fade as a whole: their rows aren't the same list, so none slides.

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

## The cover over a crossfade (#3340)

- **The cover turns on the beat.** Songs that overlap turn the player's cover in Wave's liquid along with
  the mix: it gathers at the edge, creeps in a little on each beat, then crosses the rest and ends on a
  beat. The owner chose this from an interactive study, and chose 2 s whatever the length of the mix,
  since the player already shows the new song by then. A shorter mix fits the motion to its own length.
  - It begins with the mix, as the title and the times change, and lands on the beat nearest where
    the study's did, so the cover is usually whole between 1 and 1.8 s in.
  - The beat is the one Smart Crossfade measured beside the join, the next song's before the last
    one's. With the seconds chosen by hand nothing is measured, and it keeps the study's pace.
  - Songs that meet with no overlap, or less than the ordinary change of cover takes, keep that change.
- Pausing holds the liquid where it is. A skip or a seek ends it quickly from there.
- The cover answers taps and holds throughout, because both covers act on the playing song. Its rounded
  corners stay still while the liquid bends the picture inside them.
- With Remove animations the covers fade over the same time, the one change there that isn't immediate:
  the owner asked for it, since the sound is changing gradually too.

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

## Library lists, genres and Search (#3313)

- **A genre becomes its page.** The row's name grows into the title, its count lands on the count
  line and its bar thins into the line under Find, while the other rows step aside. Back takes them
  home. With Find scrolled out of sight there is no line to become, so the bar fades out at the top of
  the page. A genre opened from elsewhere, or from a row cut by the screen's edge, opens as other
  pages do.
- **A family splits into its genres.** Each part of the family's bar drops and stretches into the bar
  of its own genre. The fourth part stands for every genre after the third and goes to the fourth. A
  part whose genre is out of sight stays where it is, and that genre is simply listed. Closing takes
  the genres' names away at once, as the rows below close up over them, and the bars gather back.
  Scrolling, a search or the other view puts every part where it was going, because the list has
  moved under it.
- **Search's glyph flies into the field** and draws its underline, then the placeholder shows. Another
  tab sends it back. Search is the only tab that doesn't slide in, since its field has to stand still
  to receive the glyph. The keyboard never waits for it, and words typed meanwhile show at once. The
  button keeps its own glyph: an empty button would read as Search being gone. A phone measured weak
  shows Search at once, as it does every tab.
- Albums, Artists and Genres fade in whole when their order or view changes, because nearly every row
  is somewhere else. Find and Favorites slide the rows that stay and fade in the ones that come. Albums
  pairs its covers by row, so a narrowed grid mostly fades.
- The A–Z spine fades as it comes and goes, but rows take their new width at once: easing it would lay
  out every row on every frame.
- In Search, Show all and the filters slide and fade the Library's rows. Typing never does, because
  the results change with each letter.
- A playlist's history moves the same way as its days, search and filters change it. The search field
  stays mounted throughout, so it keeps the keyboard.
