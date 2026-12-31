# State changes on pages

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections. What pages and
lists do as they open and change; [state-changes.md](state-changes.md) has the shared controls, song
rows and the player.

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

## Playlists, and rows named as their page (#3332)

- **A playlist opens from its mosaic.** The four covers of the row or card tapped part, grow and join
  again as the page's cover, with the name and the count beside them, while the other playlists make
  way. The small covers stay until the page's large ones are drawn. A playlist with its own picture
  grows whole. The name keeps below the cover all the way. Back takes them home.
- **A row becomes the page it names.** In Library, Settings and Library Health, the row's name rises
  into the page's title and its count goes to the line above the list, as the other rows part. A row
  that opens a page of another name (About) moves nothing.
- Only what the page shows the same is carried. A count that the page words differently ("3 of 12
  songs"), a name long enough to wrap and a playlist with no covers fade in with the page.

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
- The rows walk as they do to a chosen order. The offline notice opens its own space above them.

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

## Home, Stats and Recap (#3314)

- **Recap.** Home's card grows into the first poster and its year lands in the poster's corner. The
  card reads its Recap ahead once Home is quiet, because a poster that isn't ready can't be grown
  into. A tile in Stats' Recaps opens as usual: its Recap isn't read before the tap.
- **Week.** Home's seven bars spread and the line of Stats' curve draws through their tops. From
  here Stats opens on 7 days, for that visit: the curve has to be the same seven days. Every other
  way in opens on 30.
- **Genre.** The tapped bar grows into the top of the genre's page with its name and share, while the
  others drop. Its light stays at the top and fades.
- **A day in Habits** opens into Listening History, where that day's date lights for a moment.
- **A decade in Taste** (#3326). The tapped bar grows and splits into its page's covers, one a song,
  so it shows what it was made of. Its two digits complete the page's title. The page never waits for
  its songs: grey squares hold their places.
- Back reverses each one from wherever it is. When either place is gone (scrolled away, another
  poster, period or month), the page closes as usual instead of flying to a wrong place.
- **Home at rest costs nothing more.** What its first frame draws is still, and a section with
  something to show from its first read mounts no slot. One that was empty opens its space. One that
  runs out closes at once.
  - Sections don't slide after Edit Home. The editor closes over the new order, and moving every
    section would lay out the whole page on each frame.
  - Choosing Mixes or Playlists, or a Most played tab, shows the list at once as it fades, and the
    underline slides. A swipe keeps the underline under the finger.
- **An hour in the map** (#3324) grows into a card under the map, and its songs' covers come out of
  it. Another square changes the songs in place; the same one closes the card.
- **A label over the finger** (#3344) names each hour as it slides over the map. It starts with a
  hold, so the page still scrolls from there.
- **The Recap hour** (#3342) and its weekday arrive on a station board, once each time the Recap opens
  and on no other poster: repeated on every number it would tire.
- The ring round a person in the orbits, and round an hour in the map, slides to the next one. The
  curve's title changes plainly under a finger and fades only as inspecting starts and ends.
- **The Recap viewer.** Entering or leaving full screen moves the poster from the size and place it
  had. A tapped cover grows from its place and tilt on the poster and goes back there, or fades once
  the poster is swiped away.

## Settings, accounts, History and Library Health (#3317)

- **Rows of a page.** A row that goes fades out, one that comes fades in, and the rest slide to their
  places, with whatever stands under them. This covers music folders, the settings a search finds,
  apps that open song links, releases, and Library Health's lists. A page that was out of sight when
  its rows changed shows them as they now are.
- **Reading place.** When a play above the rows in sight leaves History or comes back, nothing
  slides: the list moves its scroll by as much, and a slide would show a jump that didn't happen.
- **Go to this moment.** A search opens the button's place in each row on screen, so the titles give
  way instead of being cut. The tint on the play it opened at fades away.
- **Followed Artists.** Preferences push the search, the tabs and the list down as they open.
  Following and Suggestions trade by a fade, since the two lists share no rows.
- **Library Health.** The line at the top fades when it changes subject (counting, the share, a run,
  offline), never at each song, because a run can take seconds per song and would keep it blinking.
  Its bar goes back at once when a run starts, as every bar does.
- No Genre, No Lyrics and No Year or Track draw only the rows on screen, as No Cover does: every song
  of a Library can be in them, and each one moving would hold the phone.
- A note, an account's state or a switch's explanation fades to the next one and the rows below ease
  to its height. A download's or an export's count changes plainly inside its line.
