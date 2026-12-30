# State changes in Settings

How Settings and its pages move from one state to the next. The shared controls and rows they use are in
[state-changes.md](state-changes.md).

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
