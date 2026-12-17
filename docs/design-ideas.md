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

## What the owner rejects

- **Textures over the ground.** Noise or grain of any kind, even film grain.
- **Merging the bottom chrome.** The mini player and the tab bar stay separate.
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
