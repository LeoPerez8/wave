import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";

/**
 * Settings, accounts, first run, music folders, the scan banner, the
 * render-error screen and the shared chrome (#787). The dev screens stay
 * English and have no entries here.
 */
export const settingsEn = {
  /** Settings' pages, by `SettingsPage` id: their rows and headers. */
  pages: {
    library: "Library",
    appearance: "Appearance",
    touchAndMotion: "Touch and motion",
    layout: "Layout",
    swipeActions: "Swipe actions",
    playback: "Playback",
    history: "Listening History",
    followedArtists: "Followed Artists",
    dislikedSongs: "Disliked songs",
    lyricsAndTags: "Lyrics and tags",
    downloads: "Downloads",
    accounts: "Accounts",
    versionHistory: "Version History",
    about: "About Wave",
  },
  /** The catalog lines over Settings' groups. */
  groups: { listening: "Listening", appearance: "Interface", account: "Account" },
  /** Settings › Layout's head over its editor rows (not "Pages": the tab bar isn't one). */
  layoutCustomizeHead: "Customize",
  /** Settings › Layout's editor rows, by `LayoutPage` id. */
  layoutPages: {
    home: "Home",
    library: "Library",
    playlists: "Playlists",
    tabBar: "Tab bar",
    nowPlaying: "Now Playing",
    songMenu: "Song menu",
  },
  layoutPageSummaries: {
    home: "Sections and order",
    library: "Sections and order",
    playlists: "Sections and order",
    tabBar: "Buttons and order",
    nowPlaying: "Buttons and order",
    songMenu: "Shortcuts and order",
  },
  layoutSearchHead: "Search",
  appearanceModeHead: "Mode",
  ytMusicAccountHead: "Account",
  noFollowSuggestions: "No suggestions yet.",
  followSuggestionsHead: "Suggestions",
  followedArtistsListHead: "Following",
  preferences: "Preferences",
  fixWholeLibraryHead: "Fix whole library",
  clearPhotosHead: "Clear photos",
  exportHead: "Export",
  missingSongsHead: "Missing songs",
  playbackTransitionsHead: "Transitions",
  playbackSongFiltersHead: "Song filters",
  playbackVolumeHead: "Volume",
  playbackQueueHead: "Queue",
  playbackRecommendationsHead: "Recommendations",
  /** Settings › Appearance › Appearance, by `Appearance` id. */
  appearances: { system: "System", light: "Light", dark: "Dark" },
  /** The theme swatches' names, by swatch id (`white` is Default, the white or text-colour ink). */
  swatches: {
    white: "Default",
    fog: "Fog",
    sand: "Sand",
    sage: "Sage",
    blush: "Blush",
    lilac: "Lilac",
    paper: "Paper",
    black: "True black",
    slate: "Slate",
    graphite: "Graphite",
    navy: "Navy",
    forest: "Forest",
    plum: "Plum",
    teal: "Teal",
    blue: "Blue",
    violet: "Violet",
    green: "Green",
    rose: "Rose",
    lime: "Lime",
    ember: "Ember",
    gold: "Gold",
    coral: "Coral",
    magenta: "Magenta",
    sky: "Sky",
    lemon: "Lemon",
  },
  /** Where a music folder is, under its name. */
  /** The card before the first Wave account sign-in (`waveAccountCard`). */
  waveAccountCard: {
    title: "What goes up to Wave",
    message:
      "Signed in, your song list, playlists, favorites, play history and preferences go up to " +
      "Wave's server. Audio, " +
      "file paths and your YouTube sign-in never do.",
    action: "Continue",
  },
  /** Delete Account's confirmation (`confirmWaveAccountDeletion`). */
  deleteWaveAccount: {
    title: "Delete your Wave account?",
    message:
      "Wave's server deletes everything it has of the account, and this phone signs out. " +
      "Nothing on this phone is deleted. Google then asks you to pick the account, to confirm " +
      "it's you.",
    action: "Delete Account",
  },
  /** Sign Out on All Phones' confirmation (`confirmSignOutEverywhere`). */
  signOutEverywhere: {
    title: "Sign out on all phones?",
    message:
      "Every phone signed in to this Wave account signs out, this one too. Nothing on the " +
      "phones is deleted. Sign in again on the phones you use.",
    action: "Sign Out on All Phones",
  },
  /** Asked before Use YT Music turns off on this phone (`confirmYtMusicOff`). */
  turnOffYtMusic: {
    title: "Turn Off YT Music?",
    message:
      "Wave stops sending requests to YouTube. You lose:\n" +
      "• Online search and streamed songs\n" +
      "• DJ, Magic Queue and Artist mixes on Home\n" +
      "• Magic Queue and playlist suggestions\n" +
      "• Downloads, imports and Export through YT Music\n" +
      "Downloaded songs keep playing and nothing is deleted.",
    /** Its last line while signed in to a Wave account, which syncs the setting. */
    everyPhone: "This applies to every phone signed in to your Wave account.",
    action: "Turn Off",
  },
  /** Asked before new colours change the app icon (`launcherIconSwitch`). */
  launcherIcon: {
    title: "Change the app icon too?",
    dropsFromHomeScreen:
      "Wave's icon takes these colours when you leave the app, and your launcher removes it from the home screen when it changes. Add it back from the app drawer.",
    message: "Wave's icon takes these colours when you leave the app.",
    yes: "Yes",
    no: "No",
  },
  /** Import BlackPlayer Stats' summary (`summarizeBlackPlayerImport`). */
  blackPlayerImport: {
    nothingNew: "Nothing new imported",
    imported: "Imported BlackPlayer stats",
    newPlays: (n: number) =>
      `${formatNumber("en", n)} ${plural("en", n, { one: "new play", other: "new plays" })}`,
    allInHistory: "Every play in these files is in your history already",
    from: (songs: number, snapshots: number) =>
      `Of ${formatNumber("en", songs)} ${plural("en", songs, { one: "song", other: "songs" })}, from ${formatNumber("en", snapshots)} ${plural("en", snapshots, { one: "snapshot", other: "snapshots" })}`,
    notInLibrary: (n: number) =>
      `${formatNumber("en", n)} ${plural("en", n, { one: "song", other: "songs" })} not in your library`,
    notImported: (songs: number, plays: number) =>
      `${songs === 1 ? "Its" : "Their"} ${formatNumber("en", plays)} ${plural("en", plays, { one: "play wasn't", other: "plays weren't" })} imported`,
    unreadable: "Couldn't be read",
    notStats: "Not a BlackPlayer stats file",
  },
  /** Why a Spotify sign-in didn't work, by `SpotifySignInFailure`. */
  spotifySignInFailures: {
    offline: "Couldn't sign in without a connection.",
    failed: "Spotify didn't confirm the sign-in. Try again.",
    changed: "Spotify changed something. Try again after updating Wave.",
  },
  /** Settings › Wave Account's songs this phone has no file for (`missingSongsDownload`). */
  missingSongs: {
    downloadAll: "Download All",
    retryFailed: "Retry Failed",
    cancel: "Cancel",
    downloading: (saved: number, total: number) =>
      `Downloading · ${formatNumber("en", saved)} of ${formatNumber("en", total)}`,
    missing: (n: number) =>
      `${formatNumber("en", n)} ${plural("en", n, { one: "song isn't", other: "songs aren't" })} on this phone`,
    notFound: (n: number) =>
      `${formatNumber("en", n)} ${plural("en", n, { one: "song wasn't", other: "songs weren't" })} found`,
  },
  internalStorage: "Internal storage",
  sdCard: "SD card",
  hexPlaceholder: "rrggbb",
  tryAgain: "Try Again",
  moveUp: "Move up",
  moveDown: "Move down",
  done: "Done",
  back: "Back",
  couldntScanYourMusic: "Couldn't scan your music",
  tryAgainText: "Try again",
  updatingYourLibrary: "Updating your library",
  addingSongsToYourLibrary: "Adding songs to your library",
  lookingForMusic: "Looking for music",
  waveIsScanning: "Wave is scanning",
  youCanExcludeAFolderOnceThe: "You can exclude a folder once the scan finishes.",
  youCanAddAFolderOnceThe: "You can add a folder once the scan finishes.",
  couldntAddFolder: "Couldn't add the folder",
  couldntExcludeFolder: "Couldn't exclude the folder",
  alreadyInYourLibrary: "Already in your library",
  waveCantReadThisFolder: "Wave can't read this folder",
  pickItFromYourPhonesStorageOr:
    "Pick it from your phone's storage or SD card in the picker, rather than from a shortcut like Downloads or a cloud drive.",
  glass: "Glass",
  blur: "Blur",
  refraction: "Refraction",
  off: "Off",
  tint: "Tint",
  rim: "Rim",
  /** Appearance › Glass on a phone Wave judged weak (#1538); the date is the verdict's. */
  fullGlass: {
    label: "Full glass",
    simplified: (date: string) =>
      `Wave simplified the glass on ${date}: this phone dropped frames in most animations, so the glass is the plain surface and tabs and screens show without sliding for now.`,
    simplifiedFullOn: (date: string) =>
      `Wave simplified the glass and the tab and screen slides on ${date} because this phone dropped frames in most animations. Full glass brings back the glass and the screen slides; tabs still show without sliding.`,
    confirmTitle: "Turn on full glass?",
    confirmMessage:
      "On this phone the full glass makes animations less smooth and screen changes slower, and it uses more battery.",
    turnOn: "Turn On",
    /** Under the switch while it's on (#1571). */
    slowsTabSwitches: "On this phone, Full glass slows tab switches.",
  },
  howTheTabBarMiniPlayerMenus:
    "How the tab bar, mini player, menus and dialogs show what's behind them. Blur softens it, refraction bends it at the edges (off leaves blur, tint and rim), tint lays the surface colour over it so text stays legible, and the rim is the bright edge (off removes it). The sample shows each change; the app's glass takes it once you leave Appearance.",
  resetToDefaults: "Restore Defaults",
  /** The toast with Undo after Restore Defaults on Theme or Glass. */
  defaultsRestored: "Defaults restored",
  sampleSong: "Sample song",
  sampleSongRow: "Sample song row",
  retryAll: "Retry All",
  clearAll: "Clear All",
  hideSongs: "Hide Songs",
  collapseFailures: "Collapse",
  showSongs: "Show Songs",
  showFailures: (n: number): string => (n === 1 ? "View failure" : "View failures"),
  retryDownload: "Retry",
  hideFailedSongs: "Hide failed songs",
  showFailedSongs: "Show failed songs",
  retry: "Retry",
  remove: "Remove",
  removeFromFailedDownloads: "Remove from failed downloads",
  yourYouTubeSessionEndedSoYTMusic:
    "Your YouTube session ended, so YT Music is signed out. Sign in again to use your account.",
  couldntSignInWithoutAConnection: "Couldn't sign in without a connection.",
  youtubeDidntConfirmTheSigninTryAgain: "YouTube didn't confirm the sign-in. Try again.",
  signOut: "Sign Out",
  searchPlaybackAndHomesMixesUseThis:
    "Search, playback and Home's mixes use this account. Signing out forgets it on this phone.",
  useYTMusic: "Use YT Music",
  searchAlsoFindsSongsOnYouTubeMusic:
    "Search also finds songs on YouTube Music, which means sending what you type to YouTube. Nothing from your library is sent. Off, Wave makes no YT Music requests.",
  useMobileDataForYtMusic: "Use mobile data for YT Music",
  useMobileDataForYtMusicNote:
    "On Wi-Fi, Search and album and artist pages also look on YouTube Music, and Wave finds release dates for Library songs and YT Music songs in playlists. On, they do so on mobile data too.",
  findingReleaseDates: (done: number, total: number): string =>
    `Finding release dates: ${formatNumber("en", done)} of ${formatNumber("en", total)}`,
  clearArtistPhotos: "Clear artist photos?",
  couldntClearArtistPhotos: "Couldn't clear artist photos",
  clear: "Clear",
  artistPhotos: "Artist photos",
  downloadArtistPhotos: "Download artist photos",
  waveLooksUpAPhotoOfEach:
    "Wave looks up a photo of each artist on Deezer, which means sending artist names to it, and keeps the photos on your phone. Off, artists show their album artwork and Wave makes no requests.",
  clearArtistPhotosText: "Clear artist photos",
  clearArtistPhotosNote:
    "Remove the photos Wave downloaded. Artists show their album artwork until photos are downloaded again.",
  swipeLeft: "Swipe left",
  swipeRight: "Swipe right",
  removeTakesASongOutOfThe:
    "Remove takes a song out of the playlist it's in, and elsewhere asks before deleting it. A song without the chosen action, such as Download on a song already on the phone, doesn't swipe that way.",
  appearance: "Appearance",
  systemFollowsAndroidsLightOrDarkSetting:
    "System follows Android's light or dark setting. Light and Dark keep Wave in that mode whatever Android says.",
  spotifyEndedYourSessionSoWaveIs:
    "Spotify ended your session, so Wave is signed out. Sign in again to use your account.",
  signingOutForgetsThisAccountOnThis: "Signing out forgets this account on this phone.",
  alwaysSearchOnline: "Always search online",
  onlyOnDemand: "Only on demand",
  searchOnline: "Search online",
  cancel: "Cancel",
  downloading: "Downloading",
  buffer: "Buffer",
  scanning: "Scanning…",
  couldntFreeSpace: "Couldn't start freeing up space. Try again.",
  downloadOnlyOnWifiCompact: "Wi-Fi only",
  downloadOnlyOnWifiOn: "On",
  downloadOnlyOnWifiOff: "Off",
  downloadOnlyOnWifi: "Download only on Wi-Fi",
  downloadOnlyOnWifiFootnote:
    "On mobile data, a hotspot or a metered Wi-Fi, downloads wait and start on Wi-Fi. A song you play downloads now.",
  theQuickBrownFoxJumpsOverThe: "The quick brown fox jumps over the lazy dog",
  sphinxOfBlackQuartzJudgeMyVow: "Sphinx of black quartz, judge my vow",
  sampleGlassCardOverColouredStripesDrawn:
    "Sample glass card over coloured stripes, drawn with the settings below",
  slotLeftOfPrevious: "Left of Previous",
  slotRightOfNext: "Right of Next",
  slotInFooter: "In the footer",
  slotBesidePrevious: "Beside Previous",
  slotBesideNext: "Beside Next",
  signIn: "Sign In",
  /** The hint of a signed-out invitation's button (Genius About, shows): it opens Settings › Accounts. */
  opensTheWaveAccountInSettings: "Opens the Wave Account in Settings",
  signInAgain: "Sign In Again",
  signingIn: "Signing In…",
  lightBackground: "Light background",
  darkBackground: "Dark background",
  primary: "Primary",
  secondary: "Secondary",
  longpressToCopyOrRemoveIt: "Long-press to copy its hex or remove it",
  /** A saved colour's menu: copies its `#rrggbb` (docs/spec.md, Theme). */
  copyHex: "Copy Hex",
  hexCopied: "Hex copied",
  couldntCopyTheHex: "Couldn't copy the hex",
  customColour: "Custom colour",
  opensTheColourPicker: "Opens the colour picker",
  theme: "Theme",
  custom: "Custom",
  saved: "Saved",
  cardsGroupsSeparatorsAndTextFollowThe:
    "Cards, groups, separators and text follow the background you choose for each mode. Primary colours progress, toggles and what's active; secondary marks favorites and what's playing. Default is white in dark mode and the text colour in light. The last swatch of each takes any colour, and Save in its picker keeps up to four colours in the row; long-press a saved colour to remove it. A colour that wouldn't read on your background is deepened or brightened until it does. When new colours would change the app icon, Wave asks first; if you say yes, the icon takes them, or the icon colours closest to custom ones, once you leave Wave.",
  primaryColour: "Primary colour",
  secondaryColour: "Secondary colour",
  save: "Save",
  /** The colour picker's Paste (docs/spec.md, Theme, #2035). */
  paste: "Paste",
  usesTheColourYouCopied: "Uses the colour you copied",
  noColourCopied: "No colour copied",
  addsThisColourToTheSavedColours: "Adds this colour to the saved colours without applying it",
  fourColoursAreSavedToSaveThis:
    "Four colours are saved. To save this one, long-press a saved colour and remove it.",
  thisColourIsSaved: "This colour is saved.",
  hexColour: "Hex colour",
  light: "Light",
  dark: "Dark",
  enterA3Or6digitHexColour: "Enter a 3- or 6-digit hex colour.",
  lightBackgroundRangeError: "Choose a pale colour with a light tint.",
  darkBackgroundRangeError: "Choose a deep colour with a light tint.",
  hue: "Hue",
  /** Where the colour ring is, as TalkBack reads it. */
  hueDegrees: (degrees: number) => `${degrees} ${degrees === 1 ? "degree" : "degrees"}`,
  /** Desktop's background picker: how strongly the hue tints the colour, and how bright it is. */
  pickerTint: "Tint",
  pickerBrightness: "Brightness",
  dragTheRingForTheHueAnd:
    "Drag the ring for the hue and the square for the shade, or type a hex colour",
  fixSongsOnline: "Fix songs online",
  lyricsAndGenre: "Lyrics and genre",
  fixSongInTheMenuOfA:
    "Fix Song, in the menu of a song missing lyrics, a genre, a year, a track number, an explicit flag or a cover, looks up only what it lacks: its lyrics on LRCLIB, and its album's genre, year, track number and cover and whether it's explicit on Deezer, which means sending them its title, artist, album and length. It writes what it finds into the file and never replaces what's there. Off, Wave makes no lookups.",
  fixSongsInTheWholeLibrary: "Fix songs in the whole Library",
  fixSongsInTheWholeLibraryNote:
    "Look up lyrics and genre for each song in your Library. You can cancel while it runs.",
  couldntSignIn: "Couldn't sign in",
  demoItemItOnlyClosesTheMenu: "Demo item. It only closes the menu.",
  sampleMenu: "Sample menu",
  showsTheLongpressDelayWhenHeldOpens: "Shows the long-press delay when held. Opens a sample menu.",
  openTheSampleMenu: "Open the sample menu",
  yourWaveSessionEndedSoThisPhone:
    "Your Wave session ended, so this phone is signed out. Sign in again to keep your backup.",
  yourWaveAccountWasDeletedEverythingOn:
    "Your Wave account was deleted. Everything on this phone stays.",
  addAGoogleAccountToThisPhone:
    "Add a Google account to this phone in Android's settings, then sign in.",
  thisGoogleAccountCantUseWavesServer: "This Google account can't use Wave's server.",
  wavesServerHasNoRoomForNewAccounts:
    "Wave's server has no room for new Wave accounts. Everything on this phone keeps working.",
  wavesServerMadeAllTheNewAccountsItCanToday:
    "Wave's server has made all the new Wave accounts it can today. Try again tomorrow. Everything on this phone keeps working.",
  tooManyPhonesSignedInToThisWaveAccount:
    "Too many phones are signed in to this Wave account. Sign out on one you no longer use, then try again. Everything on this phone keeps working.",
  couldntSignInTryAgain: "Couldn't sign in. Try again.",
  signInWithGoogle: "Sign In with Google",
  couldntDeleteTheAccountWithoutAConnection: "Couldn't delete the account without a connection.",
  wavesServerDidntDeleteTheAccountTry: "Wave's server didn't delete the account. Try again.",
  signingOut: "Signing Out…",
  deleting: "Deleting…",
  deleteAccount: "Delete Account",
  signOutOnAllPhones: "Sign Out on All Phones",
  everyPhoneOnThisWaveAccountSignedOut:
    "Every phone on this Wave account is signed out. Sign in again to keep your backup.",
  couldntSignOutOnAllPhonesWithoutAConnection:
    "Couldn't sign out on all phones without a connection.",
  wavesServerDidntSignOutThePhonesTry: "Wave's server didn't sign out the phones. Try again.",
  googleDidntConfirmThisAccountPick:
    "Google didn't confirm this account. Pick the Google account you signed in to Wave with, then try again.",
  waveAccount: "Wave Account",
  waveAccountsArentSetUpOnThis:
    "Wave accounts aren't set up on this build, so there's nothing to sign in to.",
  touch: "Touch",
  longpressDelay: "Long-press delay",
  /** Whether Now Playing's cover takes a tap, a double-tap and a hold. */
  coverGestures: "Cover gestures",
  /** The note under Cover gestures. */
  coverGesturesNote:
    "Tap the cover to play or pause, double-tap to favorite, hold for the song's menu.",
  androidsRemoveAnimationsIsOnSoThe:
    "Android's Remove animations is on, so the sample doesn't fill.",
  showsTheBounceWhenSwipedItPlays: "Shows the bounce when swiped. It plays nothing.",
  motion: "Motion",
  bounceAmount: "Bounce amount",
  androidsRemoveAnimationsIsOnSoNothing: "Android's Remove animations is on, so nothing bounces.",
  importing: "Importing…",
  importBlackPlayerStats: "Import BlackPlayer Stats",
  addsThePlaysInBlackPlayersTrackStats:
    "Adds the plays in BlackPlayer's track stats files to your listening history. Pick every snapshot you have: comparing them dates the plays. Importing again only adds new plays.",
  musicFolders: "Music folders",
  otherMusicLocations: "Other locations",
  included: "Included",
  excluded: "Excluded",
  folderPath: (path: string): string => `In ${path}`,
  excludedFolderCount: (count: number): string =>
    count === 1 ? "1 excluded subfolder" : `${formatNumber("en", count)} excluded subfolders`,
  connected: "Connected",
  notConnected: "Not connected",
  unavailable: "Unavailable",
  accountPurposeWave: "Sync playlists and history",
  accountPurposeYtMusic: "Search, mixes and playback",
  accountPurposeSpotify: "Import playlists",
  accountPurposeSongLinks: "Open music links in Wave",
  songLinksStatus: { all: "All links", some: "Some links", none: "No links" },
  /** Music folders' tree: the button that leaves one out, as a screen reader says it. */
  excludeNamed: (name: string): string => `Exclude ${name}`,
  /** The button for the next part of a long list. */
  moreFolders: (count: number): string => `Show more (${formatNumber("en", count)})`,
  noFoldersInside: "No folders inside",
  couldntReadThisFolder: "Wave couldn't read what's inside",
  theFoldersOnYourPhoneThatWave:
    "The folders on your phone that Wave shows songs from, and the folders inside them it ignores.",
  rescanLibrary: "Rescan library",
  /** Settings › Accounts: the links Android lets Wave open (docs/spec.md, "Opening a song link"). */
  songLinks: "Song links",
  openSongLinksInWave: "Open song links in Wave",
  songLinksAll:
    "On: YouTube Music, YouTube playlist, Spotify, Deezer and release page links open in Wave.",
  songLinksSome: "On for some links. Tap to turn on the rest in Android's Open by default page.",
  songLinksNone:
    "Off: links open in their own app or the browser. Tap to turn them on in Android's Open by default page.",
  offerCopiedLinks: "Offer copied links",
  copiedLinksHead: "Copied links",
  offerCopiedLinksLine:
    "When you come back to Wave with a song link copied, it asks whether to open it.",
  wavePicksUpNewChangedAndRemoved:
    "Wave picks up new, changed and removed files each time you open it, and when you pull down in the Library.",
  skipVoiceNotesAndRecordings: "Skip voice notes and recordings",
  leavesWhatsAppVoiceNotesOutOfTheLibrary:
    "Leaves WhatsApp voice notes, phone and call recordings, and clips under 30 seconds with no artist out of the Library.",
  geniusInsights: "Genius insights",
  openingLyricsOnASongWithLyrics:
    "Opening Lyrics on a song with lyrics shows what Genius says about it above the lyrics and highlights the lines Genius annotates. Searching lyrics also sends the phrase to Genius. Off, Wave makes no requests to Genius.",
  notInYourMusicFolders: "Not in your music folders",
  waveOnlyShowsSongsFromYourMusic:
    "Wave only shows songs from your music folders, so there's nothing to exclude here.",
  thisIsAMusicFolder: "This is a music folder",
  toStopWaveShowingItsSongsRemove:
    "To stop Wave showing its songs, remove it from your music folders instead.",
  alreadyExcluded: "Already excluded",
  couldntFixSongs: "Couldn't fix songs",
  somethingWentWrong: "Something went wrong",
  waveNotedWhatHappenedSaveLogsKeeps:
    "Wave noted what happened. Save Logs keeps it in Downloads/Wave. Send to Leo shares it with him.",
  couldntSendTheLogsTryAgain: "Couldn't send the logs. Try again.",
  saveLogs: "Save Logs",
  savedToDownloadsWave: "Saved to Downloads/Wave",
  couldntSaveTheLogs: "Couldn't save the logs",
  sendToLeo: "Send to Leo",
  waveCantSeeYourMusicYet: "Wave can't see your music yet",
  allowAccessToYourMusic: "Allow access to your music",
  allFilesAccessIsStillOffTurn:
    "All files access is still off. Turn on “Allow access to manage all files” for Wave, then come back.",
  wavePlaysTheAudioFilesOnThis:
    "Wave plays the audio files on this phone. To find them, it needs “All files access”, which you turn on in Android settings.",
  couldntOpenAndroidSettingsTryAgainOr:
    "Couldn't open Android settings. Try again, or find Wave under “All files access” in Android settings.",
  openSettings: "Open settings",
  /**
   * First run's invitation to sign in, after the access screen, on a new install only: what a
   * Wave account unlocks (sync, Genius About, shows), then Not Now and Sign In with Google.
   */
  signInInvitation: {
    title: "Do more with a Wave account",
    libraryTitle: "Your Library on every phone",
    library: "Playlists, favorites, play history and preferences on every phone you sign in on.",
    geniusTitle: "What Genius says",
    genius: "Genius's notes on the song playing, above its lyrics.",
    showsTitle: "Shows near you",
    shows: "Upcoming shows from the artists you follow, in your country.",
    note: "Optional. Everything else in Wave works without one.",
    notNow: "Not Now",
  },
  publicProfile: {
    label: "Public profile",
    line: "People with a Wave account see your name, photo, orbit and the song you're playing or the last song you shared. They can play a Magic Queue guided by your taste.",
    noticeTitle: "Your profile is now public",
    noticeLine: "Wave accounts can now listen through each other's taste. Others see:",
    nameTitle: "Your name and photo",
    name: "From your Google account, as on Wave Account.",
    orbitTitle: "Your orbit",
    orbit:
      "The 9 songs you played most in the last 14 days and the song you're playing or the last song you shared.",
    tasteTitle: "Your taste",
    taste: "What guides your Magic Queue, so theirs picks songs the way yours does.",
    noticeNote:
      "No one learns who listened through your orbit. Change it any time in Wave Account.",
    keep: "Keep Public",
    makePrivate: "Make Private",
  },
  bringYourMusic: {
    title: "Bring your music",
    line: "Bring your playlists and liked songs from Spotify or YouTube Music.",
    needsYtMusic: "Importing from either app needs YT Music. Turn it on to bring your music.",
    turnOnYtMusic: "Turn On YT Music",
  },
  songLinksCard: {
    line: "In Android's Open by default page, turn on Open supported links, then:",
    steps: ["Tap Add link.", "Tick every link.", "Tap Add."],
    turnOn: "Turn On",
  },
  songLinkServices: {
    spotify: "Spotify",
  },
  /** Each service's links, as the line saying an app still opens them names them. */
  songLinkKinds: {
    youtubeMusic: "YouTube Music links",
    youtube: "YouTube playlist links",
    spotify: "Spotify links",
    deezer: "Deezer links",
  },
  songLinksHeldBy: (app: string, links: string) => `${app} still opens ${links}.`,
  songLinksTurnOffFirst: "Turn off Open supported links there first.",
  turnOffIn: (app: string) => `Turn Off in ${app}`,
  itsSongsLeaveYourLibraryTheFiles: "Its songs leave your library. The files stay on your phone.",
  couldntRemoveTheFolder: "Couldn't remove the folder",
  loadingMusicFolders: "Loading music folders",
  addFolder: "Add folder",
  everyFolderInsideTheseIsIncludedWave:
    "Every folder inside these is included. Wave keeps at least one folder, and folders can't change while a scan runs.",
  waveIgnores: "Wave ignores",
  stopExcluding: "Stop excluding",
  couldntIncludeTheFolder: "Couldn't include the folder",
  excludeFolder: "Exclude folder",
  songsInExcludedFoldersAndTheFolders:
    "Songs in excluded folders, and the folders inside them, leave your library. The files stay on your phone.",
  followedArtists: "Followed artists",
  youArentFollowingAnyArtistsYet: "You aren't following any artists yet.",
  /** Settings › Disliked songs: what a dislike does, over the list. */
  dislikedSongsAreLeftOut:
    "Wave leaves these songs out of what it picks on its own. They still play when you choose them.",
  youHaventDislikedAnySongs: "You haven't disliked any songs.",
  /** A disliked song's Remove button, to a screen reader ("Remove dislike, Pink Moon"). */
  removeDislikeOf: (title: string) => `Remove dislike, ${title}`,
  settings: "Settings",
  crossfade: "Crossfade",
  /** Playback's switch that joins songs on the beat, including tracks on one album. */
  smartCrossfade: "Smart Crossfade",
  smartCrossfadeLine: "Match songs to the beat, including tracks on the same album.",
  /** The beats slider's label, with Smart Crossfade on. */
  nextSongEnters: "Next Song Enters",
  /** The beats slider's value: where the next song's first beat lands. */
  beatOffsetValue: (beats: number) =>
    beats === 0
      ? "On the beat"
      : `${Math.abs(beats)} ${plural("en", Math.abs(beats), { one: "beat", other: "beats" })} ${beats < 0 ? "early" : "late"}`,
  /** The picture's two lanes under the beats slider. */
  beatLanePlaying: "Playing",
  beatLaneNext: "Next",
  smartCrossfadeNote: (beats: number) =>
    (beats < 0
      ? "The songs overlap as one fades into the next. "
      : beats > 0
        ? "A pause separates the songs. "
        : "The next song starts on the next beat of the current song. ") +
    "If the beat is unclear or tempos differ too much, the silence between the songs is cut and they overlap for 2 seconds, one more for each beat early and one less for each beat late. Skipping changes songs immediately.",
  asASongEndsOnItsOwn:
    "As a song ends on its own, the next one fades in over it for this long. Skipping or picking a song switches at once. Off plays songs back to back, without a gap.",
  dontPlayExplicit: "Don't play explicit",
  skipsSongsMarkedExplicitByYouTubeMusic: "Skips songs marked explicit by YouTube Music or Deezer.",
  normalizeVolume: "Normalize Volume",
  playsEverySongAtAboutTheSame:
    "Plays every song at about the same loudness, so you don't reach for the volume between songs. Your music files stay as they are.",
  continueWithMagicQueue: "Continue with Magic Queue",
  whenAQueueRunsOutWaveContinues:
    "When a queue runs out, Wave keeps the music going with a Magic Queue based on what was playing. Off, the queue stops at its last song.",
  adjustRecommendationsSummary: "New music, artist variety and popularity",
  howWaveChoosesForYou:
    "How the Magic Queue and Artist mixes choose songs for you. A long press on Home's title opens them too.",
  howMuchOfAStreamedSongWave:
    "How much of a streamed song Wave loads ahead, carrying on into the next songs in Up Next, so playback keeps going through a dead zone. Longer uses more memory: about 50 MB at 30 minutes. Downloaded songs play from the phone either way.",
  swipeActions: "Swipe actions",
  swipeASongSidewaysInAList:
    "Swipe a song sideways in a list to run one of its actions. Up Next doesn't swipe.",
  songRowsDontSwipeEveryActionIs:
    "Song rows don't swipe. Every action is still in a song's long-press menu.",
  colourAtTheTopOfPages: "Colour at the Top of Pages",
  pageGradientModes: { off: "No colour", cover: "Album colour", custom: "Custom colour" },
  useAlbumColours: "Use cover colours for the background",
  aSubtleTintFadesInAtTheTop:
    "A subtle tint fades in at the top of every page. With Album colour, an album, playlist or artist takes its cover's colours and other pages take the playing song's. With Custom colour, pages without a cover of their own take the colour you pick for each mode.",
  /** The rows under Custom colour, by the mode each colours. */
  pageTopRows: { topLight: "Light mode", topDark: "Dark mode" },
  /** The colour picker's heading for a row under Custom colour. */
  pageTopPickerTitles: { topLight: "Top Colour in Light Mode", topDark: "Top Colour in Dark Mode" },
  keepFindFieldVisible: "Keep Find Field Visible",
  theFindFieldStaysUnderThePages:
    "The Find field stays under the page's header while the list scrolls, instead of waiting above the list until it's pulled down.",
  everyShuffleUsesItALongPress:
    "Every shuffle uses it. A long press on a shuffle button picks it too, but in a Now Playing slot it changes the button.",
  backAgainToExit: "Back again to exit",
  dismisses: "Dismisses",
  close: "Close",
  selectionActions: "Selection actions",
  more: "More",
  moreActions: "More actions",
  ytMusicNote:
    "Signing in is optional. Signed in, Search, playback and Home's mixes use your account. The session stays on this phone. Downloads come from YouTube Music: AAC at 256 kbps with Premium, about 128 kbps without.",
  spotifyNote:
    "Signing in lets Wave read your Spotify playlists and share yours there. Sign in with your email and password or an emailed code: Continue with Google may not work here. The session stays on this phone, and Wave talks to Spotify the way its web player does.",
  waveAccountNote:
    "Optional. Keeps your song list, playlists, favorites, play history and preferences, so another phone signed in gets them back.",
  waveAccountSignOutNote:
    "Signing out keeps everything on this phone. Deleting the account deletes what Wave's server has of it, not what's on this phone.",
  longPressFootnote: (ms: number) =>
    `Hold the sample song to feel the delay. The default is ${formatNumber("en", ms)} ms.`,
  bounceFootnote: (percent: number) =>
    `Swipe the sample song to feel the bounce. The default is ${formatNumber("en", percent)}%.`,
  signedIn: (name: string, email: string | null) =>
    `Signed in as ${name}${email === null ? "" : `, ${email}`}`,
  spotifySignedIn: (name: string) => `Signed in to Spotify as ${name}`,
  retryLine: (line: string) => `Retry ${line}`,
  removeFailure: (line: string) => `Remove ${line} from failed downloads`,
  slot: (n: number) => `Slot ${n}`,
  moveButtonToSlot: (slot: string) => `Move button to ${slot}`,
  swipeHint: (side: "left" | "right") => `Chooses what swiping ${side} runs`,
  minutes: (n: number) =>
    `${formatNumber("en", n)} ${plural("en", n, { one: "minute", other: "minutes" })}`,
  /** A Crossfade length, as the slider shows it. */
  seconds: (n: number) => `${formatNumber("en", n)} s`,
  downloadedLine: (count: string, line: string) => `${count} downloaded, ${line}`,
  colourMode: (mode: string, colour: string) => `${mode} mode: ${colour}`,
  adjustedColour: (light: boolean, dark: boolean) =>
    `Adjusted to read on your ${light && dark ? "backgrounds" : `${light ? "light" : "dark"} background`}, as shown.`,
  clearPhotos: (n: number) =>
    `The ${plural("en", n, { one: "photo", other: `${formatNumber("en", n)} photos` })} Wave downloaded will be deleted. Artists show their album artwork until photos are downloaded again.`,
  newFiles: (read: string, total: string) => `${read} of ${total} new or changed files read`,
  indexedFiles: (read: string, total: string) => `${read} of ${total} files indexed`,
  foundFiles: (n: string, count: number) =>
    `${n} ${plural("en", count, { one: "file", other: "files" })} found`,
  selected: (n: string, _count: number) => `${n} selected`,
  folderCovered: (name: string) =>
    `Wave already shows the songs in ${name}, which includes this folder.`,
  folderIgnored: (name: string) => `Wave already ignores ${name}, which includes this folder.`,
  savedColour: (n: number, hex: string) => `Saved colour ${n}, ${hex}`,
  /** The toast with Undo after a saved colour's Remove. */
  colourRemoved: "Colour removed",
  /** The desktop's button beside a saved colour; [name] is `savedColour`'s. */
  removeSavedColour: (name: string) => `Remove ${name}`,
  removeFolder: (name: string) => `Remove ${name}?`,
  couldntFixSongsToast: (message: string) => `Couldn't fix songs: ${message}`,
  musicFolderCount: (n: number) =>
    `${formatNumber("en", n)} ${plural("en", n, { one: "music folder", other: "music folders" })}`,
  artistCount: (n: number) =>
    `${formatNumber("en", n)} ${plural("en", n, { one: "artist", other: "artists" })}`,
  /** A screen title's TalkBack hint when a long press opens its options ("Choose how playlists show"). */
  titleLongPressHint: (label: string) => `Long press to ${label.toLowerCase()}`,
};
