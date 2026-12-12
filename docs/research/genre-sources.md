# What each genre source proves, and whether the pilot may use it (#2083)

Reviewed on 2026-12-11 for the genre evidence pilot (spec #2079). The review traces where today's
genre labels come from through Wave's code and spec, and reads each service's published terms. No
request was made to any service's data endpoints, and no importer was built.

The machine-readable version of the verdicts below, with each source's rights, is
`scripts/genre-pilot/sources.ts`.

## The short answer

With what this run has offline, the pilot can't confirm a single new genre. The one source in the
frozen sample is the genre label already in Wave's synced Library, and for a song with a video ID
that label is almost always a copy of Deezer's genre for an album. That makes it one album-level
claim with one origin, which stays provisional however many copies repeat it. The source that
could identify recordings exactly (MusicBrainz core data) is cleared but not in the sample. No
source with clear rights gives a genre for an exact recording.

## What the pilot has offline

The frozen sample (`library.json`, read-only, in `~/.wave/genre-pilot`) is an aggregate of the
synced `songs` rows across accounts. Each row holds the video ID, title, credit, album, duration in
milliseconds, the Library genre label and how many accounts have that row. Nothing else is in it.

So these are **not available in this run**: file paths and the files themselves, every genre value
after the first one in a file's tags, ISRCs, MusicBrainz IDs, Deezer IDs, the phone-local streamed
genre cache, Deezer's answers, MusicBrainz data, audio, and listening data. The pilot reports that
gap and stops there.

## How a genre gets into Wave's synced Library

Three paths write the one `genre` column the sync service stores per song (`apps/sync/src/migrations.ts`):

1. **A scanned file's own tag.** Wave reads title, artist, album, genre and the rest from the
   file's tags (ID3, Vorbis comments, MP4 atoms). A file can carry several genre values; the
   Library keeps them all on the device (`LibraryTrack.genres`, `packages/client/src/db/genres.ts`),
   but sync sends only the main one.
2. **A YouTube Music download.** `ytDownloadTags` (`packages/core/src/ytDownload.ts`) writes the
   genre Fix Song's lookup found, which is Deezer's. Wave takes no genre from YouTube Music. The
   sample only has rows with an 11-character video ID, and the sync service only gets a video ID
   for a downloaded song, so nearly every row in the sample is a download whose genre came from
   Deezer.
3. **Fix Song.** For a song with no genre, Core's `lyricsAndGenre.ts` searches Deezer for the
   track, picks the matched album (the song's own album first, then the closest length) and writes
   that album's _first_ genre into the file. It never replaces a genre the file has.

Wave has no genre editor. A "manual primary" today can only be a tag the listener set in another
program, and nothing in the file or the synced row says whether a human typed it or Fix Song wrote
it from Deezer. The streamed-genre cache (`streamedGenres.ts`) holds Deezer album genres per video
ID on the phone only and never syncs. Genre mix artist profiles (`deezerArtistGenre.ts`) sample
the genres of up to three Deezer releases by an artist; that is artist-level and also stays on
the phone.

## The sources

### Library genre label (synced file tag)

- **Scope.** Whatever the tag's author meant. When Deezer wrote it, the album edition Fix Song
  matched, which can be a compilation or another edition than the song's own (Fix Song prefers
  the own album but falls back to the closest length). Never proof of the exact recording.
- **Origin.** For a downloaded song, Deezer's album genre (see above). For a scanned file, the
  file's tagger: the listener, the store the file came from, or Fix Song (Deezer again). The label
  carries no record of which. Copies of one recording across accounts usually share a download
  path, so many copies agreeing is one Deezer claim repeated, not several sources.
- **Version.** The sync database as read on 2026-12-11 by the aggregate export. The rows carry no
  timestamp for when the genre was written.
- **Rights.** Those of its origin: Deezer's terms (below), which leave a shared catalogue
  unclear. The pilot reads the labels locally, under the sample's authorization, and records these
  rights on every piece of evidence a label gives.
- **Proves.** What the listener's copy says today. Preserved as the baseline choice.
- **Cannot prove.** Anything for other listeners or other copies. It isn't independent of Deezer.
  Its exact recording and edition are unknown.
- **Pilot.** Used, as the one exception to the rule that a source with unclear rights isn't used.
  The exception is narrow. The label is the local baseline, kept and never published or
  overwritten. Inside this private run it is also evidence for another recording, at most one
  album-level claim of origin "Deezer, probably", so it stays provisional. It never confirms a
  genre and never feeds a shared catalogue.

### File tags read from the listener's files

- **Scope, origin, rights.** As above; the synced label is the first of these values.
- **Version.** The file as it is on disk.
- **Pilot.** Excluded: the files aren't in the sample, and reading listeners' files or paths is out
  of bounds. Only the synced first value is available, which is the source above.

### Deezer (open API)

- **Scope.** Album. Wave takes `genres.data[0]` of the matched album (`deezerAlbum` in
  `lyricsAndGenre.ts`); Wave reads no genre from a Deezer track. Artist profiles are artist-level.
- **Origin.** Deezer's catalogue. Its terms don't say who assigns album genres, and the review couldn't
  confirm whether labels, distributors or Deezer's editors do.
- **Version.** Live API, no versioned snapshot. Answers change over time without notice.
- **Rights.** [Deezer API Terms of Use](https://developers.deezer.com/termsofuse), last updated
  27 October 2026. "Content" includes metadata. Section III(4): "The Developer is not authorised to
  extract Content in order to make a separate database or to enable its users to do so", nor to
  make local copies. Section II(d) limits use to non-commercial purposes. A shared genre catalogue
  built from Deezer answers is exactly what III(4) rules out.
- **Proves.** One opinion about an album's broad genre (for example "Pop", "Rap/Hip Hop").
- **Cannot prove.** The genre of one recording on the album, a specific style, or anything
  independent of a Library label that Fix Song or a download copied from it.
- **Pilot.** Excluded as a source of its own: the run is offline, and the terms forbid building a
  database from it. Its claims still reach the pilot through Library labels, where they count as
  one album-level origin and stay provisional.

### MusicBrainz core data

- **Scope.** Exact recording (MBID, ISRCs, length, artist credit), release (an exact edition with
  its tracklist and medium), release group, artist.
- **Origin.** MusicBrainz editors, with a public edit history. It is independent of Deezer, though
  editors sometimes copy from shops or streaming pages.
- **Version.** Dated full dumps and a replication sequence number; a run would pin one dump.
- **Rights.** Core data is CC0 ([Data License](https://musicbrainz.org/doc/About/Data_License),
  [what is core](https://musicbrainz.org/doc/MusicBrainz_Database)): areas, artists, genres (the
  genre list itself), labels, recordings, releases, release groups, works, relationships and URLs.
- **Proves.** That two copies are or aren't the same recording, through an ISRC or MBID, and which
  edition a track belongs to. That is what tells covers, remixes and live versions apart.
- **Cannot prove.** A genre. The core genre entities are a list of names; which recording or
  release has which genre is a tag, and tags are supplementary data (next section).
- **Pilot.** Cleared but unavailable: the sample has no MBID or ISRC, and the run is offline. Not
  used in this run. It is the first thing to add if matching turns out to be the main gap.

### MusicBrainz genre and tag votes

- **Scope.** Recording, release, release group or artist, whichever editors tagged.
- **Origin.** A community folksonomy: any user's votes, counted. Several users copying one website
  are one origin.
- **Version.** Same dumps as core.
- **Rights.** Supplementary data, under CC BY-NC-SA 3.0: "user submitted annotations, tags
  (including genre associations) and ratings". Non-commercial and share-alike; whether that permits
  use in Wave's catalogue is unclear.
- **Pilot.** Excluded: rights unclear for commercial redistribution, and not in the sample.

### Acoustic resemblance and co-listening

Audio features (for example ReccoBeats, see `reccobeats-mood.md`), audio fingerprints and
embeddings say a recording sounds like others. YouTube Music radios, the candidate catalog and
co-occurrence in playlists say people play it alongside others. Neither says what genre it is: a
samba ballad and a bossa track can sound and chart alike, and a playlist mixes genres on purpose.

- **Pilot.** Excluded. They can't confirm a genre on their own, and none is in the sample.

## Not reviewed

Discogs, Wikidata, Last.fm, Spotify and store feeds. None is in the sample, so none is used.

## What this means for the run

The pilot uses one source, the Library label, under the exception above: as the baseline and as
provisional album-level evidence of a single origin. Expect zero newly confirmed genres; the spec counts that as a valid
result. The gap is a source that states a genre for an exact recording with rights that allow a
shared catalogue, plus recording identifiers (MusicBrainz core) to match copies. Neither is in this
sample.

The run's results bore this out: 0 of 1,748 gaps confirmed. See
[`genre-pilot-report.md`](genre-pilot-report.md).
