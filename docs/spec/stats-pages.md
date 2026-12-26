# Stats' total, chart and pages

Part of [Wave's spec](../spec.md), which has the glossary and the map of sections. The rankings,
Recap and what a play counts for are in [stats.md](stats.md).

## Stats' main screen

From the top (#2952): Recaps, the period tabs, the total, **Time listened**, two cards (**Taste and Library**, **Songs**), **Most played**, **Genres**, **Map of hours** and **Discovery**.

- **Titles.** Each section's title but Recaps' ends in a chevron and is one button that opens its whole page; TalkBack says which. A section the tabs don't move says its period beside the title.
- **The two cards (#2959).** Side by side, each a button that opens its page and says one fact from it, whatever the tabs say. Taste and Library says the musical age, else the share of the Library heard, else the decade heard most. Songs says the first song of its first list and why it is there. They are read after the rest of the screen, in room kept for them.
- **Most played** ("Mais tocadas"). The first five songs, artists or albums, by its toggles. Stats opens on Songs, and the choice holds across periods while the screen is open. Switching keeps the section's height, five rows' however short the ranking. A tap on a song queues the ten songs read for it. Its page has the period tabs and the same toggles, fixed over a list of up to 100 entries. Artists and albums are read once chosen.
- **Map of hours and Discovery.** Habits' map and Discovery's New and known, read only as they come near the screen. With too little to say, a row opens the page in the chart's place.

## Time listened

- **The total (#2905).** Under the period tabs, Stats shows time listened and counted plays, imported ones included. For 7 days, 30 days and 12 months it covers exactly the chart's days or months, and all time covers every play. The rankings under it count back from this moment instead, so they can hold plays of the day or month before the first bar.
- **The chart (#2905).** Under the total, "Time listened" ("Tempo ouvido") has a bar a day for 7 and 30 days, a bar a month for 12 months and a bar a year for all time, today's last. Days, months and years are the phone's local calendar's.
- **Imported plays are in no bar**, since their dates were made up: the bars hold what Listening History lists, and all time starts at the first play with Wave. With only imported plays in the period there is no chart. All time has none either while it is a single year, one bar that says nothing.
- A tap on a bar opens Listening History at its latest play. A bar with nothing heard opens nothing, but a tap on it takes a neighbour within reach, since 30 bars are thinner than a finger.
- Bars take the theme's primary colour. Labels under them thin out at large text and are never cut. Screen readers hear one summary (first and last day, the day with the most and its time) and open each bar by name from the chart's actions.
- **Its page (#2952)** has the period tabs, the total, the average a day, month or year, a taller chart and the five days, months or years with most music, each opening Listening History there. The average is of the bars alone, silent ones included, from the first bar or the one with Wave's first own play ever, whichever is later. So it leaves out imported plays and the time before Wave.

## A song's stats

**Stats** ("Estatísticas") in a played song's Song Details (story 37c) opens its page (#2907). A song never played has no such button, and no menu has one. Its file's and its streams' plays count as one song, plays removed from Listening History are left out, and the plays are read on the phone alone.

- **Figures.** Plays and time listened over all time, as Song Details counts them (Stats' rankings count a stream heard on another album apart); its place this year ("No ranking deste ano"), by Stats' ranking rule over the calendar year; the most plays in one day, from two up, with the latest such day ("Recorde num dia"); its first and last play ("Primeira vez", "Última vez").
- **Plays by month** ("Reproduções por mês") for the last 12 months, this one last. **When you play it** ("Hora em que mais toca") has a bar for each hour of the day, by the phone's clock. Hours are written as the language writes them ("6 PM", "18h").
- **To the end** ("Até o fim") is the share of plays that finished, of those that ended by themselves or by the listener: early skips and plays left paused count as unfinished, and a play interrupted, started again or still going on doesn't count.
- **Imported plays** count in plays, time and the year's place, as in Stats' rankings, and in nothing about days, months or hours.
- Each of the last three sections needs 5 plays of its own to show.

## Stats' pages

Stats' titles, cards and rows open these pages (#2903). A page reads nothing before it opens, but for those whose chart or card comes near the screen, works offline and sends nothing. It says its period under its title, and an open one moves on to the new day after midnight, or as Wave comes back to the screen. A list or section with too little to say is left out.

- **Songs** ("Músicas", #2908). Five short lists over the last 12 months, each of up to 5 songs. Imported plays don't count here, since their dates are made up, and neither do plays removed from Listening History. Days and months follow the phone's local time.
  - **Most skipped** ("Mais puladas"): 5 plays or more, half or more of them skipped, the highest share first. Each row has Dislike, with Undo on its toast. The thumb fills once the song is disliked and a tap then removes the dislike. The song stays on the list either way, so the rows don't move under the finger.
  - **Heard to the end** ("Ouvidas até o fim"): 5 plays or more, 80% finished.
  - **On repeat** ("No repeat"): 3 or more counted plays in one day. The row gives the song's best day.
  - **Old flames** ("Paixões que passaram"): 10 or more counted plays within 60 days, and none in the last 90 days. The row gives the plays of its best 60 days and the months they fall in.
  - **Personal classics** ("Clássicos pessoais"): counted plays in 6 different months or more. The current month and the same month a year ago are one, so no song says 13.
  - **Skip and finish shares** read every play that ended by itself or by the listener, uncounted ones included, since a skip in the first 15 seconds isn't a counted play. A play stopped while paused is in the total and is neither skipped nor finished. An interrupted play isn't in the total, and neither is a restart: a skipped play whose next play on the same device, begun within 6 hours of its start, is of the same song (Previous, or a seek to the start, even after a long pause). The phone and the car are one device here.
  - **Rows** say why the song is there in place of its artist; TalkBack says both, with the plays in full ("14 plays on November 3"). They play their list, open the song's menu and select as a ranking's rows do.
- **Genres** ("Gêneros", #2952). The period tabs, the podium and every genre family with its share, each opening its page.
  - **Genres in 12 months** ("Gêneros em 12 meses", #2913). Each of the last 12 calendar months as one full column: the three largest genre families of the year, and the rest as Other. A month without plays stays empty. It needs 10 plays, in two months or more. A screen reader hears one sentence for the whole chart.
- **Habits** ("Hábitos", #2910, #2911). This calendar year, but for the map of hours and a run of days that began before it, from Wave's own counted plays. A play belongs to the local day and hour it started in.
  - **Map of hours** ("Mapa de horas"): the last 12 months, whatever the year, by weekday and two hours of the day, Monday first, brighter with more time. The line over it names the hour listened most. A tap on a square says under the map how long and which artist most. It needs 7 days with music, as do Records and Parts of the day in the year.
  - **Your year, day by day** ("Seu ano, dia a dia"): a square a day up to today, half a year to a grid; July on shows from July 1. A tap on a day opens Listening History at its latest play. A tap on a silent day takes the nearest day with music within reach.
  - **Streak** ("Sequência"): the run of days going on, up to today or, while today has no music, yesterday, and the longest that touches this year. Both show at full length, days of last year included; one that ended last year doesn't count. A run is 2 days or more, and shows even while the year has too little for the rest of the page.
  - **Records** ("Recordes"): the day with the most music, the longest session and the most plays of one artist in a day, from 5 up, each with its day. A session is plays with less than 30 minutes from one's end to the next one's start; it shows its time listened and the day it began.
  - **Parts of the day** ("Cada parte do dia"): the five songs played most in the morning (6 to 12), afternoon (12 to 18), evening (18 to 0) and small hours (0 to 6). A part with no songs has no tab. Rows act as a ranking's do.
  - **Screen readers** hear one summary for each grid and move over its squares as on a slider, each by name; a double tap opens the one they are on.
- **Discovery** ("Descoberta", #2909). The last 30 days, whatever period Stats shows.
  - **New and known.** How many songs were new, and the share of plays they took. A song is new when its first counted play ever falls in the period. The plays shared out are Wave's own.
  - **Artists discovered.** Up to ten artists whose first counted play ever falls in the period, credited and ranked as Stats ranks them, each with its plays and the song that led to it. One with no play in the period's last quarter reads "then stopped" instead of the song. Rows open and offer menus as Stats' artists do.
  - **Imports.** A song or artist with an imported play was known before, whatever date the import gave that play.
  - **Where your music comes from.** The five largest sources by counted plays, each with the share skipped from it. The skipped share reads its plays by the rule of **Skip and finish shares** above. The sources are Magic Queue (another account's orbit included), DJ (Jams included), mixes (Discover's, Related, New from Artists You Follow), playlists (smart ones included), albums, artist pages, the songs list, Search (with the queue a Search tap starts) and Other, which holds songs lined up by hand, Home's lists and song cards, opened links, Favorites, genres, Stats and Listening History. A song card's and a link's plays from before Wave told them apart count as Search. A mix played again from Recently played counts as that mix.
  - **Too little to say.** Both shares need 10 counted plays, and New and known also needs some of each. A section without enough is left out; with none left, the page says there weren't enough plays.
- **Taste and Library** ("Gosto e biblioteca", #2912, #2913). Always over all time. Its read never waits for the listener to stop touching the page.
  - **When a song came out.** The first release the listener set or Wave already looked up, else the file's year. A remaster's file year isn't used, and neither is a year before 1900 or in the future. A song with no year is left out of the age and the decades. The page looks nothing up, but follows a date typed or found while it is open.
  - **Your musical age** ("Sua idade musical"). 18 plus the years since the middle of the five release years in a row that weigh most, up to 100. A play weighs more the older its song: 2 for one out this year, one more for each year since, 20 at most, so new releases heard while they are new don't make everyone young. Below 50 dated plays there is no age.
  - **Decades** ("Décadas"). A bar for each decade from the oldest heard, the largest in the strongest shade and its share said above. A tap opens the decade's songs, ranked as Stats ranks songs, with Play and Shuffle. A first decade under 1% of the plays, with an empty one after it, is left out. Below 10 dated plays there is no section.
  - **Library heard** ("Biblioteca ouvida"). How many of the Library's songs with a file have a counted play. **Never played** opens the others by title, with Play and Shuffle; the row is left out once every song was heard.
  - **Phone, car and computer** ("Celular, carro e computador"). A tab for each device with plays: its share of the time, its hours and its top three songs. A play heard with Android Auto connected counts as Car, even when the phone started the queue. A connection reported while the song is playing before it counts can still credit it to Car. A counted play stays on one device, and after disconnection new plays count as Phone. Imported plays count as the phone's unless the account has corrected a recovered stream's device. With one device there is no section.
