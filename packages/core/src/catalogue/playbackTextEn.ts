import { magicBanterEn } from "./magicBanterEn.ts";
import { plural } from "../plural.ts";
import { formatNumber } from "../formatting.ts";
export const playbackTextEn = {
  aboutGenius: "About · Genius",
  loadingGeniusInsights: "Loading Genius insights…",
  /** The label over a lyric line's annotations card: the source's name. */
  geniusAnnotations: "Genius",
  geniusHasNoInsightsForThisSong: "Genius has no insights for this song",
  couldntLoadGeniusInsights: "Couldn't load Genius insights",
  /** The About card's place while no Wave account is signed in (Genius is asked through it). */
  signInToSeeWhatGeniusSaysAboutThisSong:
    "Sign in to a Wave account to see what Genius says about this song.",
  signInToWaveAccountToSearchLyricsOnline: "Sign in to a Wave account to search lyrics online",
  couldntSearchLyricsOnline: "Couldn't search lyrics online",
  addLyricsToThisSongsTagsOrPutAnLrcFileWithTheSameNameBesideIt:
    "Add lyrics to this song's tags, or put an .lrc file with the same name beside it.",
  addToPlaylist: "Add to Playlist",
  addedToFavorites: "Added to Favorites",
  albums: "Albums",
  anyOrderEveryOneAsLikely: "Any order, every one as likely",
  aroundMe: "Around me",
  youtubeMusic: "YouTube Music",
  artistYouTubeMusic: "Artist · YouTube Music",
  artists: "Artists",
  artistsTakeTurnsNeverTwiceInARow: "Artists take turns, never twice in a row",
  backToCurrentSong: "Back to Current Song",
  cancel: "Cancel",
  changeButton: "Change Button",
  /** Now Playing's edit mode: the screen reader's action on a slot, the header's button, the line under the slots and the first open's toast. */
  editButtons: "Edit Buttons",
  doneEditing: "Done",
  tapASlotToChooseItsAction: "Tap to choose, or hold and drag to move",
  holdAButtonToEditThisScreen: "Hold a button to edit this screen",
  checkYourConnectionAndTryAgain: "Check your connection and try again.",
  clear: "Clear",
  clearSearch: "Clear search",
  /** Search's shelf of community playlists (docs/spec.md, Language). */
  communityPlaylists: "Community playlists",
  closeNowPlaying: "Close Now Playing",
  /** A notice's name for a song the queue knows no title of. */
  thisSong: "This song",
  couldntDownloadTheSong: "Couldn't download the song",
  /** A tapped Genius result in Search that is neither in the Library nor on YT Music. */
  couldntFindThisSong: "Couldn't find this song",
  couldntOpenTheArtist: "Couldn't open the artist",
  couldntPlayTheSong: "Couldn't play the song",
  couldntPlayThisFile: "Couldn't play this file",
  couldntQueueTheSong: "Couldn't queue the song",
  couldntSearchForLyrics: "Couldn't search for lyrics",
  couldntSearchOnline: "Couldn't search online.",
  couldntTranslateTheLyrics: "Couldn't translate the lyrics.",
  couldntUpdateTheSong: "Couldn't update the song",
  couldntLoadTheSong: "Couldn't load the song",
  couldntLoadTheSongs: "Couldn't load the songs",
  couldntLoadTheRelatedSongs: "Couldn't load the related songs",
  couldntRemoveTheSongs: "Couldn't remove the songs",
  couldntStartTheMagicQueue: "Couldn't start the Magic Queue",
  cover: "Cover",
  currentSong: "Current Song",
  done: "Done",
  download: "Download",
  downloadFailed: "Download failed",
  downloadedTapToDelete: "Downloaded, tap to delete",
  downloading: "Downloading",
  evenShuffle: "Even Shuffle",
  everythingFoundOnlineIsAlreadyInYourLibrary:
    "Everything found online is already in your library.",
  favorite: "Favorite",
  findSongsAlbumsArtistsGenresAndPlaylists: "Find songs, albums, artists, genres and playlists.",
  genre: "Genre · ",
  genres: "Genres",
  gettingYourLibraryReadyToSearch: "Getting your library ready to search…",
  history: "History",
  inFavorites: "In Favorites",
  instrumental: "Instrumental",
  karaoke: "Karaoke",
  /** The pill over the lyrics while a pinch resizes them. */
  lyricsSizePercent: (percent: number) => `${percent}%`,
  /** Said by screen readers once a pinch ends. */
  lyricsSizeAnnouncement: (percent: number) => `Lyrics size ${percent}%`,
  loadingOnlineResults: "Loading online results",
  /** An unsynced lyric line with Genius highlights: a hold opens its annotations. */
  longPressForGeniussAnnotations: "Long press for Genius's annotations",
  more: "More",
  /** The footnote under a Magic Queue's last song (#1376). */
  moreSongsArriveAsTheMagicQueueLearns:
    "More songs arrive as the Magic Queue learns what you like this session.",
  moreInsights: "More insights",
  moveDown: "Move down",
  moveUp: "Move up",
  next: "Next",
  nextTrack: "Next track",
  noLyrics: "No lyrics",
  noLyricsFound: "No lyrics found",
  noResults: "No results",
  none: "None",
  nothingIsPlaying: "Nothing is playing.",
  nothingOnlineMatches: "Nothing online matches.",
  nothingUpNext: "Nothing up next.",
  nowPlaying: "Now Playing",
  playingCardShuffle: (state: "on" | "off") => `Shuffle · ${state === "on" ? "On" : "Off"}`,
  playingCardRepeat: (state: "off" | "all" | "one") =>
    `Repeat · ${state === "off" ? "Off" : state === "all" ? "All" : "One song"}`,
  opensNowPlaying: "Opens Now Playing",
  opensTheAlbum: "Opens the album",
  opensTheArtist: "Opens the artist",
  pause: "Pause",
  pausesTheSong: "Pauses the song",
  play: "Play",
  playbackPosition: "Playback position",
  playlists: "Playlists",
  playsFromThisLine: "Plays from this line",
  /** A synced lyric line with Genius highlights: a tap seeks, a hold opens its annotations. */
  playsFromThisLineLongPressForGeniussAnnotations:
    "Plays from this line. Long press for Genius's annotations",
  playsTheSong: "Plays the song",
  playsThisSongAgainLongPressForSongActions: "Plays this song again. Long press for song actions",
  playsThisSongNowLongPressForSongActions: "Plays this song now. Long press for song actions",
  previousTrack: "Previous track",
  queue: "Queue",
  realShuffle: "Real Shuffle",
  /** The screen reader's action on Now Playing's Shuffle slot that opens the shuffle card. */
  shuffleKind: "Shuffle Kind",
  recentSearches: "Recent searches",
  /** The toast after Clear in the recent searches, offering Undo. */
  recentSearchesCleared: "Recent searches cleared",
  /** The × on a recent search, as TalkBack reads it. */
  removeValueFromRecentSearches: (value0: string | number) =>
    `Remove ${value0} from recent searches`,
  recognizeSong: "Recognize Song",
  related: "Related",
  removeFromUpNext: "Remove from Up Next",
  repeat: "Repeat",
  repeatOne: "Repeat One",
  search: "Search",
  searchYourLibrary: "Search your library",
  searchSongs: "Search songs",
  searchingForLyrics: "Searching for lyrics",
  selectsThisLineToShare: "Selects this line to share",
  share: "Share",
  shareLyrics: "Share Lyrics",
  shareSong: "Share Song",
  showLess: "Show Less",
  showPlayer: "Show player",
  showsGeniussAnnotation: "Shows Genius's annotation",
  /** The About card's button to TalkBack: the source, then the description it unfolds. */
  geniusDescriptionLabel: (description: string) => `Genius's description, ${description}`,
  showsAllOfIt: "Shows all of it",
  showsLessOfIt: "Shows less of it",
  shuffle: "Shuffle",
  smartShuffle: "Smart Shuffle",
  song: "Song",
  songMenu: "Song Menu",
  songActions: "Song actions",
  songs: "Songs",
  /** Search's filter pill and section for every result that isn't the original track. */
  coversAndRemixes: "Covers & remixes",
  /** The carousel of Search's filter pills, for screen readers. */
  searchFilters: "Search filters",
  lyrics: "Lyrics",
  lyricsSearchSection: "Lyrics",
  /** A Genius result in Search's Lyrics section, for screen readers. */
  geniusLyricsResult: (title: string, artist: string) => `${title}, ${artist}, on Genius`,
  /** A lyric result's time button: it plays the song from just before the found line. */
  playFromLyricTime: (time: string) => `Play from ${time}`,
  /** A Genius result's long-press menu entry: opens the song's page on genius.com. */
  openInGenius: "Open in Genius",
  searchMusic: "Search music",
  startsListeningAgainFromThisSource: "Starts listening again from this source",
  theSongIsNoLongerInTheLibrary: "The song is no longer in the Library.",
  thisPhone: "This phone",
  topResult: "Top result",
  translateLyrics: "Translate Lyrics",
  triesTheDownloadAgain: "Tries the download again",
  tryAgain: "Try Again",
  turnOnFixSongsOnlineInSettingsLyricsAndTagsToFindThisSongsLyrics:
    "Turn on Fix songs online in Settings › Lyrics and tags to find this song's lyrics.",
  unknownAlbum: "Unknown Album",
  unknownArtist: "Unknown Artist",
  unknownTitle: "Unknown title",
  unreviewed: "Unreviewed",
  upNext: "Up next",
  waitingToDownload: "Waiting to download",
  waveCouldntFindLyricsForThisSongOnline: "Wave couldn't find lyrics for this song online.",
  youreOfflineSoOnlyYourLibraryShows: "You're offline, so only your Library shows.",
  mobileDataIsOffForYtMusic: "Mobile data is off for YT Music, so only your Library shows.",
  yourMostPlayedSpreadAmongTheRest: "Your most played, spread among the rest",
  playNext: "Play Next",
  goToAlbum: "Go to Album",
  cancelDownload: "Cancel Download",
  retryDownload: "Retry Download",
  listenAgain: "Listen Again",
  searchInWave: "Search in Wave",
  close: "Close",
  openSettings: "Open Settings",
  useMicrophone: "Use Microphone",
  theConnectionDroppedBeforeAnAnswerCame: "The connection dropped before an answer came.",
  theRecognitionServiceTurnedTheRequestDownTryAgainInAMinute:
    "The recognition service turned the request down. Try again in a minute.",
  theRecognitionServiceSentAnAnswerWaveCantRead:
    "The recognition service sent an answer Wave can't read.",
  theAudioCaptureStoppedSendingSound: "The audio capture stopped sending sound.",
  listening: "Listening…",
  listeningToAudioFromThisPhone: "Listening to audio from this phone.",
  holdYourPhoneNearTheMusic: "Hold your phone near the music.",
  noConnection: "No connection",
  connectToTheInternetToRecognizeASong: "Connect to the internet to recognize a song.",
  microphoneAccessIsOff: "Microphone access is off",
  allowWaveToCaptureAudioInItsAndroidSettingsToRecognizeSongs:
    "Allow Wave to capture audio in its Android settings to recognize songs.",
  thisAppBlocksAudioCapture: "This app blocks audio capture",
  tryTheMicrophoneToRecognizeMusicAroundYou: "Try the microphone to recognize music around you.",
  phoneAudioAccessDeclined: "Phone audio access declined",
  allowAndroidsCaptureRequestToRecognizeAudioFromThisPhone:
    "Allow Android's capture request to recognize audio from this phone.",
  noMatch: "No match",
  waveCouldntNameThisSongTryListeningAgain: "Wave couldn't name this song. Try listening again.",
  couldntRecognizeTheSong: "Couldn't recognize the song",
  /** The network signal (#1498): the time left under Now Playing's scrubber gives way to it. */
  noInternet: "No internet",
  slowConnection: "Slow connection",
  backOnline: "Back online",
  internetsBackTapPlay: "Internet's back · tap play",
  noInternetTheSongContinuesWhenItsBack: "No internet. The song continues when it's back.",
  internetsBackTapPlayToContinue: "Internet's back. Tap play to continue.",
  youreOfflineYTMusicSongsNeedTheNetwork: "You're offline. YT Music songs need the network.",
  yTMusicIsOffInSettings: "YT Music is off in Settings.",
  /** Under a Magic Queue that follows another account's orbit while YT Music is off. */
  yTMusicIsOffSoOnlyYourLibraryPlays: "YT Music is off, so only songs in your Library play.",
  yTMusicWontStreamThisSong: "YT Music won't stream this song.",
  yTMusicDidntSendThisSongTryAgain: "YT Music didn't send this song. Try again.",
  theseLyricsAreAlreadyInValue: (value0: string | number) =>
    `These lyrics are already in ${value0}.`,
  selectUpToValueLines: (value0: string | number) => `Select up to ${value0} lines`,
  valueOfValue: (value0: string | number, value1: string | number) => `${value0} of ${value1}`,
  pageValueOfValue: (value0: string | number, value1: string | number) =>
    `Page ${value0} of ${value1}`,
  removeValueFromFavorites: (value0: string | number) => `Remove ${value0} from Favorites`,
  favoriteValue: (value0: string | number) => `Favorite ${value0}`,
  removeValueFromUpNext: (value0: string | number) => `Remove ${value0} from Up Next`,
  /** A related song's + button, as TalkBack reads it. */
  addValueToQueue: (value0: string | number) => `Add to Queue, ${value0}`,
  noSongsFoundLikeValue: (value0: string | number) => `No songs found like ${value0}.`,
  nothingInYourLibraryMatchesValue: (value0: string | number) =>
    `Nothing in your library matches “${value0}”.`,
  nowPlayingValueValue: (value0: string | number, value1: string | number) =>
    `Now playing: ${value0}, ${value1}`,
  pauseValue: (value0: string | number) => `Pause ${value0}`,
  playValue: (value0: string | number) => `Play ${value0}`,
  showAllValue: (value0: string | number) => `Show all ${value0}`,
  theBestValueOfValueKeepTypingToNarrowThemDown: (
    value0: string | number,
    value1: string | number,
  ) => `The best ${value0} of ${value1}. Keep typing to narrow them down.`,
  songCount: (count: number) =>
    plural("en", count, {
      one: `${formatNumber("en", count)} song`,
      other: `${formatNumber("en", count)} songs`,
    }),
  longPressShuffle: "Long press to choose Real Shuffle, Smart Shuffle or Even Shuffle",
  byAuthors: (authors: readonly string[]) =>
    authors.length === 0
      ? ""
      : `By ${authors.length === 1 ? authors[0] : `${authors.slice(0, -1).join(", ")} and ${authors.at(-1)}`}`,
  annotationOn: (fragment: string) => `Genius annotation on ${fragment}`,
  ofTime: "of",
  couldntLoadRecommendations: "Couldn't load recommendations.",
  magicSearching: "Choosing the first five songs",
  magicRefining: "Refining your Magic Queue",
  magicBanter: magicBanterEn,
  magicFollows: (artist: string) => `Trying to find out who ${artist} follows`,
  magicSearchLines: {
    song: [
      (title: string) => `${title} just requested a private dressing room.`,
      (title: string) => `Sneaking into the guest list for ${title}`,
      (title: string) => `Trying not to sing along to ${title}`,
    ],
    noTitle: "The title’s a secret. Even to the band.",
    act: (artist: string) =>
      artist
        ? `Trying to get on stage with ${artist} in a fake mustache`
        : "The band forgot to pick a band name.",
    generic: [
      "Five songs, five divas, one mic.",
      "The opening act just asked for an opening act.",
      "The setlist’s on a napkin. Who ordered soup?",
    ],
  },
  magicRefineLines: {
    song: [
      (title: string) => `Finding a plus-one for ${title}. No exes.`,
      (title: string) => `The neighbors voted against an encore of ${title}`,
      (title: string) => `Even the bouncer’s singing ${title}`,
    ],
    noTitle: "It’s the one that goes da-da-da.",
    act: (artist: string) =>
      artist
        ? `Auditioning to play air guitar for ${artist}`
        : "The lineup says “special guest.” It’s the drummer’s dad.",
    generic: [
      "The last song slipped the DJ a twenty.",
      "Found a hidden track. It wants to stay hidden.",
      "Two ballads in a row? Who brought tissues?",
      "The surprise guest spoiled it on the mic.",
      "Breaking a tie between two songs that both called dibs",
      "The encore’s trying to go first.",
    ],
  },
  magicQueueFrom: (title: string) => `Magic Queue · from ${title}`,
  /** Related's header, under its title: the playing song its songs come from. */
  fromSong: (title: string) => `from ${title}`,
  /** Up Next's heading over the queue a song played from Search or a link fills. */
  relatedFrom: (title: string) => `Related · from ${title}`,
  /** Up Next over a Magic Queue that follows another account's taste (`MagicSession.tasteOwner`). */
  magicQueueOrbit: (name: string) => `Magic Queue · ${name}'s orbit`,
  /** Up Next over a DJ Jam (spec #2118): its people in selection order, the owner as [jamYou]. */
  magicQueueJam: (names: readonly string[]) => `Magic Queue · Jam with ${names.join(", ")}`,
  /** The owner, as a Jam's label names them. */
  jamYou: "you",
  /**
   * An Up Next song's spoken attribution in a DJ Jam (spec #2118): whose orbits it came from,
   * strongest first, null for the owner, whose orbit is read first among several. None reads as
   * nothing.
   */
  fromOrbits: (names: readonly (string | null)[]) => {
    const others = names.flatMap((name) => (name === null ? [] : [`${name}'s`]));
    const whose = others.length < names.length ? ["your", ...others] : others;
    if (whose.length === 0) return "";
    const list =
      whose.length === 1
        ? whose[0]!
        : `${whose.slice(0, -1).join(", ")} and ${whose[whose.length - 1]!}`;
    return `From ${list} ${whose.length > 1 ? "orbits" : "orbit"}`;
  },
  /** The playing song's card entry that saves the queue as a playlist (specs #2118, #2629). */
  saveQueueAsPlaylist: "Save as Playlist",
  /** The playlist a Jam is saved as: its people in selection order, the owner left out. */
  jamPlaylistName: (names: readonly string[]) => `Jam · ${names.join(", ")}`,
  /** The playlist an ordinary queue is saved as: the day it was saved. */
  queuePlaylistName: (day: number, month: string) => `Queue · ${day} ${month}`,
  /** The playlist a Magic Queue is saved as: what it started from. */
  magicQueuePlaylistName: (seed: string) => `Magic Queue · ${seed}`,
  /** The toast after a queue is saved, and its action that opens the playlist. */
  queueSaved: (name: string) => `Saved ${name}`,
  openSavedQueue: "Open",
  queueSaveFailed: "Couldn't save the queue as a playlist",
  jamSaveFailed: "Couldn't save the Jam as a playlist",
  /** Up Next's heading over a queue a section of Home played (New from Artists You Follow). */
  upNextFrom: (title: string) => `Up next · from ${title}`,
  newQueuePlaying: "New queue playing",
  /** Up Next header's Clear, as a screen reader says it. */
  clearUpNext: "Clear Up Next",
  /** The toast after Up Next's Clear, offering Undo. */
  queueCleared: "Queue cleared",
  /** Now Playing's header, over the name of the playlist, artist or mix the song plays from. */
  playingFrom: "Playing from",
  /** Those two lines as a screen reader says them. */
  playingFromName: (name: string) => `Playing from ${name}`,
  /** The heading over songs the owner lined up by hand. */
  addedByYou: "Added by you",
  /** That heading's Clear, as a screen reader says it. */
  clearAddedByYou: "Clear the songs you added",
  /** The toast after [count] songs were removed from Up Next, offering Undo. */
  removedFromQueue: (count: number): string =>
    count === 1 ? "Removed from Queue" : `${formatNumber("en", count)} songs removed from Queue`,
  /** The button under Now Playing's controls while a song waits for the network (Play Downloaded Songs). */
  playDownloadedSongs: "Play Downloaded Songs",
  undo: "Undo",
  actions: "Actions",
  skipped: (title: string, because: string) => `Skipped "${title}": ${because}.`,
  skippedSongs: (count: number, because: string) =>
    `Skipped ${plural("en", count, { one: `${formatNumber("en", count)} song`, other: `${formatNumber("en", count)} songs` })}: ${because}.`,
  skipReasons: {
    notFound: "not found online",
    failed: "no answer online",
    offline: "you're offline",
    disabled: "YT Music is off",
  },
  explicitSkipped: (title: string) => `Skipped "${title}": it's explicit.`,
  explicitNotPlayed: (title: string) => `Didn't play "${title}": it's explicit.`,
  explicitNotAdded: (title: string) => `Didn't add "${title}": it's explicit.`,
  allExplicitNotPlayed: "Didn't play: every song is explicit.",
  allExplicitNotAdded: "Didn't add: every song is explicit.",
  lyricsOnline: "Lyrics online",
  showAll: "Show all",
  /** Hold actions of Now Playing's transport, as TalkBack offers them (story 38d). */
  restartTheSong: "Restart",
  forwardFiveSeconds: "Forward 5 seconds",
  backFiveSeconds: "Back 5 seconds",
  /** The label over a held Next / Previous: the seconds moved so far. */
  holdSkipForward: (seconds: number) => `+${seconds} s`,
  holdSkipBack: (seconds: number) => `−${seconds} s`,
};
