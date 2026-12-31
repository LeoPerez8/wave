# Navigation motion

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections.

## Title in Back's row

On the phone, a pushed page with a fixed title opens with that title beside Back (#2072). As the list scrolls, the title shrinks to a compact size; pulling down to reveal Find keeps it full size. Long titles shrink to fit before truncating on one line. Long press and the menu button still open the page's options. Sort sits at the end of the row on Songs, Favorites, a genre and a Library playlist. Library tabs keep their own headers.

## Compact title

On a pushed page whose title sits in its scrolling content, the title appears beside the Back arrow once scrolled past (#873). A Library playlist, a Library album, both artist pages (the Library's and YouTube Music's), a YT Music playlist or album and a Discover mix have it. The genre page's title is already fixed in the header, so it has none.

- **Showing.** Once the large title has fully scrolled out from under the header, the title fades in beside Back; it fades out when the large title comes back, so the two never show at once. It stays on one line. Screen readers reach it only while it shows, as a button with "Goes back to the top" ("Volta ao topo") as its hint.
- **Tapping it** scrolls the list, animated, to where the page opens: head at the top and a hidden Find field still hidden. With Keep Find Field Visible on, the list goes to its top and the field stays pinned. From far down, the list jumps close first and animates the rest, so a playlist of thousands of songs doesn't sweep past blank rows. Under reduce motion it jumps straight there.
- **During a Find query** the head has stepped aside, so the compact title shows wherever the list is and the page stays named. A tap goes to the very top of the results, with the field and its query in view, and keeps the query.

## Shared flights

What a tap and its destination both show (a cover, portrait, title or shape) travels between them as one copy above every screen (#3308).

- **The way back** is the same path. A drag leads it; an interruption turns it round where it is. The tap and the push never wait for it.
- **Without a copy, nothing hides.** With a place missing, its source cut by the screen's edge, mini player or tab bar, or its image not ready in a tenth of a second, the destination fades in.
- **Into a page (#3358)**: Artist, album and playlist pages in [state-changes-pages.md](state-changes-pages.md).
- **The lyrics card** uses it. An album's cover keeps its own opening, under the mini player and tab bar.
