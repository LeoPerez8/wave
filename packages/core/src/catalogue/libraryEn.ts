import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";

const n = (count: number): string => formatNumber("en", count);

/** The kinds of Library list that read on their own (`LibraryReadFeedback`). */
type ReadList =
  | "songs"
  | "favorites"
  | "playlists"
  | "artists"
  | "genres"
  | "albums"
  | "songOrder"
  | "songMatches";

/** The Library's detail pages (`DetailFrame`). */
type DetailNoun = "album" | "artist" | "genre" | "playlist";

/** The Library tab, its lists and detail pages, Find, sort menus and selection mode. */
export const libraryEn = {
  storage: {
    title: "Storage",
    app: "App",
    data: "Data",
    cache: "Cache",
    free: "Free",
    /** What isn't Wave's: other apps, their files and the system. */
    other: "Everything else",
    /** A slice of the storage bar: "Songs · 7%". */
    share: (name: string, percent: number): string => `${name} · ${percent < 1 ? "<1" : percent}%`,
    capacity: "Capacity",
    wave: "Wave",
    local: (count: number | null): string =>
      count === null
        ? "Local songs"
        : plural("en", count, {
            zero: "No local songs",
            one: "1 local song",
            other: `${n(count)} local songs`,
          }),
  },
  /** Under each Library row's list when it has nothing in it. */
  sectionEmpty: {
    playlists: "Make a playlist, then add songs, albums or artists to it from their menus.",
    artists: "Artists appear once Wave has scanned your music.",
    albums: "Albums appear once Wave has scanned your music.",
    songs: "Songs appear once Wave has scanned your music.",
    genres: "Genres appear once Wave has scanned your music.",
    favorites: "Star a song from its menu or from Now Playing to keep it here.",
  },
  noMusicFound: "No music found",
  noAudioIn: (folders: string): string =>
    `Wave didn't find any audio files in ${folders}. Choose the folder your music is in.`,
  chooseMusicFolder: "Choose music folder",
  /** The scan roots in a sentence: "your Músicas folder", "your 3 music folders". */
  oneFolder: (name: string): string => `your ${name} folder`,
  folders: (count: number): string =>
    count === 0 ? "your music folders" : `your ${n(count)} music folders`,
  lookingForMusic: "Looking for music",
  nothingHereYet: "Nothing here yet",
  favoritesFilter: "Favorites",
  noFavoriteAlbums: "No albums with favorite songs",
  noFavoriteArtists: "No artists with favorite songs",
  noSuchSection: "This part of the library doesn't exist.",
  lookingForSongs: "Looking for songs",
  noSongs: "No songs",
  songsAppearAsFound: "Songs appear here as Wave finds them.",
  noSongsIn: (folders: string): string => `Wave didn't find any songs in ${folders}.`,
  noFavorites: "No favorites yet",
  /** Favorites under Last played: its group heads. */
  lastPlayedGroups: {
    never: (count: string) => `Never played · ${count}`,
    played: (count: string) => `Played · ${count}`,
  },
  loadingList: {
    songs: "Loading songs",
    favorites: "Loading favorites",
    playlists: "Loading playlists",
    artists: "Loading artists",
    genres: "Loading genres",
    albums: "Loading albums",
    songOrder: "Loading song order",
    songMatches: "Loading song matches",
  } satisfies Record<ReadList, string>,
  couldntLoadList: {
    songs: "Couldn't load songs. Try again.",
    favorites: "Couldn't load favorites. Try again.",
    playlists: "Couldn't load playlists. Try again.",
    artists: "Couldn't load artists. Try again.",
    genres: "Couldn't load genres. Try again.",
    albums: "Couldn't load albums. Try again.",
    songOrder: "Couldn't load song order. Try again.",
    songMatches: "Couldn't load song matches. Try again.",
  } satisfies Record<ReadList, string>,
  tryAgain: "Try Again",
  searching: "Searching…",
  loading: "Loading…",
  loadingSongs: "Loading songs",
  loadingDetail: {
    artist: "Loading artist",
    genre: "Loading genre",
    playlist: "Loading playlist",
  } satisfies Record<Exclude<DetailNoun, "album">, string>,
  gone: {
    album: "This album is gone",
    artist: "This artist is gone",
    genre: "This genre is gone",
    playlist: "This playlist is gone",
  } satisfies Record<DetailNoun, string>,
  filesGone: "Its files are no longer in your music folders.",
  play: "Play",
  /** Counts on a list's opening line ("12 songs", "3 albums", "52 min"). */
  songCount: (count: number): string =>
    plural("en", count, { one: `${n(count)} song`, other: `${n(count)} songs` }),
  albumCount: (count: number): string =>
    plural("en", count, { one: `${n(count)} album`, other: `${n(count)} albums` }),
  minutes: (count: number): string => `${n(count)} min`,
  /** A bare count, where the row alone says what it counts (Genres). */
  figure: (count: number): string => n(count),
  /** Library › Genres' count of genre families, and its button to the other view (#2856). */
  familyCount: (count: number): string =>
    plural("en", count, { one: `${n(count)} family`, other: `${n(count)} families` }),
  seeGenres: "See genres",
  seeFamilies: "See families",
  /** A list an hour or longer ("36 h 43 min"); Core's `listDuration` picks it. */
  hours: (hours: number, minutes: number): string =>
    minutes === 0 ? `${n(hours)} h` : `${n(hours)} h ${n(minutes)} min`,
  /** A selection's length when a song's is unknown ("at least 31 min"); Core's `selectionHeading`. */
  atLeast: (length: string): string => `at least ${length}`,
  /** Selection mode's heading (Core's `selectionHeading`): "8 selected · 31 min". */
  countLength: (count: string, length: string): string => `${count} ·\u00a0${length}`,
  /** The heading as TalkBack reads it: "8 selected, 31 minutes". */
  countLengthSpoken: (count: string, length: string): string => `${count}, ${length}`,
  disc: (disc: number): string => `Disc ${n(disc)}`,
  /** A multi-disc album's disc head (Core's `discHeadText`): "Disc 2 · 46 min". */
  discLength: (disc: number, length: string): string => `Disc ${n(disc)} · ${length}`,
  /** The head as TalkBack reads it: "Disc 2, 46 minutes". */
  discLengthSpoken: (disc: number, length: string): string => `Disc ${n(disc)}, ${length}`,
  /** The disc head's ⋯ button. */
  discOptions: (disc: number): string => `Disc ${n(disc)} options`,
  /** One disc of an album, as Add to Playlist names what it adds: "Disc 2 of Clube da Esquina". */
  discOfAlbum: (disc: number, album: string): string => `Disc ${n(disc)} of ${album}`,
  /** A length as TalkBack says it, below an hour ("46 minutes"). */
  minutesSpoken: (count: number): string =>
    plural("en", count, { one: `${n(count)} minute`, other: `${n(count)} minutes` }),
  /** A length as TalkBack says it, from an hour up ("1 hour 18 minutes"). */
  hoursSpoken: (hours: number, minutes: number): string =>
    [
      plural("en", hours, { one: `${n(hours)} hour`, other: `${n(hours)} hours` }),
      ...(minutes === 0
        ? []
        : [plural("en", minutes, { one: `${n(minutes)} minute`, other: `${n(minutes)} minutes` })]),
    ].join(" "),
  goTo: (name: string): string => `Go to ${name}`,
  goToArtist: "Go to Artist",
  albums: "Albums",
  singlesAndEps: "Singles & EPs",
  /** A release's kind shown under its title in an artist's Discography. */
  releaseKinds: {
    album: "Album",
    ep: "EP",
    single: "Single",
    singleOrEp: "Single or EP",
  },
  appearsOn: "Appears on",
  fansAlsoLike: "Fans might also like",
  /** The artist page In Library tab's shelf of the artist's Library albums. */
  yourAlbums: "Your albums",
  /** The artist page In Library tab's songs heading, with their count. */
  yourSongs: "Your songs",
  about: "About",
  /** The artist page's tab bar, as TalkBack names it. */
  artistSongsHint: "Opens the full song list",
  artistSectionHint: "Opens this tab",
  artistHome: "Home",
  artistTabs: "Artist sections",
  /** The artist page's tab of releases, and its pill for every kind of them. */
  discography: "Discography",
  allReleases: "All",
  showMore: "Show more",
  showLess: "Show less",
  /** About's Awards: the heading, an award's win count and the source under them. */
  awards: "Awards",
  awardWins: (count: number): string =>
    plural("en", count, { one: `${n(count)} win`, other: `${n(count)} wins` }),
  awardsSource: "Source: Wikidata",
  awardsSourceWikipedia: "Source: Wikipedia",
  /** An artist page's row after its first songs, opening the artist's Songs screen. */
  seeMore: "See more",
  /** A heading with the count of what it heads ("Popular · 42"). */
  countedHeading: (label: string, count: number): string => `${label} · ${n(count)}`,
  subscribersValue: (count: string): string => `${count} subscribers`,
  viewsValue: (count: string): string => `${count} views`,
  popular: "Popular",
  /** An artist page's filter pill that narrows its songs to the ones in the Library. */
  inLibrary: "In Library",
  songs: "Songs",
  loadingAlbums: "Loading albums",
  /** A card's or row's TalkBack label and second line. */
  artistLabel: (name: string): string => `${name}, artist`,
  albumLabel: (title: string, artist: string): string => `${title}, album by ${artist}`,
  songLabel: (title: string, artist: string): string => `${title}, song by ${artist}`,
  /** TalkBack's on an album page's cover, a button, and on the cover it opens. */
  viewCover: (title: string): string => `View cover of ${title}`,
  coverOf: (title: string): string => `Cover of ${title}`,
  playlistLabel: (name: string, detail: string): string => `${name}, playlist, ${detail}`,
  artistRow: "Artist",
  albumRow: (artist: string): string => `Album · ${artist}`,
  songRow: (artist: string): string => `Song · ${artist}`,
  playlistRow: (detail: string): string => `Playlist · ${detail}`,
  /** A song row's states, read out after its title and line. */
  row: {
    loadingSong: "Loading song",
    song: "Song",
    fileNotFound: "File not found",
    explicit: "explicit",
    downloaded: "downloaded",
    notDownloaded: "not downloaded",
    /** Search's lead song: why it isn't on the phone, before its length. */
    notDownloadedLine: "Not downloaded",
    unavailableLine: "Unavailable",
    unavailable: "unavailable",
    nowPlaying: "now playing",
  },
  /** The spine beside a long list, as TalkBack names it, by what its places are. */
  spineLabels: { letters: "Alphabet index", years: "Date index", months: "Date index" },
  spineHints: {
    letters: "Swipe up or down to jump to a letter",
    years: "Swipe up or down to jump to a year",
    months: "Swipe up or down to jump to a month",
  },
  compactTitleHint: "Goes back to the top",
  /** Selection mode's header and bar. */
  selected: (count: number): string => `${n(count)} selected`,
  /** A song row's TalkBack action while selecting: checks from the last checked row to it. */
  selectToHere: "Select to here",
  /** Counts of a kind ("3 albums"): list heads, and selection mode when it isn't songs. */
  kindCounts: {
    album: (count: number): string =>
      plural("en", count, { one: `${n(count)} album`, other: `${n(count)} albums` }),
    artist: (count: number): string =>
      plural("en", count, { one: `${n(count)} artist`, other: `${n(count)} artists` }),
    playlist: (count: number): string =>
      plural("en", count, { one: `${n(count)} playlist`, other: `${n(count)} playlists` }),
    genre: (count: number): string =>
      plural("en", count, { one: `${n(count)} genre`, other: `${n(count)} genres` }),
    /** Albums and songs checked together. */
    item: (count: number): string =>
      plural("en", count, { one: `${n(count)} item`, other: `${n(count)} items` }),
  },
  selectAll: "Select All",
  /** Selection mode's header button checking every row, short so the count beside it fits. */
  selectAllShort: "All",
  done: "Done",
  selectionActions: "Selection actions",
  more: "More",
  sortBy: "Sort by",
  sortButton: (sort: string): string => `Sort, ${sort}`,
  /** Song sorts: a name, then its direction ("Artist, Z to A"). */
  songSorts: {
    title: "Song name",
    artist: "Artist",
    album: "Album",
    added: "Date added",
    starred: "Date starred",
    popular: "Popular",
    lastPlayed: "Last played",
    releaseDate: "Release date",
    name: "Name",
    songCount: "Most songs",
    year: "Year",
  },
  sortDirections: {
    aToZ: "A to Z",
    zToA: "Z to A",
    oldestFirst: "oldest first",
    newestFirst: "newest first",
  },
  /** A Sort menu row's direction pills: short, as the row names the criterion. */
  sortPills: {
    aToZ: "A to Z",
    zToA: "Z to A",
    oldestFirst: "Oldest",
    newestFirst: "Newest",
  },
  sortLabel: (name: string, direction: string): string => `${name}, ${direction}`,
  /** Find's field, and what it says when nothing matches. */
  find: {
    history: "Find in Listening History",
    playlist: "Find in Playlist",
    songs: "Find in Songs",
    artists: "Find in Artists",
    albums: "Find in Albums",
    genres: "Find in Genres",
    playlists: "Find in Playlists",
    artist: "Find in artist",
    favorites: "Find in Favorites",
    genre: "Find in genre",
    settings: "Search Settings",
  },
  noMatch: {
    history: "No plays match",
    playlist: "No songs match",
    songs: "No songs match",
    artists: "No artists match",
    albums: "No albums match",
    genres: "No genres match",
    playlists: "No playlists match",
    artist: "No songs match",
    favorites: "No songs match",
    genre: "No songs match",
    settings: "No settings match",
  },
  /** The Library's shelf, picked from its title's long press. */
  shelfUnderLibrary: "Shelf under the Library",
  chooseShelf: "Choose what the Library shows",
  /** The card that hides, shows and orders the Library's entries. */
  edit: "Edit Library",
  hiddenEntries: "Hidden",
  /** Under an entry the Library leaves out while it counts 0. */
  entryEmpty: "Shows once it has something",
  noShelf: "None",
  /** Following an artist from their page. */
  follow: "Follow",
  following: "Following",
  followArtist: (name: string): string => `Follow ${name}`,
  /** The follow button's TalkBack label: the artist, then Follow or Following and its level. */
  followState: (name: string, level: string | null): string =>
    level === null ? `${name}, Follow` : `${name}, Following, ${level}`,
  unfollow: "Unfollow",
  couldntFollow: "Couldn't follow artist",
  couldntUnfollow: "Couldn't unfollow artist",
  couldntDismissSuggestion: "Couldn't dismiss suggestion",
  couldntRestoreSuggestion: "Couldn't bring back the suggestion",
  couldntOpenArtist: "Couldn't open the artist",
  ytMusicTurnedOff: "YouTube Music is turned off.",
  ytMusicOffInSettings: "YT Music is off in Settings",
  couldntReadArtists: "Couldn't read the artists",
  couldntReadFollows: "Couldn't read followed artists",
  /** An artist page's Library | Online toggle, and what Online finds. */
  library: "Library",
  online: "Online",
  libraryHint: "Shows only what's in your library",
  onlineHint: "Adds what YouTube Music has",
  allInLibrary: "Your library already has every song of this artist.",
  noSongsOnline: "No songs online for this artist.",
  notFoundOnline: "Not found online.",
  offlineTapOnline: "You're offline. Tap Online to try again when you're back online.",
  noAnswerTapOnline: "No answer online. Tap Online to try again.",
  /** The phone's album and artist pages, which have no Online to tap. */
  offlineLibraryOnly: "You're offline, so only your Library shows.",
  ytArtistOff: "YT Music is off. Turn it on in Settings to see this artist.",
  albumsNeedNetwork: "You're offline. YT Music albums need the network.",
  noAnswerTryLater: "No answer online. Try again in a moment.",
  offline: "You're offline",
  noAnswer: "No answer online",
  /** A checked played album whose songs an action looked for on YouTube Music and didn't find. */
  albumNotOnYtMusic: "This album isn't on YouTube Music.",
  /** A ranked song known only from its plays, tapped, when YouTube Music has no same recording. */
  snapshotSongNotFound: (title: string): string =>
    `Wave couldn't find “${title}” on YouTube Music.`,
  songsNeedNetwork: "These songs need the network.",
  songsCouldntLoad: "The songs couldn't be loaded. Try again.",
  /** A YT Music playlist whose later pages didn't load (`ytPlaylistRestLine`). */
  ytPlaylistRestOffline: "You're offline, so the rest of this playlist didn't load.",
  ytPlaylistRestFailed:
    "The rest of this playlist didn't load. Go back and open it again to try once more.",
  /** What a YT Music playlist's result says it is. */
  pageKind: {
    playlist: "Playlist",
  },
  /** The explicit badge on a song's row. */
  explicitBadge: "E",
  /** Unavailable entries: their row's line, what a tap says, their menu, and Try Again. */
  unavailable: {
    notFound: "Not found online",
    localFile: "Local file on Spotify",
    notFoundNotice: "Wave couldn't find this song online or in your Library.",
    localFileNotice: "This song is a local file on Spotify, so Wave couldn't look for it.",
    allNotFound: "Wave couldn't find these songs online or in your Library.",
    allLocalFiles: "These songs are local files on Spotify, so Wave couldn't look for them.",
    allMixed:
      "Wave couldn't find these songs online or in your Library, or they're local files on Spotify.",
    removeFromPlaylist: "Remove from Playlist",
    search: "Search",
    found: (found: number, searched: number): string => `Found ${n(found)} of ${n(searched)}`,
    searchesFailed: (count: number): string =>
      plural("en", count, {
        one: `${n(count)} search failed`,
        other: `${n(count)} searches failed`,
      }),
    couldntSave: "Couldn't save what Try Again found",
  },
  couldntRemoveSong: "Couldn't remove the song",
  /** The photo cropper (Change Image, Adjust Image). */
  cancel: "Cancel",
  moveAndScale: "Move and Scale",
  photoFraming: "Photo framing",
  photoFramingHint: "Drag to move or pinch to zoom. Actions also move, zoom and reset the photo.",
  framingValue: (zoom: number, across: number, down: number): string =>
    `${zoom.toFixed(2)} times zoom, centre ${across} percent across, ${down} percent down`,
  movePhotoLeft: "Move photo left",
  movePhotoRight: "Move photo right",
  movePhotoUp: "Move photo up",
  movePhotoDown: "Move photo down",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  resetFraming: "Reset framing",
};
