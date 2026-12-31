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
- The A–Z spine fades as it comes and goes, but rows take their new width at once: easing it would lay
  out every row on every frame.
- In Search, Show all and the filters slide and fade the Library's rows. Typing never does, because
  the results change with each letter.
- A playlist's history moves the same way as its days, search and filters change it. The search field
  stays mounted throughout, so it keeps the keyboard.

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
- Back reverses each one from wherever it is. When either place is gone (scrolled away, another
  poster, period or month), the page closes as usual instead of flying to a wrong place.
- **Home at rest costs nothing more.** What its first frame draws is still, and a section with
  something to show from its first read mounts no slot. One that was empty opens its space. One that
  runs out closes at once.
  - Sections don't slide after Edit Home. The editor closes over the new order, and moving every
    section would lay out the whole page on each frame.
  - Choosing Mixes or Playlists, or a Most played tab, shows the list at once as it fades, and the
    underline slides. A swipe keeps the underline under the finger.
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

## Storage and Music folders (#3345)

- **Storage's ring becomes its bar.** The ring leaves the row as the sheet rises and straightens into
  the bar on the way; closing rolls it up again, from wherever it is. With the ring out of sight, or
  still waiting for its numbers, the sheet simply opens.
  - Ring and bar stay quiet until every number is read. A finger on the bar lights its slice's rows
    and names its share. A slice too small to see is drawn wider than it is.
  - With a music folder on a card the songs have no slice: Wave adds up their sizes without telling
    which are inside the phone's capacity.
- **Folders on branches.** Under each music folder its subfolders stand on a trunk, with a full branch
  for one in the Library and a dashed one for one left out. A button on the row changes it in place,
  with the picker's rules and warnings: the branch fills from the trunk, or empties. The songs follow
  with the rescan, during which no folder can change. The picker stays for folders outside the tree.
  - Only an open level is read, after the tap, and a long one opens 30 folders at a time: a card can
    hold hundreds. So a closed folder can't say whether it has any inside, only how many are left out.
  - A folder left out has no arrow, because nothing inside it can be put back alone. One no longer on
    the phone stays listed, or nothing could put it back.
  - A music folder with something left out starts open, as does the only one.

## Repairs on their rows (#3346)

- **A label on each repair.** In Library Health a row being fixed trades its source for a label that
  fills with the songs looked up, with the count and the time. The run looks a song up for all it
  lacks, so several rows fill together; one with none done yet says Queued.
  - Nothing left turns it green, and the row stays at zero until the page is left, or the label would
    go before it was read.
  - Songs with nothing found turn it quiet grey, since lyrics that don't exist are common. A real
    failure (no answer, a file that can't be written) turns its words red and shakes it once. Tapping
    either tries again.
  - A row the stopped run never got to has no label, and neither has a cancelled run: both offer Fix.
  - Music Videos fills one too while it swaps, without the time. The Playlists rows have none, since
    their work reports no progress.
- **A genre corrected on its row.** In Updated Genres a line strikes the old genre through and the new
  one writes itself beside it, when Wave replaces it with the list open. Rows that were already there
  when it opened are still, or a whole list would play at once.
  - Undo gives the genre back at the tap, and the count falls then; the row plays the change back from
    wherever it is and leaves. An undo that couldn't be written plays it forwards again.
  - A line too long for one row, out of sight, or with animations off changes at once.
