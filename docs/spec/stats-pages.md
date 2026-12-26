# Stats' total, chart and pages

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections. The rankings,
Recap and what a play counts for are in [stats.md](stats.md).

## Time listened

- **The total (#2905).** Under the period tabs, Stats shows time listened and counted plays, imported ones included. For 7 days, 30 days and 12 months it covers exactly the chart's days or months, and all time covers every play. The rankings under it count back from this moment instead, so they can hold plays of the day or month before the first bar.
- **The chart (#2905).** Under the total, "Time listened" ("Tempo ouvido") has a bar a day for 7 and 30 days, a bar a month for 12 months and a bar a year for all time, today's last. Days, months and years are the phone's local calendar's.
- **Imported plays are in no bar**, since their dates were made up: the bars hold what Listening History lists, and all time starts at the first play with Wave. With only imported plays in the period there is no chart. All time has none either while it is a single year, one bar that says nothing.
- A tap on a bar opens Listening History at its latest play. A bar with nothing heard opens nothing, but a tap on it takes a neighbour within reach, since 30 bars are thinner than a finger.
- Bars take the theme's primary colour. Labels under them thin out at large text and are never cut. Screen readers hear one summary (first and last day, the day with the most and its time) and open each bar by name from the chart's actions.

## A song's stats

**Stats** ("Estatísticas") in a played song's Song Details (story 37c) opens its page (#2907). A song never played has no such button, and no menu has one. Its file's and its streams' plays count as one song, plays removed from Listening History are left out, and the plays are read on the phone alone.

- **Figures.** Plays and time listened over all time, as Song Details counts them (Stats' rankings count a stream heard on another album apart); its place this year ("No ranking deste ano"), by Stats' ranking rule over the calendar year; the most plays in one day, from two up, with the latest such day ("Recorde num dia"); its first and last play ("Primeira vez", "Última vez").
- **Plays by month** ("Reproduções por mês") for the last 12 months, this one last. **When you play it** ("Hora em que mais toca") has a bar for each hour of the day, by the phone's clock. Hours are written as the language writes them ("6 PM", "18h").
- **To the end** ("Até o fim") is the share of plays that finished, of those that ended by themselves or by the listener: early skips and plays left paused count as unfinished, and a play interrupted or still going on doesn't count.
- **Imported plays** count in plays, time and the year's place, as in Stats' rankings, and in nothing about days, months or hours.
- Each of the last three sections needs 5 plays of its own to show.

## Stats' pages

Rows at the end of Stats, under Genres, each open a page of its own (#2903). A page reads nothing before it opens, works offline and sends nothing. It says its period under its title. A list or section with too little to say is left out.

- **Songs** ("Músicas", #2908). Five short lists over the last 12 months, each of up to 5 songs. Imported plays don't count here, since their dates are made up, and neither do plays removed from Listening History. Days and months follow the phone's local time.
  - **Most skipped** ("Mais puladas"): 5 plays or more, half or more of them skipped, the highest share first. Each row has Dislike, with Undo on its toast. The thumb fills once the song is disliked and a tap then removes the dislike. The song stays on the list either way, so the rows don't move under the finger.
  - **Heard to the end** ("Ouvidas até o fim"): 10 plays or more, 90% finished.
  - **On repeat** ("No repeat"): 5 or more counted plays in one day. The row gives the song's best day.
  - **Old flames** ("Paixões que passaram"): 10 or more counted plays within 60 days, and none in the last 90 days. The row gives the plays of its best 60 days and the months they fall in.
  - **Personal classics** ("Clássicos pessoais"): counted plays in 6 different months or more. The current month and the same month a year ago are one, so no song says 13.
  - **Skip and finish shares** read every play that ended by itself or by the listener, uncounted ones included, since a skip in the first 15 seconds isn't a counted play. A play stopped while paused is in the total and is neither skipped nor finished. An interrupted play isn't in the total.
  - **Rows** say why the song is there in place of its artist; TalkBack says both. They play their list, open the song's menu and select as a ranking's rows do.
- **Discovery** ("Descoberta", #2909). The last 30 days, whatever period Stats shows.
  - **New and known.** How many songs were new, and the share of plays they took. A song is new when its first counted play ever falls in the period. The plays shared out are Wave's own.
  - **Artists discovered.** Up to ten artists whose first counted play ever falls in the period, credited and ranked as Stats ranks them, each with its plays and the song that led to it. One with no play in the period's last quarter reads "then stopped" instead of the song. Rows open and offer menus as Stats' artists do.
  - **Imports.** A song or artist with an imported play was known before, whatever date the import gave that play.
  - **Where your music comes from.** The five largest sources by counted plays, each with the share skipped from it. The skipped share reads its plays by the rule of **Skip and finish shares** above. The sources are Magic Queue (another account's orbit included), DJ (Jams included), mixes (Discover's, Related, New from Artists You Follow), playlists (smart ones included), albums, artist pages, the songs list, Search (with the queue a Search tap starts) and Other, which holds songs lined up by hand, Home's lists, Favorites, genres, Stats and Listening History. A mix played again from Recently played counts as that mix.
  - **Too little to say.** Both shares need 10 counted plays, and New and known also needs some of each. A section without enough is left out; with none left, the page says there weren't enough plays.
