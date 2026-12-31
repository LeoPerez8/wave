# State changes in Settings

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections. What Settings and
its pages do as they open and change; [state-changes.md](state-changes.md) has the shared controls,
and [state-changes-pages.md](state-changes-pages.md) the other pages.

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
  - An ended label follows the count, and goes once another song lacks the same. A song left as is
    leaves its total, since nothing was written in it.
  - A row the stopped run never got to has no label, and neither has a cancelled run: both offer Fix.
  - Music Videos fills one too while it swaps, without the time. The Playlists rows have none, since
    their work reports no progress.
- **A genre corrected on its row.** In Updated Genres a line strikes the old genre through and the new
  one writes itself beside it, when Wave replaces it with the list open. Rows that were already there
  when it opened are still, or a whole list would play at once.
  - Undo gives the genre back at the tap, and the count falls then; the row plays the change back from
    wherever it is and leaves. An undo that couldn't be written plays it forwards again.
  - A line too long for one row, out of sight, or with animations off changes at once.
