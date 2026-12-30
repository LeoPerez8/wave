# Party Requests

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections.

## Party Requests

From the playing song's menu after Share, or an optional Now Playing slot, start on Wi-Fi or a hotspot. The card keeps Approve Each Request (on by default) and a limit of 1, 2 or 3 pending requests per guest (default 3). The QR replaces the cover and keeps the screen awake while visible. Show Cover and the party pill switch between them; on the Queue or Lyrics the pill brings the QR into view, and it opens the Queue while requests wait, except on the Queue itself. An accepted request goes down to its place in Up Next (see [state-changes.md](state-changes.md)). The menu reopens the QR and offers End with confirmation. The party also ends on network change, app close, 30 minutes paused or six hours total. Guests see the ended state for two minutes before the socket closes.

The QR card is as large as the cover (#2616): what to do, the code in the height left, the link in one field, then End, Show Cover and Share. Its text grows with the system's font size only until a line is full, so no word is cut. The field shows the address without `http://` and copies it whole. Wave confirms with Link copied below Android 13, where the system shows no confirmation of its own. Share opens Android's share sheet with an image of the code, always light and with its quiet zone, and the link as text. The image goes through the same cache folder as the share cards (see "Sharing lyrics"), and neither its name nor the app log holds the link. A party that ends before the sheet opens isn't shared. TalkBack reads the address on the code and the network's name on the field.

The page and Core search ship with the JS bundle. The phone offers its Library, omitting hidden folders, missing files and, when Don't play explicit is on, explicit songs. Guests search in the browser by title, artist and album. Each song has a party-local id, title, credit, album, duration and cover. The optional name and guest id stay in browser storage. A dropped connection keeps the search and retries every ten seconds.

The page shows what plays now with its cover and the next song, then one search that stays at the top while the list scrolls (#2617). Without a search the list is Suggestions, the whole catalogue in its own order; with one it is Results. A state update never moves the list or drops what is loaded. The guest's requests stay in a bar at the bottom: Your requests with their count, up to three covers and the state of the most relevant one (playing, then the nearest in the queue, then waiting). It opens a sheet with every request, its credit and its state. Without requests there is no bar. The ended page lists the requests.

Covers travel in batches (#2615), the rows near the screen first, and a song without one shows a note. A playing song the party doesn't offer (a YouTube Music song nobody searched, a hidden or explicit Library song) gets a random id for its cover alone. It can't be requested or searched, and it goes when the song changes or the party ends. YouTube Music covers go through the phone: it downloads each one within 4 seconds in all and 2 MB, only with YouTube Music on and while Use mobile data for YT Music allows it. The phone keeps covers only until the party ends.

Library matches follow each keystroke. With YouTube Music enabled, a pause in typing or Enter
also sends the search through the host's client. Its results go under the Library ones, without
the recordings already listed and without moving what is on screen. Each guest can search every
three seconds and at most 20 times a minute, inside the shared search allowance. A search typed
too early waits its turn. A full allowance leaves the Library matches, with a line saying YouTube
Music is unavailable. With YouTube Music off the page doesn't mention it. Stream results have the
same public fields and opaque ids as Library songs. Votes, approvals and turns follow the same
rules. A stream that fails before playback shows Declined to the guest.
