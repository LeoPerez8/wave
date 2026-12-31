# Design ideas board

Every design idea proposed for Wave, with the owner's verdict and the reason. Read it before
proposing a design round: don't bring back a rejected idea unless the reason no longer holds, and
prefer ideas that follow the patterns of the accepted ones. Add each new round here, accepted or
not, with its date and issues.

## What the owner accepts

The accepted ideas share a few patterns. New proposals that follow them land more easily:

- **Show more of the real content.** Denser rows and smaller chrome so more covers, titles and
  credits fit above the mini player (Library at 48 dp, one-line album tracks).
- **Cut repetition.** Drop text the screen already says ("Song ·" in a songs-only list, the album
  credit on each album track, a Top Result repeated as the only song, "plays" on every ranked row).
- **Names in full.** Artists, titles and versions should not be cut short when a prefix or a long
  label is what pushes them out.
- **Let the artwork set the colour.** Colour comes from the cover or the user's theme
  (Now Playing's two corners, the genre bar in the primary colour), never a new fixed palette.
- **Say where a tap goes.** Destinations and states visible before the tap (the song menu's album
  and artist, a Look shown on the same sample song).
- **Static, cheap drawing.** No permanent animation, live glass or extra player instances inside
  lists; the weak Xiaomi profile must not pay for it.
- **Work with the library you have.** Round 3's accepted ideas sort, check and select the songs
  already there (smart playlists, Library health, Already in the playlist?, Select up to here),
  more than they add new ways to listen.

## What the owner rejects

- **Textures over the ground.** Noise or grain of any kind, even film grain.
- **Merging the bottom chrome.** The mini player and the tab bar stay separate.
- **More rows in a song's menu.** The menu is a sheet that expands as it scrolls, so each new action
  makes it longer. Reuse or merge an entry first (round 4 put file details inside Edit Song, now Song Details).
- **One idea served in slices.** When a pattern is accepted (Undo, rounds 4, 5 and 7), look for
  every place it belongs and propose it once, not a few places each round.
- **Decoration without information.** Catalogue numbers on reorderable sections, ornaments that
  don't help find or play music.

## Round 1 (2026-12-17, spec #2366)

| Idea                                                                                              | Verdict          | Notes                                                                                        |
| ------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------- |
| Film grain over the ground (TV-style noise, then Fujifilm-style grain, Teal + Gold over Graphite) | Rejected         | "Ficou feio" at every strength tried. Branch `feat/film-grain-canvas` keeps the canvas mock. |
| DJ card as two turntables on Home                                                                 | Not taken        | Kept the current DJ card.                                                                    |
| Library: entry rows 56 → 48 dp, Recently Added covers 104 dp                                      | Accepted (#2367) | Without the merged footer below.                                                             |
| Library: mini player and tab bar as one glass footer                                              | Rejected         | The owner keeps them separate.                                                               |
| Songs list without "Song ·", credit first                                                         | Accepted (#2368) | Extended by the owner to a genre's songs and Favorites. Search and mixed lists keep it.      |
| Album page as a back cover: 232 dp centred cover, one-line tracks when the credit is the album's  | Accepted (#2369) |                                                                                              |
| Now Playing: the cover's two colours in the top corners                                           | Accepted (#2370) | Lyrics and Queue keep the vertical fade.                                                     |
| Catalogue numbers and editorial index type on Home sections                                       | Rejected         | Sections can be reordered; the numbers would mean nothing.                                   |
| "Continue listening" hero on Home                                                                 | Not taken        | It would repeat the mini player.                                                             |

## Round 2 (2026-12-17, spec #2371)

| Idea                                                           | Verdict          | Notes                                                |
| -------------------------------------------------------------- | ---------------- | ---------------------------------------------------- |
| Search: a lone song that is the Top Result shows once          | Accepted (#2372) | Only when it is the only song result.                |
| Sort menus: one row per criterion, both directions as pills    | Accepted (#2373) | In every list with Sort.                             |
| Stats rankings: "5×" instead of "5 plays"                      | Accepted (#2374) | The header gives the unit; TalkBack keeps "5 plays". |
| Genres: a bar per genre, sized against the largest             | Accepted (#2375) | The bar uses the theme's primary colour.             |
| Looks: each card previews one fixed sample song                | Accepted (#2376) | A fixed sample, never the song playing.              |
| Song menu: Go to Album and Go to Artist name their destination | Accepted (#2377) | Second line plus a cover or portrait thumbnail.      |
| Playlist header as four horizontal covers                      | Not taken        |                                                      |
| Favorites: star over the duration                              | Not taken        |                                                      |
| Artist page without a photo: discography art as the header     | Not taken        |                                                      |
| Recaps with each month's top cover                             | Not taken        |                                                      |

## Round 3 (2026-12-17, product ideas)

Two lists of 25: Claude's (C#) and Astra's (A#), plus three new ideas (#47–#49) from the grill.

| Idea                                                                                                 | Verdict   | Notes                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C4 Smart playlists: rule-based playlists that update themselves                                      | Accepted  | Absorbs C12 as the "Throwbacks" (pt-BR "Lembranças") template.                                                                                             |
| C8 Library health: one screen counting songs without cover, genre or lyrics, low quality, duplicates | Accepted  |                                                                                                                                                            |
| Smart crossfade: album tracks gapless, beat-matched joins, the usual crossfade otherwise             | Accepted  | Merges C10 (crossfade by context) and C19 (beat-matched transition); absorbs A13 (keep album transitions).                                                 |
| C12 A year ago: what you played this week 1, 2, 5 years ago                                          | Accepted  | Folded into Smart playlists as the "Throwbacks" template, one playlist per step with data (1 month to years ago). Not "Retrospectiva", Recap's pt-BR name. |
| A1 Already in the playlist? marked in Add to playlist                                                | Accepted  |                                                                                                                                                            |
| A2 Selection duration in the selection header                                                        | Accepted  | "8 selected · 31 min"; "at least 31 min" when a duration is missing.                                                                                       |
| A3 Select up to here: range selection from a song's menu                                             | Accepted  |                                                                                                                                                            |
| A4 Version in sight: keep "Live", "Acoustic", "Remix" visible, truncate the middle                   | Accepted  | Every song row; Now Playing keeps its own rule. Remaster and Deluxe aren't versions.                                                                       |
| A5 Play the found line: a Lyrics result's time starts at that line                                   | Accepted  |                                                                                                                                                            |
| A11 Disc 2 only: each disc header shows its duration and plays or queues that disc                   | Accepted  |                                                                                                                                                            |
| A17 Forgotten favorites: Favorites sorted by last play, never played apart                           | Accepted  |                                                                                                                                                            |
| #48 Party requests: guests on the same Wi-Fi request songs through a QR code                         | Accepted  | Approved requests go into Up Next.                                                                                                                         |
| C1 Browsable Android Auto                                                                            | Undecided |                                                                                                                                                            |
| C2 Equalizer per audio output                                                                        | Undecided |                                                                                                                                                            |
| C3 Home screen widget in the cover's colours                                                         | Undecided |                                                                                                                                                            |
| C5 Play on connect to a Bluetooth device                                                             | Undecided |                                                                                                                                                            |
| C9 Offline lyrics in bulk                                                                            | Undecided |                                                                                                                                                            |
| C16 Get ready for the show: setlist playlist                                                         | Undecided |                                                                                                                                                            |
| C18 Listen together live, in sync                                                                    | Undecided |                                                                                                                                                            |
| C23 Wave on the watch (Wear OS)                                                                      | Undecided |                                                                                                                                                            |
| A19 Move songs as a block in a playlist                                                              | Undecided |                                                                                                                                                            |
| A20 Always together on shuffle: linked tracks in a playlist                                          | Undecided |                                                                                                                                                            |
| C6 Ask by voice (Assistant, Android Auto)                                                            | Rejected  |                                                                                                                                                            |
| C7 Almost complete albums, download the missing tracks                                               | Rejected  |                                                                                                                                                            |
| C11 "Play DJ" Quick Settings tile                                                                    | Rejected  |                                                                                                                                                            |
| C13 Rehearsal mode: speed, pitch, A-B loop                                                           | Rejected  | Absorbed A21.                                                                                                                                              |
| C14 Music alarm clock                                                                                | Rejected  |                                                                                                                                                            |
| C15 Discography as a timeline with plays per album                                                   | Rejected  |                                                                                                                                                            |
| C20 Karaoke without vocals                                                                           | Rejected  |                                                                                                                                                            |
| C21 Library mood map                                                                                 | Rejected  |                                                                                                                                                            |
| C22 Playlist from a phrase                                                                           | Rejected  |                                                                                                                                                            |
| C24 Notices you fell asleep                                                                          | Rejected  |                                                                                                                                                            |
| C25 Queue that ends on time                                                                          | Rejected  | Merged with A23.                                                                                                                                           |
| A9 Pause after this one                                                                              | Rejected  |                                                                                                                                                            |
| A10 How far it plays offline                                                                         | Rejected  |                                                                                                                                                            |
| A12 Albums in random order                                                                           | Rejected  |                                                                                                                                                            |
| A14 Fine seeking with the thumb                                                                      | Rejected  |                                                                                                                                                            |
| A16 Play that night again from History                                                               | Rejected  |                                                                                                                                                            |
| A18 Compare two playlists                                                                            | Rejected  |                                                                                                                                                            |
| A21 Repeat a section                                                                                 | Rejected  | Absorbed by C13.                                                                                                                                           |
| A22 Adjust the lyrics' timing                                                                        | Rejected  |                                                                                                                                                            |
| A24 Tracks inside one file (`.cue`)                                                                  | Rejected  |                                                                                                                                                            |
| C17 Download from your PC over the network                                                           | Not taken |                                                                                                                                                            |
| A6 Search by initials                                                                                | Not taken |                                                                                                                                                            |
| A7 Typo-tolerant search                                                                              | Not taken |                                                                                                                                                            |
| A8 When will it play? in Up Next                                                                     | Not taken |                                                                                                                                                            |
| A15 My first listen in the song menu                                                                 | Not taken |                                                                                                                                                            |
| A23 A 25-minute queue                                                                                | Not taken | Merged with C25.                                                                                                                                           |
| A25 Play just this one and come back                                                                 | Not taken |                                                                                                                                                            |
| #47 Resume long tracks (over 20 min) from the saved position                                         | Not taken |                                                                                                                                                            |
| #49 A note on a song, found by Search                                                                | Not taken |                                                                                                                                                            |

## Round 4 (2026-12-22, small quality-of-life ideas)

Two lists of ten, kept small and low-risk at the owner's request, then a grill. Specs: #2626, #2627, #2628 and #2629.
The Sleep Timer itself is removed (#2626).

| Idea                                                        | Verdict  | Notes                                                                                                                                   |
| ----------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| #50 Undo after removing a song from Up Next                 | Accepted | Undo set.                                                                                                                               |
| #51 Undo after unstarring a song, keeping its original date | Accepted | Undo set. Now Playing's star included.                                                                                                  |
| #52 Undo after adding to a playlist                         | Accepted | Undo set. Removes only what was just added.                                                                                             |
| #53 Save any queue as a playlist                            | Accepted | Songs and files set. After the playing song menu's first five actions, with a name given; the owner preferred it to the Queue's header. |
| #54 Back to the playing song in a long playlist             | Accepted | Lists set.                                                                                                                              |
| #55 Sort Albums by artist, year and date added              | Accepted | Lists set.                                                                                                                              |
| #56 Index by year or month in lists sorted by date          | Accepted | Lists set.                                                                                                                              |
| #57 +15 min on a running Sleep Timer                        | Rejected | The owner no longer uses the Sleep Timer and had it removed.                                                                            |
| #58 Screen stays on in Lyrics with Karaoke                  | Accepted | Songs and files set. No setting.                                                                                                        |
| #59 Remove one recent search                                | Accepted | Lists set.                                                                                                                              |
| #60 The Sleep Timer remembers its last custom time          | Rejected | As #57.                                                                                                                                 |
| #61 The Sleep Timer fades the volume out                    | Rejected | As #57.                                                                                                                                 |
| #62 Sort Artists by most songs                              | Accepted | Lists set.                                                                                                                              |
| #63 Search in Settings                                      | Accepted | Lists set.                                                                                                                              |
| #64 A file's format, bitrate, size and folder               | Accepted | Songs and files set. Inside Edit Song, which every song menu gets in place of Fix Song and Release Date.                                |
| #65 Undo after deleting a playlist                          | Accepted | Undo set. Collaborative playlists too: the others lose it once the toast is gone.                                                       |
| #66 Remove a playlist's or album's downloads                | Accepted | Songs and files set. Only once all of it is downloaded; keeps songs in another playlist, in Favorites or not on YouTube Music.          |
| #67 "On this phone" filter in playlists and Favorites       | Rejected | Dropped in the grill.                                                                                                                   |
| #68 Go to a month in Listening History                      | Accepted | Lists set.                                                                                                                              |
| #69 Copy a song's title and artist                          | Rejected |                                                                                                                                         |

## Round 5 (2026-12-22, more small quality-of-life ideas)

Ten more in the same spirit as round 4. Specs: #2631 and #2632, with the rest added to #2627 and #2628.

| Idea                                                                             | Verdict  | Notes                                                                                             |
| -------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------- |
| #70 Search and Shuffle Favorites when holding Wave's icon                        | Accepted | #2631.                                                                                            |
| #71 Recent searches keep the artist, album or song opened, with its cover        | Accepted | #2628.                                                                                            |
| #72 Find a song inside a genre                                                   | Accepted | #2628. The desktop app already has it.                                                            |
| #73 Pin playlists to the top                                                     | Accepted | #2631. Above any sort.                                                                            |
| #74 A new playlist takes the name of the album or artist added to it             | Rejected | It sounded complex to the owner.                                                                  |
| #75 Tap an album's cover to see it whole, with zoom                              | Accepted | #2631.                                                                                            |
| #76 Select several recognized songs                                              | Accepted | #2631.                                                                                            |
| #77 Remove a play from Listening History                                         | Accepted | #2632. By swipe or selection, never a row in the song's menu. Leaves Stats and the taste profile. |
| #78 Undo after clearing recent searches, removing a recognized song or a dislike | Accepted | #2627.                                                                                            |
| #79 Covers and a tap to play in Disliked Songs                                   | Accepted | #2631.                                                                                            |

## Lone Top result (2026-12-22, #2675)

| Idea                                                                                             | Verdict          | Notes                                    |
| ------------------------------------------------------------------------------------------------ | ---------------- | ---------------------------------------- |
| Text centred on the cover, the next section 32 dp under it                                       | Accepted (#2675) |                                          |
| The same inside a card, 24 dp to the next section                                                | Not taken        |                                          |
| Long title on three large lines, the credit wrapping                                             | Rejected         | It left a gap under the cover.           |
| Long title: notes on a smaller line, or a smaller name on two lines, never taller than the cover | Accepted (#2675) | Long credits and guest lists end in "…". |

## Round 6 (2026-12-22, row covers)

| Idea                                       | Verdict   | Notes                                              |
| ------------------------------------------ | --------- | -------------------------------------------------- |
| Covers at 48 dp in the same 56 dp song row | Accepted  | #2674. Up from 40 dp; as many songs fit on screen. |
| Covers at 52 dp in a 64 dp song row        | Not taken | Fits about 12% fewer songs.                        |

## Row type (2026-12-25)

| Idea                                                        | Verdict  | Notes                                    |
| ----------------------------------------------------------- | -------- | ---------------------------------------- |
| Related's type (title 15, second line 13) in every list row | Accepted | #2850. Covers stay 48 dp and rows 56 dp. |

## Round 7 (2026-12-24, small ideas and what the codebase needs)

Thirty small, low-risk ideas, checked against the code first. The owner turned down six, had the
undo ideas joined into one that covers the whole app, and accepted the rest. No spec yet.

| Idea                                                                 | Verdict  | Notes                                                                             |
| -------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------- |
| #80 Undo for every action that still lacks it, in one delivery       | Accepted | Joins #81 and #82. The list is below.                                             |
| #81 Undo after unfollowing on the artist's page                      | Joined   | Into #80. Settings already has it.                                                |
| #82 Undo after emptying the Graveyard                                | Joined   | Into #80.                                                                         |
| #83 The queue's length beside its count ("12 songs · 48 min")        | Accepted | The total only, not when each song plays (A8).                                    |
| #84 Sort playlists by most songs                                     | Accepted | As Artists and Genres.                                                            |
| #85 Sort Albums by last played                                       | Accepted |                                                                                   |
| #86 Sort Songs by last played                                        | Accepted | Only Favorites has it. The Library's song queries don't hold the last play yet.   |
| #87 Find in Recognized songs                                         | Accepted |                                                                                   |
| #88 Find in Disliked songs                                           | Accepted |                                                                                   |
| #89 Searching Followed Artists shows the ones already followed first | Accepted |                                                                                   |
| #90 Recent searches keep opened playlists and genres                 | Rejected |                                                                                   |
| #91 Time listened and plays of the chosen period at the top of Stats | Accepted |                                                                                   |
| #92 How far each ranked item moved since the previous period         | Rejected |                                                                                   |
| #93 Play and Shuffle on the full ranking of songs                    | Accepted |                                                                                   |
| #94 A day's plays and time in Listening History's heading            | Accepted |                                                                                   |
| #95 Select a whole day in Listening History by its heading           | Accepted | While selecting; otherwise the heading still opens the months.                    |
| #96 Each month's plays in Go to                                      | Rejected |                                                                                   |
| #97 Plays and last play on an album's page                           | Accepted | The artist's page has them.                                                       |
| #98 A playlist's estimated size before downloading it                | Accepted | Library Health already estimates it.                                              |
| #99 Say the phone is full when that is why a download failed         | Accepted | Today: "couldn't save the file".                                                  |
| #100 Space the music takes and space left, in Settings › Downloads   | Accepted |                                                                                   |
| #101 Export a playlist as `.m3u8`                                    | Rejected |                                                                                   |
| #102 Add a show to the calendar                                      | Rejected |                                                                                   |
| #103 A summary on Settings' Appearance and Playback rows             | Rejected |                                                                                   |
| #104 Restore Defaults in Touch and motion                            | Accepted | Theme and Glass have it.                                                          |
| #105 Split `docs/spec.md` by area, with a short index                | Accepted | See below.                                                                        |
| #106 Close a spec's issue once its last ticket closes                | Accepted | Ten open issues had every ticket closed.                                          |
| #107 Delete merged branches, and have GitHub delete them on merge    | Accepted | About 1,770 on GitHub. Skip any a lane still holds.                               |
| #108 Split `LibraryStore.ts` by subject, behaviour unchanged         | Accepted | 4,044 lines.                                                                      |
| #109 Remove unused catalogue strings and check for them in CI        | Accepted | About 15 candidates, each to confirm. Keys read by a computed name count as used. |

**#80 covers**, from reading every action in the phone app that removes or resets something:

- Hiding a release, and unfollowing on the artist's page.
- Emptying the Graveyard, and removing one song from it.
- Removing a playlist's image, and Replace when an import has a playlist's name.
- Clearing failed downloads (all, a group or one), and cancelling all downloads or a group's.
- Clearing DJ's selection.
- Clearing a typed release date.
- Removing a saved colour, and Restore Defaults (Theme, Glass, and #104's).

It leaves out what Undo can't honestly take back (deleted files, a deleted account, what another
person was already told: invites, members, party requests), a music folder, which can be added
again, and one recent search, which goes with no toast by design (#59).

**#105, why the spec grew:** it began on 2026-10-11 as v1's spec and had 21 thousand words on
2026-10-15 and 191 thousand on 2026-12-24. Each feature's spec is its own GitHub issue, but its
decisions were also written into this file, mostly under Implementation Decisions (151 thousand
words). The split keeps the product decisions and the glossary, drops what only repeats the code,
and leaves the references to it across the repo (about 550 files) as they are: `docs/spec.md` stays
as an index that resolves a section, a bold lead or a story's number to its file.

## Round 8 (2026-12-24, Now Playing, Queue and Related)

| Idea                                          | Verdict                  | Notes                                                                                                       |
| --------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Now Playing: a thumb down for Dislike         | Accepted (#2801)         | Outlined to dislike, filled on a disliked song. The circle with a minus read as "remove".                   |
| Now Playing: new default buttons              | Accepted (#2801)         | Footer: Lyrics, Add to Playlist, Download, Dislike, Queue. Repeat left of Previous, Shuffle right of Next.  |
| Now Playing: names under the footer's buttons | Not taken                | The icon alone.                                                                                             |
| Now Playing: the cover edge to edge           | Rejected                 | Compared on the canvas with several albums. It crops the text on covers and looks washed out in light mode. |
| Now Playing: the lyric line on the scrubber   | Not taken                |                                                                                                             |
| Now Playing: "Playing from" in the header     | Accepted (#2803)         |                                                                                                             |
| Queue: Up Next split by where songs came from | Accepted in part (#2804) | Only an "Added by you" section, no other divisions.                                                         |
| Queue: the next song with two swaps           | Not taken                |                                                                                                             |
| Queue: choosing what comes next               | Not taken                |                                                                                                             |
| Queue: a History that recovers songs          | Not taken                |                                                                                                             |
| Related: New first                            | Not taken                | Related stays as it is.                                                                                     |
| Related: the artist in place                  | Not taken                |                                                                                                             |
| Related: a trail                              | Not taken                |                                                                                                             |
| Related: Library fallback                     | Not taken                |                                                                                                             |

## Genres by family (2026-12-25, spec #2854)

Eight mock-ups over three rounds, for a Genres list that grew long once songs had precise genres.

| Idea                                                   | Verdict          | Notes                                                                                            |
| ------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------ |
| Families that unfold, each with its bar split by genre | Accepted (#2856) | Shades of the primary colour. The chevron is an exception: nothing else says that a row unfolds. |
| A button that switches families and every genre        | Accepted (#2856) | On the count line, in place of the "Songs" head. The desktop has both too (#2857).               |
| Genres as tags                                         | Rejected         |                                                                                                  |
| Families as blocks                                     | Rejected         |                                                                                                  |
| Families as shelves                                    | Rejected         |                                                                                                  |
| Big letters                                            | Rejected         |                                                                                                  |

## Song Details (2026-12-25, spec #2876)

| Idea                                                              | Verdict          | Notes                                                                                                                      |
| ----------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Edit Song becomes Song Details: genre, family, plays, dates, file | Accepted (#2879) | One card for what Wave knows of a song. A tap goes where a value leads, and "(probable)" marks a genre Wave isn't sure of. |

## Stats (2026-12-25, spec #2903)

Accepted together, with their screens approved on the canvas. #91, the period's total, was accepted before.

| Idea                                                         | Verdict          | Notes                                                                                      |
| ------------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------ |
| Bars of time listened under the period's total               | Accepted (#2905) | A tap opens Listening History there.                                                       |
| A genre's bar opens its songs and artists                    | Accepted (#2906) | Replaces "no tap action" on Genres.                                                        |
| A stats page for each song                                   | Accepted (#2907) | Opened by a Stats button in Song Details, not a new menu row.                              |
| Songs: most skipped, with Dislike                            | Accepted (#2908) |                                                                                            |
| Songs: heard to the end                                      | Accepted (#2908) |                                                                                            |
| Songs: on repeat                                             | Accepted (#2908) |                                                                                            |
| Songs: played a lot, then dropped                            | Accepted (#2908) |                                                                                            |
| Songs: personal classics                                     | Accepted (#2908) |                                                                                            |
| Habits: a map of weekday by hour                             | Accepted (#2910) |                                                                                            |
| Habits: a calendar of the year                               | Accepted (#2910) |                                                                                            |
| Habits: days in a row with music                             | Accepted (#2911) |                                                                                            |
| Habits: records                                              | Accepted (#2911) |                                                                                            |
| Habits: top songs of each part of the day                    | Accepted (#2911) |                                                                                            |
| Discovery: how much was new                                  | Accepted (#2909) |                                                                                            |
| Discovery: artists discovered, and the song that led to each | Accepted (#2909) |                                                                                            |
| Discovery: where plays come from, with the share skipped     | Accepted (#2909) | It also measures Wave's goal, by source.                                                   |
| Taste and Library: genres month by month                     | Accepted (#2913) |                                                                                            |
| Taste and Library: plays by decade of release                | Accepted (#2912) |                                                                                            |
| Taste and Library: a musical age                             | Accepted (#2912) | Just the number, with no sentence. The owner chose the 18-year curve among those compared. |
| Taste and Library: how much of the Library was heard         | Accepted (#2913) | With what was never played, to play it.                                                    |
| Taste and Library: the phone, the car and the computer       | Accepted (#2913) |                                                                                            |

## Stats' main screen (2026-12-26, #2952)

The owner opened 2.44.0 and couldn't find the new pages, four rows at the very end. Designed with the owner on an HTML mock.

| Idea                                                            | Verdict          | Notes                                                                   |
| --------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------- |
| Rows to the pages after every ranking                           | Rejected         | Nobody scrolls that far. Only Songs and Taste and Library are rows now. |
| The best charts on the main screen, each title opening its page | Accepted (#2952) | A chevron at the title's end.                                           |
| One Most played with Songs, Artists and Albums toggles          | Accepted (#2952) | Replaces three sections with See all.                                   |
| Pages for Time listened and Genres                              | Accepted (#2952) | Genres in 12 months moved there from Taste and Library.                 |

## Ideas from @LeoPerez8 (2026-12-20, pending evaluation)

- Automatically sync liked songs and playlists with YouTube Music.
- Improve the recommendation engine for Other orbits and DJ's Jam mode together. Accepted in
  part (2026-12-28, #3106). Other orbits follows the selected person alone and reuses Jam's
  strong-match rule. Reuse the Magic Queue loading line and five placeholders (#3038), then
  show the batch once. The owner ruled out ongoing refinement and kept taste blending in Jam.
- Refresh all three Magic Queue pages when the user pulls down to refresh Home. Accepted
  (2026-12-25): the row's own button still refreshes only the page in sight.
- ~~Improve how Magic Queue identifies genres and subgenres and uses them to recommend songs.~~ Completed (#3038), confirmed by the owner on 2026-12-28.

## Orbits (2026-12-27, #3011)

**Accepted.** Use the playing song’s highlight colour for live names and the entire Listening
now line. Fit the wave directly under each live name, as it sits under a playing song title.
The owner chose one wave per person and rejected repeating it under the song title.

## Round 9 (2026-12-26, a shorter Home)

Home has 17 configurable sections. The first question for each is what the listener
can do here that they cannot do just above it. The owner wants Community playlists removed from Home because it serves no purpose there. The owner approved 13 ideas, including H14 revised to keep the 3×3 grid, and rejected seven.
Some are alternatives. Keep existing arrangements until the owner opts in, including
hidden sections and the order of people. Keep music playable in place.

The owner chose the same 3×3 grid with captions inside the artwork for both sections. DJ needs its own component. The owner found an icon too small for the feature and removed the Edit button. Tapping the card opens the selection, apart from Play. DJ handles editing through its existing screen. Refreshing a page belongs by its page indicators below the grid. Beside DJ it looked like it changed the DJ, and sliders suggested settings. The profile strip opens a searchable list through All. Choosing a person changes the grid. Play from a tile. The owner removed the separate Play orbit button.

**DJ follow-up.** Three Canvas variants use Recap artwork with hues from the selected artists' album covers instead of a record. A has a diagonal band, B is a compact strip with a round play button and C has a panoramic crest. D blends the first artist’s portrait into the Recap artwork and samples all three hues from that same photo. The owner rejected blending the face into the artwork and asked for a separate circular photo over the waves. The owner preferred the circle but found the crossing waves too prominent. The owner preferred the softer single wave but felt the portrait got lost. The next study enlarges the portrait from 108 to 136 px, aligns its margins with the text and adds a fine rim sampled from the photo. A follow-up study keeps the portrait proportion while reducing card height to 144 px, fitting names on one line and softening the outline to avoid suggesting a separate action. The owner flagged the reach to Play with the right thumb. The revised mock moves the portrait left and gives Play the lower right, with a 48 px button and 6 px of extra hit area. The next study replaces the diagonal wave with subtle ripples centered on the portrait, interleaving fine vinyl grooves and wider rings that fade toward the text. The owner approved the concentric direction and requested more amplitude and subtle motion. The animated mock expands the rings outward over 6.5 seconds with a stationary portrait and fine grooves. It starts paused with reduced motion enabled. The owner then requested a continuous spiral to evoke a record groove. The new mock rotates a logarithmic spiral clockwise once every 6.5 seconds while the portrait stays still. The owner rejected the two-color groove and asked for a subtler single color. After reviewing the softer spiral, the owner preferred the last static design. The full Home study restores the concentric waves and fine grooves with no motion. The owner rejected both a single circular frame and intersecting ripples for Jam. The owner approved FDM-style contours following the combined silhouette at successive offsets without crossing, and requested overlapping avatars. The next mock overlaps adjacent faces by 12 px at the reference size. The study shows two people diagonally, three in an overlapping triangle with the lower avatar in front, and four in a grid for a six-person Jam. The owner requested the same wave scale as the artist card. Jam now uses the same five bands, outward spacing, fine grooves and fade measured from the overlapping silhouette. A color study uses the listener’s primary for Play in both modes, the artist portrait palette for DJ and the listener’s secondary for the Jam background and contours. The owner chose white Play in both modes, retaining the portrait palette for DJ and secondary contours for Jam.

**Approved DJ direction (#2975).** The owner dropped the waves. Mirror the existing overlapping photo fan on the left, keeping its sizes and clipping. Keep the Artists and Jam switch visible, a one-line selection summary and a white Play button on the right. Use the artist palette or the listener's secondary highlight for the background. The rest of the card opens DJ directly.

### Fewer sections

| ID  | Idea                              | What changes                                                                                                                                             | Verdict  |
| --- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| H01 | One Most played                   | Switch between Songs, Albums and Artists in place, as in Stats. Keep each ranking intact.                                                                | Accepted |
| H02 | One Playlists shelf               | Switch between From your library and Made for you. Remove Community playlists from Home and its editor. Omit empty sources and remember the last choice. | Accepted |
| H03 | One orbit at a time               | Pick yourself or another person by photo above nine songs. Keep the selected person clear. Start playback from the grid.                                 | Accepted |
| H04 | One place for new albums          | Switch between releases by followed artists and recent Library additions. Keep release dates distinct from dates added.                                  | Rejected |
| H05 | Standalone DJ                     | The owner replaced the compact launcher. Show the selection on a dedicated card. The owner dropped the extra selection sheets.                           | Accepted |
| H06 | Artist mixes beside their artists | Offer the mix under its artist in Most played artists. Keep the standalone shelf available for mixes outside that ranking.                               | Accepted |

### Less repeated music

| ID  | Idea                                      | What changes                                                                                                                              | Verdict  |
| --- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| H07 | Favorites as a filter                     | Filter Recently played to starred songs from listening history. Keep the full Favorites collection in Library.                            | Rejected |
| H08 | Give Orbit a time frame                   | Show “Last 14 days” by the grid and “All time” by Most played so the same song in both has an explanation.                                | Rejected |
| H09 | Different covers on the first swipe       | In flexible suggestions, move albums or playlists already visible above behind unseen ones. Keep history and rankings in order.           | Rejected |
| H10 | One tile per release                      | When a followed release also appears in recent additions, show it once with its Library status in a combined feed. Alternative to H04.    | Rejected |
| H11 | Collapse near-identical mixes             | When two artist mixes share eight of their first ten songs, put both names on one card with a choice of mix.                              | Rejected |
| H12 | Leave the current song to the mini player | Omit a standalone current song from the Home history preview while it plays. Keep its source album, playlist or mix and the full history. | Rejected |

### Make sections easier to tell apart

| ID  | Idea                          | What changes                                                                                                                               | Verdict  |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| H13 | Six recent shortcuts          | Replace the mixed carousel with two columns of three compact covers and names. Swipe for the next six.                                     | Accepted |
| H14 | Magic Queue in a 3×3 grid     | Keep nine songs per page. The owner superseded the Related layout. The mock places captions over the artwork.                              | Accepted |
| H15 | One Stats highlight           | Replace six totals with this week's listening time and a seven-day bar chart. Tap the title for Stats.                                     | Accepted |
| H16 | Lead with the next show       | Show the nearest ticket in full with the number of later shows on its stub. Swipe for the rest.                                            | Accepted |
| H17 | Give smart playlists a reason | Use the caption for the rule behind each playlist, such as “Added this week”, using its actual criteria. Keep counts on the playlist page. | Accepted |

### Keep Home short over time

| ID  | Idea                             | What changes                                                                                                                                                    | Verdict  |
| --- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| H18 | Home preset with a standalone DJ | Offer Recently played, DJ, Magic Queue, releases from followed artists, Playlists, Orbit and Most played in that order. Preview before applying and allow undo. | Accepted |
| H19 | Leave new sections in the editor | Once someone customizes Home, put future additions under Not on Home with a New label until they choose them.                                                   | Accepted |
| H20 | Show the cost of each section    | In Edit Home, show a scaled preview using actual visible content and the mini player as the fold. Drag a section to see what fits before scrolling.             | Accepted |

## Mixes and playlists (2026-12-27, #3010)

**Accepted.** The owner found the filled pill too prominent and the gap below Magic Queue too
large. Bring the next heading closer while keeping the footer easy to tap. Left-align the two
tab labels and let a thin accent underline follow a swipe across the grid. Tapping a tab also
switches lists. Keep each list's page and the section's height so returning to a list preserves
the listener's place.

## Mixes and playlists as pages (2026-12-30, #3225)

**Accepted.** The release mixes lose the play badge and open a page, like the other mixes. Your
playlists lists every playlist by plays of all time, six per page. The owner moved the page dots
from under the grid to the right end of the tab row, and asked for Refresh and the dots to animate
in and out: a short slide from the right edge with a fade.

## DJ on Home (2026-12-27, #3017)

**Accepted.** Use the theme surface in Artists and Jam so the photos carry the colour.
Keep the overlapping portraits, a neutral switch and the white Play button. The background
stays the same when the first artist or the mode changes.

## Home, DJ and All orbits refinements (2026-12-27, #3033)

**Accepted focused proposals.** On DJ, use a neutral Artists / Jam switch so the primary colour
can mark the chosen artists and Play. In All orbits, keep the listening colour and wave under a
person's name whether or not that person is selected; show the selection check separately. Give
all four Most played choices the thin accent underline used by Mixes and playlists.

**Accepted Home gallery proposals.**

| #   | Screen           | Verdict  |
| --- | ---------------- | -------- |
| 1   | Library          | Accepted |
| 2   | Playlists        | Accepted |
| 3   | Search           | Accepted |
| 4   | Artist           | Accepted |
| 5   | Album            | Accepted |
| 6   | Smart playlist   | Accepted |
| 7   | Mixes            | Accepted |
| 8   | Related          | Rejected |
| 9   | History          | Accepted |
| 10  | Followed Artists | Accepted |
| 11  | Downloads        | Accepted |
| 12  | Library Health   | Accepted |
| 13  | Duplicate songs  | Accepted |
| 14  | Rules editor     | Rejected |
| 15  | Appearance       | Rejected |
| 16  | Accounts         | Accepted |
| 17  | Collaboration    | Accepted |
| 18  | Music folders    | Accepted |

## Long-press menu (2026-12-27, #3028)

The owner approved the revised mock with the compact heading at both heights.

| Idea                                                          | Verdict      |
| ------------------------------------------------------------- | ------------ |
| 1. Tint the heading from artwork                              | Accepted     |
| 2. Tap the cover to enlarge it                                | Accepted     |
| 3. Keep a 44 dp cover beside title and artist at both heights | Accepted     |
| 4. Separate action groups without titles                      | Accepted     |
| 5. Choose and order song shortcuts                            | Accepted     |
| 6. Hold, slide and release to choose                          | Not selected |
| 7. Toggle favorite, dislike, shuffle mode and repeat in place | Accepted     |
| 8. Return from pickers to the same place                      | Not selected |
| 9. Show queue position and copies                             | Not selected |
| 10. Name the playlist and show the file size for deletion     | Accepted     |

## 2026-12-28 · Automatic continuations (#3110)

**Accepted.** Use the Magic Queue loading line and placeholders for all automatic continuations.
Keep preparation silent while songs remain ahead. Show the indicator only if suggestions are
still pending on the last song. Publish the batch once without later refinement.

## 2026-12-27 · Magic Queue opening (#3038)

**Accepted.** Check the first five recommendations before showing them. Keep the seed playing.
Under the existing heading, a small equalizer and changing lines about the song or artist accompany
five placeholders, then the first five songs while the rest of the radio competes for a place.
The owner preferred playful, rotating copy to a single loading message. The indicator leaves when
the songs settle. See the three `up-next-magic-*` [canvas states](canvas.md).

## 2026-12-28 · Storage (#3061, #3062)

**Accepted.** In Settings › Library, put Wave, Songs and Free below the Music folders note.
Tap the row for a read-only breakdown of the app, local songs and internal storage.

**Rejected.** A storage summary on the Library browsing tab. Keep it with folder settings.

## 2026-12-28 · Underlined tabs (#3091)

**Accepted.** Use the Mixes and playlists row for every underlined tab on mobile. Keep its
left alignment, type, spacing, rounded accent line and distance to the content below.

## 2026-12-28 · React Bits motion studies

The owner reviewed six studies on the Canvas branch `feat/react-bits-motion-canvas`.

- Rejected the aurora on song changes and the 3D cover tilt. The tilt would be hard to distinguish from a scroll.
- Approved sparks on the favorite star and the double-tapped cover (#3119), and movement in Up Next (#3120).
- Keep Mixes and playlists as it is. Save the stack for another use. Rediscovering once frequently played albums is a suggestion awaiting a verdict.
- Rejected the initial Stats chart. Approved the revised listening curve (#3141). It rolls the numbers to the selected day’s time and the cumulative time through that day, returning to the weekly total on release or pointer exit.

## 2026-12-29 · Now Playing interactions (#3148)

- Approved the original Wave scrubber curve with a local response to drag speed.
- Approved the revised artist stack (#3151). Keep the names beside the overlapping portraits. The portraits separate into a compact glass picker and return to the credit on dismissal, leaving the player in place.

## Recap posters (#3157, 2026-12-29)

Rejected as too close to the existing design. Keep three manually paged 9:16 posters and use the same composition for sharing. Carry the same artwork position through the liquid reveal. The summary fans up to three song covers above listening minutes, rankings, longest streak and leading genre. The artist poster pairs a circular portrait and related covers with time, plays, discovery count and up to three discoveries. The album poster pairs the record and its plays with the period's peak hour and busiest weekday. Omit missing highlights. The private Canvas captures for approval stay in the owner's thread.

Second study, pending review. A vinyl record enters from the right on the light summary. The artist fills the frame above the name and discovery credits. A record slips out of the album sleeve against the iridescent field. Period and Wave mark stay at the top throughout. Wider posters and three short segments keep manual navigation and the liquid transition.

The owner requested full-screen cover viewing on tap and an animated study of the liquid transition, with room for additional cards. The private six-card prototype adds top song, listening habits and discoveries. A tap opens the full artwork, while the expand control opens the entire poster. Playback in the prototype demonstrates the motion only. Pending owner review.

The owner kept six cards, requested denser listening data including musical age, rejected the animation button, and requested full-screen paging with sound and sharing restored. The next private study is manually paged. Discoveries sit with the artist, leaving a card for all-time musical age and release decades. Monthly minutes sit with habits. A tap on artwork opens it, and swiping there continues through the posters. Sharing exports the selected poster without controls. Pending review.

The owner specified that full screen hides every control and page indicator. One tap anywhere exits to the current card. A horizontal swipe changes cards while staying in full screen. Sound and sharing remain available in the regular viewer.

The owner approved the six-card study with tap to exit full screen and swipe to change posters. It replaces the first two studies for implementation.

## Home concert ticket stack (#3180)

The owner chose a single stack with a fixed date column and rejected tearing and rotation on hold. Swiping anywhere on the ticket moves it to the back. The revised Canvas study is pending approval.

The owner rejected the small portrait and the standalone HTML mockup. The revised Wave Canvas study uses the Home component with a large inset portrait, a name and date footer, and a perforated right stub matching the React Bits Tear Ticket reference. Pending review.

The owner flagged the tinted ticket colour. The current Canvas study uses the reference graphite with neutral text and barcode ink, scoped to tickets. Pending review.

The typography pass groups the weekday with the date and moves them below the artist at larger text sizes. The stack now exposes only the upper edges of the rear tickets. Checked in Canvas with sample shows, including 150% and 200% text. Pending review.

The owner approved the refined ticket stack for Android. The original tearing gesture and standalone HTML study were rejected.

## Home concert ticket motion (#3203)

The owner approved the Canvas ticket study with a slightly tilted front, two tickets angled in opposite directions behind it and a visible return arc underneath. The next ticket accepts a swipe as soon as the previous swipe ends. Keep the date under the artist, the festival above the city and the eye-off button over the portrait with Undo for one ticket. The early study that ignored touches during the return was rejected.

## Concert ticket tilt on hold (#3335)

The owner asked for the lean of React Bits' Tear Ticket, without its tearing: the held front ticket tilts towards the finger. The long-press menu goes, and an artist button sits beside the eye-off one. The owner approved the Canvas study, `/?db=empty&state=home-ticket-tilt`.

## New stamp on concert tickets (#3219)

The owner chose a tilted stamp on the ticket's stub over a pill on the portrait and a word beside the date. A stamp in the primary colour was tried and rejected for plain black and white contrast. New tickets go on top of the seen pile, and each keeps its stamp until the owner interacts with that ticket.

## Motion studies for playback, history and Stats (#3239, 2026-12-30)

The owner approved the interactive studies attached to #3239 for one Android release. The approved moments are the
mini player opening from its thumbnail, theme colour spreading from the swatch with artwork
unchanged, History following its visible date across midnight, period rankings moving matching
entries while labels stay fixed, selection checks, period and tab changes, filters, and settings
rows opening. Search crossfades in place, a queue entry opens space and fades in, and main tabs
travel 8 dp. The playing wave pulses; queue rows shuffle around the current song; lyric verses
assemble into a share card; a playlist mosaic assembles from its covers; recognition reveals the
matched cover; DJ gathers portraits; downloads draw their check; albums carry their palette;
translations make room around the anchored verse; lyric seeking pulses at the destination; and
pinned playlists move into their group. Discovery ranks and expansion move in place; Habits and
Taste data appears in reserved space; Look states crossfade and YouTube Music settings resize.

**Rejected:** a new Magic Queue effect, the eclipse or timer, and an album-only favorite. Keep the
existing track favorite response. Search's in-place crossfade, a queue entry that opens space and
fades in, and 8 dp of main-tab travel are approved replacements tracked in #3245 and #3241.
Suggestion travel remains conditional on #3248.

## Signature transitions and motion coverage (2026-12-30)

The owner approved the first nine studies below and rejected the tenth, pull to refresh drawing the
Wave line. A reading of the code found 314 visible changes that still snap and 228 that
animate; `docs/motion-coverage.json` lists them. Ten interactive studies over private captures were
shown in the owner's thread: Now Playing's cover landing in the Lyrics and Queue header; an artist's
portrait growing into the page photo; the search glyph travelling into the field (it would replace
the approved 8 dp tab travel for Search only); a held song's cover rising into its menu; a song's
cover joining the chosen playlist's mosaic; selection spreading from the held row while the mini
player becomes its actions; a genre's name, count and bar becoming the page header; the Recap card
growing into the first poster; a Habits day opening into History; and pull to refresh drawing the
Wave line.

The owner asked for more of the same kind and approved all eight further studies. The first is
the owner's own idea: tapping an artist in DJ sends three similar artists out from behind it, each
sliding to its place while the rest of the grid slides to its new one. The others: accepting a
playlist invite folds the bar into your picture, which joins the members; an accepted party request
travels to its place in Up Next; a genre family's bar splits into its genres; the tapped podium bar
grows into the genre page's header; Home's seven bars spread into the Stats curve; the cover lands
in the Share Song card; and a Look's card grows into the whole app. Left without a study because
they are rarely seen: duplicates folding into the kept copy, Timeline's Before and After in one
list, and tabs travelling after an edit.

The owner discarded the two mocked studies still open from the React Bits rounds of 29 December
2026: the Undo time line and the stretching DJ and Jam selector.

## Motion studies, rounds three to five (2026-12-30, #3306)

The owner saw interactive studies of the ideas below. What isn't listed as accepted is rejected.

**Progress bar, accepted (#3322).** Straight after the dot at rest, a wave only where a drag, play, a
skip or a reconnection moves it. The packet has three crests, a skip carries the dot past the end,
and the played part keeps its wave while paused.

**Accepted.** In the player: the cover turns in Wave's liquid with Crossfade, always in 2 s and
ending on a beat (#3340); the next song rises to the Queue's header and a removed cover waits in the
toast (#3328; the rise and the cover's flight were removed, as they could not be made clean, #3358); a lyric line becomes its note's title (#3329); the player lands on the album page
(#3333); a held skip leaves a trail and the lyrics fade at the edges (#3337); a party request flies
as a paper plane (#3341). In lists and Search: rows walk to a new order, only without a performance
cost (#3330; it had one on long lists, so a short fade took its place, #3358); the sort highlight slides and a swiped row shows its limit (#3338); a curve on every
side index (#3343); a chosen filter comes to the front with the others in sight (#3331); the
artist completes itself and Recognize grows from its button (#3339); a playlist opens from its
mosaic and a Library row becomes its page (#3332); offline, playable songs rise in Wave's own lists
(#3327). In Stats and Settings: a decade's bar opens into covers (#3326), an hour opens into its
songs (#3324), a label follows the finger over the hour map (#3344), the Recap hour on a station
board (#3342), storage's ring unrolls and music folders branch out (#3345), and each correction
shows on its row (#3346). On opening, the logo's wave becomes the mini player (#3325).

**Rejected.** The light landing on the sung line, the playing wave jumping between rows, an album
cover colouring as it downloads, an orbit coming from behind its owner, a person joining a running
Jam, twelve months becoming the year, a rail of songs on the held bar, handles on a lyric excerpt, a
magnifier on the cover, covers fanning out of a playlist, a bell on follow, shows on a map, the
Recap cover's back, an accordion of albums, a number to drag, hold to restore, and your own cover in
the Look preview.

DJ's three similar artists pass under their neighbours, not over them as the study drew it.

**Dropped after it was built (2026-12-31, #3358).** Home's seven bars spreading into the Stats curve,
approved in round two. On the phone the bars and the title crossed over Home's songs, and on Back
they lay on top of them. The tapped podium bar growing into the genre's page had the same fault, and
a bright block as wide as the screen: redrawn as a bar that carries its name to the title, it still
cut long names, showed two weights at once and lay over Stats on Back. A decade's bar splitting into
its page's covers (#3326) emptied the screen instead: Taste vanished at the tap, one bar stood on a
blank page, and the songs came 1.2 s later. The owner found it stuttery. All three open with the
usual transition.

## Carousel controls on Home (2026-12-30, #3320)

**Accepted.** One place for a carousel's controls: title on the left, page dots and Refresh at the
right end of the heading, nothing under the grid. Refresh takes the corner, with its drawing flush
with the grid's edge; without it, the dots do. Refresh is an icon everywhere, Mixes and playlists
included. This moves Magic Queue's dots and Refresh out of the footer it had since #3010.
