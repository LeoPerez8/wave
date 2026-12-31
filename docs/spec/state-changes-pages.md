# State changes on pages

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections. What pages and
lists do as they open and change; [state-changes.md](state-changes.md) has the shared controls, song
rows and the player.

## Theme, history and Stats changes (#3246)

- Choosing a theme colour starts a radial reveal at the selected swatch. The old frame is copied off the main thread; when the copy or the new colours come late, the colours simply change; after a late copy the next ones are half the size (#3358). The new theme reaches the app's surfaces and controls; artwork keeps its original colours. Swatch marks change with a short crossfade.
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

- **A flight into a page (#3358).** The list stays whole under the page, which fades in over it on
  the flight's own clock, so there is never a gap between them. Back fades the page off a list that
  is already there. The mini player and tab bar never change.
  - The list holds until the page is whole, however busy the phone, and both are one picture each
    meanwhile, not drawn anew each frame. A tap made before the page shows opens nothing.
  - With nothing to fly home, Back is the standard transition: a row gone, moved out of sight or in
    another tab, and always the album opened from the player.
  - So it is with the page scrolled past the top of its picture: the picture never appears over the
    page's rows.
  - A picture on its way home goes with the screen it flies to: it fades as that page closes, and
    leaves with a tab.
  - The standard transition is a fade in place. A page that slides takes its ground along and leaves a
    strip of the old screen beside it.
  - Going back, the picture stands still until it covers its place on the page, then moves. What it
    covered there goes with the page's picture and never shows again beside it.
  - Only the page opening or closing moves it. Find may take the head off the page and put it back: the
    picture goes and comes with the head, and nothing flies.
    The head goes at once under the rows found, and never shows between them.
  - The picture leads. Without it the whole flight gives way to the page's fade: a name never flies
    alone.
  - A copy keeps one picture and one crop all the way and dissolves into the page's own, so its
    landing can't be seen.
  - A slow phone starts later or only fades. It never shows half a flight, and a frame it draws late
    never makes one jump.
  - The album opened from the player shows its words once its ground covers the screen under them.
  - The page's first frame is its head and the rows in sight. The other rows, and what is read
    meanwhile, show once the flight has landed.
  - What the page needs is read from the tap on. If the read is late, the tabs, Play and the rows keep
    their places and come in as one fade; the offline line comes with them, never before.
  - A flight that can't meet this is dropped for the standard transition.
- **The portrait becomes the artist page.** The portrait tapped in a list grows into the page's top
  photo and the name grows into its place, while the page fades in over the list. On Back the
  photo flies home alone and the name fades with the page, so it is never read twice.
  - Only with the artist's picture already on the phone. One still online and an initial open the page
    as before: the tap never waits for a picture.
  - The photo and its shade are one piece with the page's proportions from the first step, so its foot
    is always soft. Its corners go from round to square over the whole way.
- **Accepting an invite puts you among the members.** Once the service confirms, the bar folds into
  your picture, which rises to your place on the members line. A failure
  leaves the whole bar. The playlist's page takes the preview's place only after you land.
  - Motion never reorders members: the owner stays first and you land last, in the place the
    playlist's page keeps for you. With more members than fit, you land on the last circle and fade
    away there, as the names count you in.
- An album's loading rows and the line or songs that take their place crossfade.
- Songs, albums and artists that reach an open page from online fade in, in their place. What the
  phone already had is there at once, and so are the results of a search as it's typed.
- Rows close up around a song removed from a playlist and open for one put back. With the suggestions
  in sight they don't, because the page holds the suggestions still. A playlist longer than 500 songs
  isn't compared for new ones.
- An artist's tabs fade as a whole: their rows aren't the same list, so none slides.

## Library lists, genres and Search (#3313)

- **A family splits into its genres.** Each part of the family's bar drops and stretches into the bar
  of its own genre. The fourth part stands for every genre after the third and goes to the fourth. A
  part whose genre is out of sight stays where it is, and that genre is simply listed. Closing takes
  the genres' names away at once, as the rows below close up over them, and the bars gather back.
  Scrolling, a search or the other view puts every part where it was going, because the list has
  moved under it.
- **Search's glyph flies into the field** and draws its underline, then the placeholder shows. Another
  tab sends it back. The field stands still to receive it, as every tab shows in its place. The keyboard never waits for it, and words typed meanwhile show at once. The
  button keeps its own glyph: an empty button would read as Search being gone. On a phone
  measured weak the glyph stays put.
- Albums, Artists and Genres fade in whole when their order or view changes, because nearly every row
  is somewhere else. Find and Favorites slide the rows that stay and fade in the ones that come. Albums
  pairs its covers by row, so a narrowed grid mostly fades.
- When a new order changes the index's places, the old letters gather in even groups where the months or
  years then show, and spread out again on the way back (#3330).
- The A–Z spine comes in from its edge and fades as it goes, but rows take their new width at once: easing it would lay
  out every row on every frame.
- **A chosen filter comes to the front (#3331).** Its pill slides to the start of the row, which scrolls there, as its section
  goes to the top of the results: rows already in sight slide up, and those further down rise into
  place together. Turning it off sends the pill back, from wherever it is. The pills never change
  places for a screen reader, so its focus stays on the one tapped.
- **Recognize grows from its button (#3339).** The button's five bars spread along the field, move as
  sound does and go down to the card, which forms round them; the card's own wave takes over. Wave
  listens from the tap, and the card can be cancelled from then too. The bars aren't a level meter: the
  microphone's level isn't read for them. Closing the card while it listens plays it all back, from
  wherever it is. A result, or any reason it can't listen, shows the card at once and ends the motion.
  Opened from anywhere else, the card just fades in.
- **Search completes an artist (#3339).** As an artist's name is typed, the rest shows dimmed in the
  field. A tap on it or a swipe right writes it in, turning from dimmed to ink; nothing else ever does.
  - It is the Library artist with the most songs among those found that start that way. Once a whole
    name is typed, a longer one isn't offered. It comes with the results, so no key waits for it.
  - It hides with a selection, with the caret inside the text, without the keyboard, and while the
    keyboard is still turning the letters into others (pinyin), whose draft isn't what was meant.
  - A right-to-left name isn't offered, because its rest wouldn't stand after what's typed.
- In Search, Show all and the filters slide and fade the Library's rows. Typing never does, because
  the results change with each letter.
- A playlist's history moves the same way as its days, search and filters change it. The search field
  stays mounted throughout, so it keeps the keyboard.

## Playlists (#3332)

- **A playlist opens from its cover.** The mosaic or picture of the row or card tapped grows whole into
  the page's cover while the page fades in, and Back takes it home. Its name and count fade in with
  the page. A playlist with no covers opens as other pages do.
- **A row that only shares words with its page doesn't fly.** Library's sections, Settings, Library
  Health and genres open with the standard transition: a name crossing a changing list reads as doubled
  text (#3358).

## Offline, what plays rises (#3327)

- In a smart playlist or a mix, the songs that need the connection dim as it drops. Four seconds
  later the ones on the phone gather at the top and the others go under them, each with the number it
  had. The connection's return, once it lasts as long, brings the list's order back.
  - Only in lists Wave builds. A playlist, an album or Favorites keeps its order, which isn't Wave's
    to change.
  - The list waits for a scroll to rest and for a selection to end. Opened offline, it opens gathered.
  - Play and a tap follow the list as it shows. Shuffle draws only from the songs that play, since
    the queue would stop at one that needs the connection.
  - A release of New releases mix split this way has its line over each part.
- The rows fade to it as they do to a chosen order. The offline notice opens its own space above them.

## Home, Stats and Recap (#3314)

- **Recap.** Home's card grows into the first poster over Home, then dissolves into it. The
  card reads its Recap ahead once Home is quiet, because a poster that isn't ready can't be grown
  into. A tile in Stats' Recaps opens as usual: its Recap isn't read before the tap.
- **Home's week** opens Stats with the usual page transition, on the same 7 days for that visit
  (#3358). Every other way in opens on 30.
- **A genre's bar, a decade's and a day in Habits** open their page with the usual transition too
  (#3358). The decade's page never waits for its songs: grey squares hold their places.
- Back reverses each of the others from wherever it is. When either place is gone (scrolled away, another
  poster, period or month), the page closes as usual instead of flying to a wrong place.
- **Home at rest costs nothing more.** What its first frame draws is still, and a section with
  something to show from its first read mounts no slot. One that was empty opens its space. One that
  runs out closes at once.
  - Sections don't slide after Edit Home. The editor closes over the new order, and moving every
    section would lay out the whole page on each frame.
  - Choosing Mixes or Playlists, or a Most played tab, shows the list at once as it fades, and the
    underline slides. A swipe keeps the underline under the finger.
- **An hour in the map** (#3324) grows into a card under the map, and its songs' covers come out of
  it. Another square changes the songs in place; the same one closes the card. The page scrolls with
  the card so all of it ends over the mini player (#3358). One too tall for that keeps the row of its
  square in view. A finger on the page takes over, and closing doesn't scroll back.
- **A label over the finger** (#3344) names each hour as it slides over the map. It starts with a
  hold, so the page still scrolls from there.
- **The Recap hour** (#3342) and its weekday arrive on a station board, once each time the Recap opens
  and on no other poster: repeated on every number it would tire.
- The ring round a person in the orbits, and round an hour in the map, slides to the next one. The
  curve's title changes plainly under a finger and fades only as inspecting starts and ends.
- **The Recap viewer.** Entering or leaving full screen moves the poster from the size and place it
  had. A tapped cover grows from its place and tilt on the poster and goes back there, or fades once
  the poster is swiped away.
